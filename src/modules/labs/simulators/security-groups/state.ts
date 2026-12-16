/**
 * Security Groups simulator — state, validation and migration.
 *
 * `validateRule` is the single place that encodes AWS's rule constraints, so the
 * editor, the operation layer and the tests all agree on what a legal rule is.
 * Everything here is pure and never throws.
 */
import { parseCidr } from '@simulation/net/ipv4';
import { describePeer } from '@simulation/net/rules';
import { createId } from '@lib/ids';
import { isAllPorts, parseProtocol } from '@simulation/net/protocols';
import { clampNumber } from '@lib/validation';
import type { ProtocolName } from '@simulation/net/protocols';
import type { RulePeer } from '@simulation/net/rules';
import type {
  RuleDirection,
  RuleDraft,
  SecurityGroupsState,
  SgGroup,
  SgInstance,
  SgRule,
  ValidationIssue,
  ValidationResult,
} from './types';

export const SCHEMA_VERSION = 1;

/** AWS's dynamic port range starts here; a reply lands on one of these. */
export const EPHEMERAL_PORT_FROM = 49_152;
export const EPHEMERAL_PORT_TO = 65_535;
/** The port a stateless comparison tests the reply against. */
export const EPHEMERAL_PORT = EPHEMERAL_PORT_FROM;

/* ------------------------------------------------------------------------- *
 * Seed state
 * ------------------------------------------------------------------------- */

const ALLOW_ALL_EGRESS: RulePeer = { kind: 'cidr', value: '0.0.0.0/0' };

function egressRule(id: string, description: string): SgRule {
  return {
    id,
    protocol: 'all',
    direction: 'outbound',
    peer: ALLOW_ALL_EGRESS,
    description,
  };
}

export function createState(): SecurityGroupsState {
  return {
    vpcId: 'vpc-main',
    vpcName: 'prod-vpc',
    vpcCidr: '10.0.0.0/16',
    groups: [
      {
        id: 'sg-web',
        name: 'web-sg',
        description: 'Public-facing web tier behind the load balancer',
        vpcCidr: '10.0.0.0/16',
        inbound: [
          {
            id: 'r-web-443',
            protocol: 'tcp',
            fromPort: 443,
            toPort: 443,
            direction: 'inbound',
            peer: { kind: 'cidr', value: '0.0.0.0/0' },
            description: 'HTTPS from the internet',
          },
          {
            id: 'r-web-22',
            protocol: 'tcp',
            fromPort: 22,
            toPort: 22,
            direction: 'inbound',
            peer: { kind: 'cidr', value: '0.0.0.0/0' },
            description: 'SSH from anywhere — added during the outage, never removed',
          },
        ],
        outbound: [egressRule('r-web-egress', 'Allow all outbound traffic (AWS default)')],
      },
      {
        id: 'sg-app',
        name: 'app-sg',
        description: 'Application tier — reachable from the web tier only',
        vpcCidr: '10.0.0.0/16',
        inbound: [
          {
            id: 'r-app-8080',
            protocol: 'tcp',
            fromPort: 8080,
            toPort: 8080,
            direction: 'inbound',
            peer: { kind: 'security-group', value: 'sg-web' },
            description: 'Application traffic from the web tier group',
          },
        ],
        outbound: [egressRule('r-app-egress', 'Allow all outbound traffic (AWS default)')],
      },
      {
        id: 'sg-db',
        name: 'db-sg',
        description: 'Database tier, not attached to anything yet',
        vpcCidr: '10.0.0.0/16',
        inbound: [
          {
            id: 'r-db-3306',
            protocol: 'tcp',
            fromPort: 3306,
            toPort: 3306,
            direction: 'inbound',
            peer: { kind: 'security-group', value: 'sg-app' },
            description: 'MySQL from the application tier group',
          },
        ],
        outbound: [egressRule('r-db-egress', 'Allow all outbound traffic (AWS default)')],
      },
    ],
    instances: [
      {
        id: 'i-web',
        name: 'web-1a',
        privateIp: '10.0.0.10',
        subnetName: 'public-1a',
        subnetCidr: '10.0.0.0/24',
        securityGroupIds: ['sg-web'],
      },
      {
        id: 'i-app',
        name: 'app-1a',
        privateIp: '10.0.10.20',
        subnetName: 'private-1a',
        subnetCidr: '10.0.10.0/24',
        securityGroupIds: ['sg-app'],
      },
    ],
    test: {
      sourceKind: 'instance',
      sourceInstanceId: 'i-web',
      sourceCidr: '203.0.113.0/24',
      destinationInstanceId: 'i-app',
      protocol: 'tcp',
      port: 8080,
      evaluateReplyPath: false,
    },
    selectedGroupId: 'sg-web',
  };
}

/* ------------------------------------------------------------------------- *
 * Selectors
 * ------------------------------------------------------------------------- */

export function rulesOf(
  state: SecurityGroupsState,
  groupId: string,
  direction: RuleDirection,
): readonly SgRule[] {
  const group = state.groups.find((entry) => entry.id === groupId);
  if (!group) return [];
  return direction === 'inbound' ? group.inbound : group.outbound;
}

export function attachedInstances(
  state: SecurityGroupsState,
  groupId: string,
): readonly SgInstance[] {
  return state.instances.filter((entry) => entry.securityGroupIds.includes(groupId));
}

/** Groups whose rules reference `groupId`, as `{ group, ruleId }` pairs. */
export function groupsReferencing(
  state: SecurityGroupsState,
  groupId: string,
): readonly { readonly group: SgGroup; readonly ruleId: string }[] {
  const references: { group: SgGroup; ruleId: string }[] = [];
  for (const group of state.groups) {
    if (group.id === groupId) continue;
    for (const rule of [...group.inbound, ...group.outbound]) {
      if (rule.peer.kind === 'security-group' && rule.peer.value === groupId) {
        references.push({ group, ruleId: rule.id });
      }
    }
  }
  return references;
}

export function groupsForInstance(
  state: SecurityGroupsState,
  instance: SgInstance,
): readonly SgGroup[] {
  return state.groups.filter((group) => instance.securityGroupIds.includes(group.id));
}

/* ------------------------------------------------------------------------- *
 * Rule validation
 * ------------------------------------------------------------------------- */

function fail(message: string, hint?: string): ValidationResult<never> {
  const issue: ValidationIssue = hint === undefined ? { message } : { message, hint };
  return { ok: false, issue };
}

function portText(protocol: ProtocolName, from: number, to: number): string {
  const label = protocol === 'udp' ? 'UDP' : protocol === 'icmp' ? 'ICMP' : 'TCP';
  if (isAllPorts(from, to)) return `${label} all ports`;
  return from === to ? `${label} ${from}` : `${label} ${from}-${to}`;
}

function peerOf(
  state: SecurityGroupsState,
  draft: RuleDraft,
): ValidationResult<RulePeer> {
  if (draft.peerKind === 'security-group') {
    const peerGroupId = draft.peerGroupId ?? '';
    if (peerGroupId.length === 0) {
      return fail('Choose the security group this rule refers to.');
    }
    const target = state.groups.find((entry) => entry.id === peerGroupId);
    if (!target) {
      return fail(
        `No security group with id ${peerGroupId}`,
        'A group reference must point at a security group that exists in this VPC.',
      );
    }
    return { ok: true, value: { kind: 'security-group', value: target.id } };
  }

  const text = (draft.peerCidr ?? '').trim();
  if (text.length === 0) {
    return fail('Enter a source CIDR, for example 10.0.0.0/16 or 0.0.0.0/0');
  }
  const block = parseCidr(text);
  if (!block) {
    return fail(
      `"${text}" is not an IPv4 CIDR block`,
      'Use the form network/prefix, or reference another security group instead.',
    );
  }
  return { ok: true, value: { kind: 'cidr', value: block.text } };
}

/** Two rules collide when protocol, ports and peer are all identical. */
function signature(rule: {
  protocol: ProtocolName;
  fromPort?: number;
  toPort?: number;
  icmpType?: number;
  icmpCode?: number;
  peer: RulePeer;
}): string {
  const ports = isAllPorts(rule.fromPort, rule.toPort)
    ? 'all'
    : `${rule.fromPort ?? -1}-${rule.toPort ?? -1}`;
  const icmp = `${rule.icmpType ?? -1}/${rule.icmpCode ?? -1}`;
  const peer = rule.peer.kind === 'self' ? 'self' : `${rule.peer.kind}:${rule.peer.value}`;
  return `${rule.protocol}|${ports}|${icmp}|${peer}`;
}

export interface ValidateRuleOptions {
  /** Set when editing, so a rule is not compared against itself. */
  readonly excludeRuleId?: string;
}

/**
 * Turns a draft into a legal rule or explains exactly which AWS constraint it
 * breaks. Covers: protocol/port shape, ICMP type and code, the `-1` sentinel for
 * all traffic, a CIDR or group peer, a description, and duplicate rejection.
 */
export function validateRule(
  state: SecurityGroupsState,
  groupId: string,
  direction: RuleDirection,
  draft: RuleDraft,
  options: ValidateRuleOptions = {},
): ValidationResult<SgRule> {
  const group = state.groups.find((entry) => entry.id === groupId);
  if (!group) return fail(`No security group with id ${groupId}`);

  const description = draft.description.trim();
  if (description.length === 0) {
    return fail(
      'Every rule needs a description',
      'The description is what your team reads at 2am; AWS requires one when you create a rule.',
    );
  }

  const protocol = parseProtocol(draft.protocol);
  if (!protocol) return fail(`${String(draft.protocol)} is not a protocol AWS accepts`);

  const from = Number.isFinite(draft.fromPort) ? Math.round(draft.fromPort) : Number.NaN;
  const to = Number.isFinite(draft.toPort) ? Math.round(draft.toPort) : Number.NaN;
  const peer = peerOf(state, draft);
  if (!peer.ok) return peer;

  let fromPort: number | undefined;
  let toPort: number | undefined;
  let icmpType: number | undefined;
  let icmpCode: number | undefined;

  if (protocol === 'all') {
    if (!isAllPorts(from, to)) {
      return fail(
        'All traffic uses the -1 sentinel and has no ports',
        'Choose TCP, UDP or ICMP if you need a port or a type.',
      );
    }
  } else if (protocol === 'icmp' || protocol === 'icmpv6') {
    if (draft.icmpType === null) {
      return fail(
        'ICMP rules use a type and code, not ports',
        'Type -1 means any type. Type 8 is echo request (ping).',
      );
    }
    if (!Number.isInteger(draft.icmpType) || draft.icmpType < -1 || draft.icmpType > 255) {
      return fail('The ICMP type must be between -1 and 255');
    }
    if (draft.icmpCode !== null && (!Number.isInteger(draft.icmpCode) || draft.icmpCode < -1 || draft.icmpCode > 255)) {
      return fail('The ICMP code must be between -1 and 255');
    }
    icmpType = draft.icmpType;
    if (draft.icmpCode !== null) icmpCode = draft.icmpCode;
  } else {
    if (from === -1 || to === -1) {
      return fail(
        `${protocol.toUpperCase()} rules need a port range`,
        'Enter 0-65535 for every port, or a specific port such as 443.',
      );
    }
    if (!Number.isInteger(from) || !Number.isInteger(to) || from < 0 || to > 65_535) {
      return fail('Ports must be whole numbers between 0 and 65535');
    }
    if (from > to) {
      return fail(
        `The start port ${from} is higher than the end port ${to}`,
        'AWS reads the range as start-end; swap them.',
      );
    }
    fromPort = from;
    toPort = to;
  }

  const candidate: Omit<SgRule, 'id'> = {
    protocol,
    direction,
    peer: peer.value,
    description,
    ...(fromPort === undefined ? {} : { fromPort, toPort }),
    ...(icmpType === undefined ? {} : { icmpType }),
    ...(icmpCode === undefined ? {} : { icmpCode }),
  };

  const signatureValue = signature(candidate);
  const existing = direction === 'inbound' ? group.inbound : group.outbound;
  const clash = existing.find(
    (rule) => rule.id !== options.excludeRuleId && signature(rule) === signatureValue,
  );
  if (clash) {
    const wording =
      protocol === 'all' || isAllPorts(fromPort, toPort)
        ? 'All traffic'
        : portText(protocol, fromPort ?? -1, toPort ?? -1);
    return fail(
      `${group.name} already has ${wording} ${direction === 'inbound' ? 'from' : 'to'} ${describePeer(peer.value)}`,
      'Edit the existing rule instead of adding a second copy; a duplicate never widens or narrows access.',
    );
  }

  return { ok: true, value: { ...candidate, id: createId('rule') } };
}

/** Rebuilds a draft from a persisted rule, for the editor's edit mode. */
export function draftFromRule(rule: SgRule): RuleDraft {
  return {
    protocol: rule.protocol,
    fromPort: rule.fromPort ?? -1,
    toPort: rule.toPort ?? -1,
    icmpType: rule.icmpType ?? null,
    icmpCode: rule.icmpCode ?? null,
    peerKind: rule.peer.kind === 'security-group' ? 'security-group' : 'cidr',
    peerCidr: rule.peer.kind === 'cidr' ? rule.peer.value : null,
    peerGroupId: rule.peer.kind === 'security-group' ? rule.peer.value : null,
    description: rule.description ?? '',
  };
}

/* ------------------------------------------------------------------------- *
 * Migration
 * ------------------------------------------------------------------------- */

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readString(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null;
}

function readRule(raw: unknown, index: number): SgRule | null {
  if (!isRecord(raw)) return null;
  const protocol = parseProtocol(typeof raw.protocol === 'string' ? raw.protocol : '');
  if (!protocol) return null;
  if (!isRecord(raw.peer)) return null;
  const kind = readString(raw.peer.kind);
  const direction: RuleDirection = raw.direction === 'outbound' ? 'outbound' : 'inbound';

  let peer: RulePeer | null = null;
  if (kind === 'cidr') {
    const block = parseCidr(typeof raw.peer.value === 'string' ? raw.peer.value : '');
    peer = block ? { kind: 'cidr', value: block.text } : null;
  } else if (kind === 'security-group') {
    const id = readString(raw.peer.value);
    peer = id ? { kind: 'security-group', value: id } : null;
  } else if (kind === 'self') {
    peer = { kind: 'self' };
  } else if (kind === 'prefix-list') {
    const id = readString(raw.peer.value);
    peer = id ? { kind: 'prefix-list', value: id } : null;
  }
  if (!peer) return null;

  const fromPort =
    typeof raw.fromPort === 'number' ? clampNumber(Math.round(raw.fromPort), -1, 65_535) : undefined;
  const toPort =
    typeof raw.toPort === 'number' ? clampNumber(Math.round(raw.toPort), -1, 65_535) : undefined;
  const icmpType =
    typeof raw.icmpType === 'number' ? clampNumber(Math.round(raw.icmpType), -1, 255) : undefined;
  const icmpCode =
    typeof raw.icmpCode === 'number' ? clampNumber(Math.round(raw.icmpCode), -1, 255) : undefined;

  return {
    id: readString(raw.id) ?? `rule-restored-${index}`,
    protocol,
    direction,
    peer,
    description: typeof raw.description === 'string' ? raw.description : 'Restored rule',
    ...(fromPort === undefined ? {} : { fromPort }),
    ...(toPort === undefined ? {} : { toPort }),
    ...(icmpType === undefined ? {} : { icmpType }),
    ...(icmpCode === undefined ? {} : { icmpCode }),
  };
}

/** Rules that fail validation are dropped, not trusted. */
function readRules(raw: unknown): SgRule[] {
  if (!Array.isArray(raw)) return [];
  const rules: SgRule[] = [];
  for (let index = 0; index < raw.length; index += 1) {
    const rule = readRule(raw[index], index);
    if (rule) rules.push(rule);
  }
  return rules;
}

function readGroup(raw: unknown): SgGroup | null {
  if (!isRecord(raw)) return null;
  const id = readString(raw.id);
  const name = readString(raw.name);
  if (!id || !name) return null;
  return {
    id,
    name,
    description: typeof raw.description === 'string' ? raw.description : '',
    vpcCidr: parseCidr(typeof raw.vpcCidr === 'string' ? raw.vpcCidr : '')?.text ?? '10.0.0.0/16',
    inbound: readRules(raw.inbound),
    outbound: readRules(raw.outbound),
  };
}

function readInstance(raw: unknown): SgInstance | null {
  if (!isRecord(raw)) return null;
  const id = readString(raw.id);
  const name = readString(raw.name);
  const privateIp = readString(raw.privateIp);
  if (!id || !name || !privateIp) return null;
  const ids = Array.isArray(raw.securityGroupIds)
    ? raw.securityGroupIds.filter((entry): entry is string => typeof entry === 'string')
    : [];
  return {
    id,
    name,
    privateIp,
    subnetName: typeof raw.subnetName === 'string' ? raw.subnetName : 'subnet',
    subnetCidr:
      parseCidr(typeof raw.subnetCidr === 'string' ? raw.subnetCidr : '')?.text ?? '10.0.0.0/24',
    securityGroupIds: ids,
  };
}

function readList<T>(raw: unknown, read: (entry: unknown) => T | null): T[] | null {
  if (!Array.isArray(raw)) return null;
  const result: T[] = [];
  for (const entry of raw) {
    const item = read(entry);
    if (item === null) return null;
    result.push(item);
  }
  return result;
}

/**
 * Validates persisted state. Returns `null` when the payload cannot be trusted,
 * which is the signal for the shell to offer a reset.
 */
export function migrate(raw: unknown, fromVersion: number): SecurityGroupsState | null {
  if (!Number.isFinite(fromVersion) || fromVersion > SCHEMA_VERSION) return null;
  if (!isRecord(raw)) return null;

  const groups = readList(raw.groups, readGroup);
  if (groups === null) return null;
  const instances = readList(raw.instances, readInstance);
  if (instances === null) return null;
  if (!isRecord(raw.test)) return null;

  const groupIds = new Set(groups.map((entry) => entry.id));
  const repairedGroups = groups.map((group) => ({
    ...group,
    // A reference to a group that no longer exists can never match, so drop it
    // rather than leaving a rule that silently does nothing.
    inbound: group.inbound.filter(
      (rule) => rule.peer.kind !== 'security-group' || groupIds.has(rule.peer.value),
    ),
    outbound: group.outbound.filter(
      (rule) => rule.peer.kind !== 'security-group' || groupIds.has(rule.peer.value),
    ),
  }));
  const repairedInstances = instances.map((instance) => ({
    ...instance,
    securityGroupIds: instance.securityGroupIds.filter((id) => groupIds.has(id)),
  }));
  const instanceIds = new Set(repairedInstances.map((entry) => entry.id));

  const rawTest = raw.test;
  const protocol = parseProtocol(typeof rawTest.protocol === 'string' ? rawTest.protocol : 'tcp');
  const destination = readString(rawTest.destinationInstanceId);
  const sourceInstanceId = readString(rawTest.sourceInstanceId);
  const sourceCidr =
    parseCidr(typeof rawTest.sourceCidr === 'string' ? rawTest.sourceCidr : '')?.text ??
    '203.0.113.0/24';
  const selected = readString(raw.selectedGroupId);

  return {
    vpcId: readString(raw.vpcId) ?? 'vpc-main',
    vpcName: readString(raw.vpcName) ?? 'prod-vpc',
    vpcCidr: parseCidr(typeof raw.vpcCidr === 'string' ? raw.vpcCidr : '')?.text ?? '10.0.0.0/16',
    groups: repairedGroups,
    instances: repairedInstances,
    test: {
      sourceKind: rawTest.sourceKind === 'cidr' ? 'cidr' : 'instance',
      sourceInstanceId:
        sourceInstanceId !== null && instanceIds.has(sourceInstanceId)
          ? sourceInstanceId
          : (repairedInstances[0]?.id ?? null),
      sourceCidr,
      destinationInstanceId:
        destination !== null && instanceIds.has(destination)
          ? destination
          : (repairedInstances[0]?.id ?? null),
      protocol: protocol ?? 'tcp',
      port: typeof rawTest.port === 'number' ? clampNumber(Math.round(rawTest.port), 0, 65_535) : 443,
      evaluateReplyPath: rawTest.evaluateReplyPath === true,
    },
    selectedGroupId: selected !== null && groupIds.has(selected) ? selected : null,
  };
}
