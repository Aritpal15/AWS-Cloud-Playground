/**
 * Security Groups simulator — evaluation.
 *
 * Reuses the shared engine's rule matcher (`evaluateInbound` / `evaluateOutbound`)
 * so a rule means the same thing here, in the network ACL comparison and in any
 * scenario check. This module adds the three things the simulator owns:
 *
 *  - the walk across *all* groups attached to an instance (AWS evaluates every
 *    attached group and allows when any one of them admits the packet);
 *  - the stateful return path, plus an explicit stateless comparison for the
 *    security-group-versus-ACL lesson;
 *  - a safety score derived from which ports the world can actually reach.
 */
import { parseCidr } from '@simulation/net/ipv4';
import { formatRule, isAllPorts, protocolMatches } from '@simulation/net/protocols';
import type { ProtocolRange } from '@simulation/net/protocols';
import {
  describePeer,
  evaluateInbound,
  evaluateOutbound,
  type RulePeer,
  type TrafficPacket,
} from '@simulation/net/rules';
import { formatCount, pluralise } from '@lib/format';
import { EPHEMERAL_PORT, groupsForInstance, attachedInstances } from './state';
import type { GroupEvaluation } from '@simulation/net/rules';
import type {
  Metric,
  SimulationResult,
  TraceResult,
  TraceStep,
} from '@simulation/types';
import type {
  Finding,
  SecurityGroupsState,
  SgGroup,
  SgInstance,
  SgRule,
} from './types';

/** `evaluate` cannot read the clock; the workspace stamps the render time. */
export const UNSTAMPED_TIME = '1970-01-01T00:00:00.000Z';

const ADMIN_PORTS: readonly { readonly port: number; readonly name: string }[] = [
  { port: 22, name: 'SSH' },
  { port: 3389, name: 'RDP' },
];

/** A port range is "wide" once it covers a thousand ports or more. */
const WIDE_RANGE_PORTS = 1000;

function isWorld(rule: SgRule): boolean {
  return rule.peer.kind === 'cidr' && rule.peer.value === '0.0.0.0/0';
}

function portSpan(rule: SgRule): number {
  if (isAllPorts(rule.fromPort, rule.toPort)) return 65_536;
  const from = rule.fromPort ?? 0;
  const to = rule.toPort ?? from;
  return Math.abs(to - from) + 1;
}

/** Comparable identity for a rule peer, including the `self` and prefix-list forms. */
function peerKey(peer: RulePeer): string {
  return peer.kind === 'self' ? 'self' : `${peer.kind}:${peer.value}`;
}

function coversPort(rule: SgRule, port: number): boolean {
  return protocolMatches(rule, { protocol: 'tcp', port });
}

/** Wording for any rule-shaped object, including the engine's matched rule. */
function ruleLabel(rule: ProtocolRange & { readonly peer: RulePeer }): string {
  return formatRule(rule, 'from', describePeer(rule.peer));
}

/* ------------------------------------------------------------------------- *
 * Safety score
 * ------------------------------------------------------------------------- */

export interface ScoreContributor {
  readonly label: string;
  readonly penalty: number;
}

export interface SafetyScore {
  /** 0 (nothing is protected) to 100 (nothing is exposed to the world). */
  readonly score: number;
  readonly band: 'hardened' | 'fair' | 'poor' | 'critical';
  readonly contributors: readonly ScoreContributor[];
}

function bandFor(score: number): SafetyScore['band'] {
  if (score >= 85) return 'hardened';
  if (score >= 60) return 'fair';
  if (score >= 35) return 'poor';
  return 'critical';
}

/**
 * Derives the score from what the internet can actually reach. Only inbound
 * rules contribute exposure penalties; the one egress penalty is the default
 * allow-all path, which is what lets a compromised instance exfiltrate data.
 */
export function safetyScore(state: SecurityGroupsState): SafetyScore {
  const contributors: ScoreContributor[] = [];
  let score = 100;

  const penalise = (label: string, penalty: number): void => {
    contributors.push({ label, penalty });
    score -= penalty;
  };

  for (const group of state.groups) {
    const inboundWorld = group.inbound.filter(isWorld);
    for (const rule of inboundWorld) {
      if (rule.protocol === 'all' || isAllPorts(rule.fromPort, rule.toPort)) {
        penalise(`All traffic open to the internet on ${group.name}`, 40);
        continue;
      }
      const admin = ADMIN_PORTS.find((entry) => coversPort(rule, entry.port));
      if (admin) {
        penalise(`${admin.name} open to the internet on ${group.name}`, 30);
        continue;
      }
      if (rule.protocol === 'tcp' || rule.protocol === 'udp') {
        if (portSpan(rule) >= WIDE_RANGE_PORTS) {
          penalise(`Wide port range ${ruleLabel(rule)} is reachable from the internet`, 10);
        } else {
          penalise(`Port ${ruleLabel(rule)} is reachable from the internet`, 8);
        }
        continue;
      }
      penalise(`ICMP open to the internet on ${group.name}`, 4);
    }

    // The default egress path only matters on a group something is attached to.
    if (attachedInstances(state, group.id).length === 0) continue;
    if (group.outbound.some((rule) => isWorld(rule) && rule.protocol === 'all')) {
      penalise(`Unrestricted outbound traffic on ${group.name}`, 5);
    }
  }

  for (const cycle of referenceCycles(state)) {
    penalise(`Mutual reference between ${cycle[0]} and ${cycle[1]}`, 10);
  }

  const clamped = Math.max(0, Math.min(100, score));
  return { score: clamped, band: bandFor(clamped), contributors };
}

/** Pairs of groups that reference each other, which is a bidirectional grant. */
export function referenceCycles(state: SecurityGroupsState): readonly (readonly [string, string])[] {
  const cycles: [string, string][] = [];
  const references = (from: SgGroup, to: string): boolean =>
    [...from.inbound, ...from.outbound].some(
      (rule) => rule.peer.kind === 'security-group' && rule.peer.value === to,
    );
  for (let i = 0; i < state.groups.length; i += 1) {
    for (let j = i + 1; j < state.groups.length; j += 1) {
      const first = state.groups[i];
      const second = state.groups[j];
      if (!first || !second) continue;
      if (references(first, second.id) && references(second, first.id)) {
        cycles.push([first.name, second.name]);
      }
    }
  }
  return cycles;
}

/* ------------------------------------------------------------------------- *
 * Connectivity
 * ------------------------------------------------------------------------- */

function step(
  steps: TraceStep[],
  verdict: TraceStep['verdict'],
  source: string,
  detail: string,
): void {
  steps.push({ step: steps.length + 1, verdict, source, detail });
}

function firstHostOf(cidr: string): string {
  const block = parseCidr(cidr);
  return block ? block.firstHost.text : cidr;
}

/** Any attached group admitting the packet is enough: rules are additive. */
function anyAllow(
  groups: readonly SgGroup[],
  direction: 'inbound' | 'outbound',
  packet: TrafficPacket,
): { allowed: boolean; evaluation: GroupEvaluation | null; evaluations: readonly GroupEvaluation[] } {
  const evaluations = groups.map((group) =>
    direction === 'inbound' ? evaluateInbound(group, packet) : evaluateOutbound(group, packet),
  );
  const allowed = evaluations.find((entry) => entry.outcome === 'allow') ?? null;
  return { allowed: allowed !== null, evaluation: allowed, evaluations };
}

function groupNames(groups: readonly SgGroup[]): string {
  return groups.map((entry) => entry.name).join(', ');
}

interface TestSource {
  readonly instance: SgInstance | null;
  readonly ip: string;
  readonly groupIds: readonly string[];
  readonly groups: readonly SgGroup[];
}

/** Where the packet starts: an instance with its groups, or a CIDR's first host. */
function resolveTestSource(state: SecurityGroupsState): TestSource {
  const instance =
    state.test.sourceKind === 'instance'
      ? (state.instances.find((entry) => entry.id === state.test.sourceInstanceId) ?? null)
      : null;
  if (instance) {
    return {
      instance,
      ip: instance.privateIp,
      groupIds: instance.securityGroupIds,
      groups: groupsForInstance(state, instance),
    };
  }
  return { instance: null, ip: firstHostOf(state.test.sourceCidr), groupIds: [], groups: [] };
}

/** The packet the current test describes, or `null` when the test is incomplete. */
export function testPacket(state: SecurityGroupsState): TrafficPacket | null {
  const destination = state.instances.find(
    (entry) => entry.id === state.test.destinationInstanceId,
  );
  if (!destination) return null;
  const source = resolveTestSource(state);
  const port = state.test.protocol === 'tcp' || state.test.protocol === 'udp' ? state.test.port : undefined;
  return {
    protocol: state.test.protocol,
    port,
    sourceIp: source.ip,
    destinationIp: destination.privateIp,
    sourceSecurityGroupIds: source.groupIds,
    destinationSecurityGroupIds: destination.securityGroupIds,
  };
}

export interface RuleVerdict {
  readonly verdict: 'allow' | 'skip';
  readonly reason: string;
}

/**
 * Per-rule verdicts for the current packet, so the rule table can show which
 * rule actually decided the trace instead of making the user re-read the list.
 */
export function ruleVerdicts(
  state: SecurityGroupsState,
  groupId: string,
): Readonly<Record<string, RuleVerdict>> {
  const packet = testPacket(state);
  const group = state.groups.find((entry) => entry.id === groupId);
  if (!packet || !group) return {};
  const destination = state.instances.find(
    (entry) => entry.id === state.test.destinationInstanceId,
  );
  const source = resolveTestSource(state);
  const direction = destination?.securityGroupIds.includes(groupId)
    ? 'inbound'
    : source.groupIds.includes(groupId)
      ? 'outbound'
      : null;
  if (!direction) return {};

  const evaluation =
    direction === 'inbound' ? evaluateInbound(group, packet) : evaluateOutbound(group, packet);
  const verdicts: Record<string, RuleVerdict> = {};
  for (const item of evaluation.evaluations) {
    const id = item.rule.id;
    if (!id) continue;
    verdicts[id] = { verdict: item.verdict, reason: item.reason };
  }
  return verdicts;
}

/**
 * Replays the configured test. Steps, in order:
 *
 *  1. `Source · …` — the instance or CIDR the request starts from;
 *  2. `Outbound rules · …` — the client's egress, skipped for internet sources;
 *  3. `Inbound rules · …` — every group attached to the destination;
 *  4. `Return traffic · stateful` (AWS) or `· stateless comparison` (the ACL case).
 */
export function simulateSgConnection(state: SecurityGroupsState): TraceResult {
  const test = state.test;
  const steps: TraceStep[] = [];
  const destination: SgInstance | undefined = state.instances.find(
    (entry) => entry.id === test.destinationInstanceId,
  );

  if (!destination) {
    step(
      steps,
      'error',
      'Destination',
      'The selected destination instance no longer exists, so there is nothing to evaluate.',
    );
    return {
      outcome: 'deny',
      summary: 'Pick a destination instance in the inspector, then run the test again.',
      steps,
    };
  }

  const sourceInstance: SgInstance | undefined =
    test.sourceKind === 'instance'
      ? state.instances.find((entry) => entry.id === test.sourceInstanceId)
      : undefined;
  const resolved = resolveTestSource(state);
  const sourceIp = resolved.ip;
  const sourceGroupIds = resolved.groupIds;
  const sourceGroups = resolved.groups;

  const packet: TrafficPacket = {
    protocol: test.protocol,
    port: test.protocol === 'tcp' || test.protocol === 'udp' ? test.port : undefined,
    sourceIp,
    destinationIp: destination.privateIp,
    sourceSecurityGroupIds: sourceGroupIds,
    destinationSecurityGroupIds: destination.securityGroupIds,
  };
  const request = formatRule(
    { protocol: test.protocol, fromPort: packet.port, toPort: packet.port },
    'from',
    sourceIp,
  );

  if (sourceInstance) {
    step(
      steps,
      'allow',
      `Source · ${sourceInstance.name}`,
      `The request starts on ${sourceInstance.name} at ${sourceInstance.privateIp}, attached to ${groupNames(sourceGroups) || 'no security group'}.`,
    );
  } else {
    step(
      steps,
      'skip',
      `Source · ${test.sourceCidr}`,
      `The request arrives from the CIDR ${test.sourceCidr} (test address ${sourceIp}). It is not an instance, so only CIDR rules can match it — a security-group reference never can.`,
    );
  }

  const destinationGroups = groupsForInstance(state, destination);
  if (destinationGroups.length === 0) {
    step(
      steps,
      'deny',
      `Destination · ${destination.name}`,
      `${destination.name} has no security group attached, so there is no rule set that could admit the packet.`,
    );
    return {
      outcome: 'deny',
      summary: `Denied: ${destination.name} has no security group attached, so nothing can reach it.`,
      steps,
    };
  }

  if (sourceGroups.length > 0) {
    const egress = anyAllow(sourceGroups, 'outbound', packet);
    const target = formatRule(
      { protocol: test.protocol, fromPort: packet.port, toPort: packet.port },
      'to',
      destination.privateIp,
    );
    step(
      steps,
      egress.allowed ? 'allow' : 'deny',
      `Outbound rules · ${groupNames(sourceGroups)}`,
      egress.allowed && egress.evaluation
        ? `${target} is permitted: ${egress.evaluation.reason.toLowerCase()}.`
        : `${target} matches no egress rule, so the request never leaves the instance — security groups deny by default.`,
    );
    if (!egress.allowed) {
      return {
        outcome: 'deny',
        summary: `Denied at the source: ${groupNames(sourceGroups)} has no outbound rule for ${target}.`,
        steps,
      };
    }
  }

  const ingress = anyAllow(destinationGroups, 'inbound', packet);
  const matchText =
    ingress.evaluation === null
      ? `No inbound rule matches ${request}, and security groups deny by default.`
      : `${request} to ${destination.privateIp} is permitted by ${ingress.evaluation.groupName} (${ingress.evaluation.matchedRule ? ruleLabel(ingress.evaluation.matchedRule) : 'no rule'}).`;
  step(
    steps,
    ingress.allowed ? 'allow' : 'deny',
    `Inbound rules · ${groupNames(destinationGroups)}`,
    matchText,
  );
  if (!ingress.allowed) {
    return {
      outcome: 'deny',
      summary: `Denied at the destination: ${groupNames(destinationGroups)} has no inbound rule for ${request} from ${sourceIp}.`,
      steps,
    };
  }

  const replyPort = EPHEMERAL_PORT;
  if (!test.evaluateReplyPath) {
    step(
      steps,
      'allow',
      'Return traffic · stateful',
      `Security groups are stateful: because the inbound connection was allowed, the response from ${destination.name} (${destination.privateIp}) back to ${sourceIp}:${replyPort} is permitted automatically, without any outbound rule on ${groupNames(destinationGroups)}.`,
    );
    return {
      outcome: 'allow',
      summary: `Allowed: ${sourceInstance ? sourceInstance.name : test.sourceCidr} reaches ${destination.name} on ${formatRule(
        { protocol: test.protocol, fromPort: packet.port, toPort: packet.port },
      )}; ${groupNames(destinationGroups)} admits the connection and the reply is handled by the connection tracker.`,
      steps,
    };
  }

  // Stateless comparison: an ACL would have to allow the reply explicitly.
  if (sourceGroups.length === 0) {
    step(
      steps,
      'skip',
      'Return traffic · stateless comparison',
      `The client is outside the VPC, so its outbound rules are not part of this evaluation. A network ACL would still need its own outbound rule for ${replyPort}.`,
    );
    return {
      outcome: 'allow',
      summary: `Allowed: ${test.sourceCidr} reaches ${destination.name}. The reply needs no rule of its own on this side.`,
      steps,
    };
  }

  const reply: TrafficPacket = {
    protocol: test.protocol,
    port: test.protocol === 'tcp' || test.protocol === 'udp' ? replyPort : undefined,
    sourceIp: destination.privateIp,
    destinationIp: sourceIp,
    sourceSecurityGroupIds: destination.securityGroupIds,
    destinationSecurityGroupIds: sourceGroupIds,
  };
  const replyAllowed = anyAllow(sourceGroups, 'outbound', reply);
  step(
    steps,
    replyAllowed.allowed ? 'allow' : 'deny',
    'Return traffic · stateless comparison',
    replyAllowed.allowed
      ? `Modelled as a network ACL, the reply from ${destination.privateIp} to ${sourceIp}:${replyPort} matches an egress rule on ${groupNames(sourceGroups)}, so it would be admitted.`
      : `Modelled as a network ACL, the reply from ${destination.privateIp} to ${sourceIp}:${replyPort} matches no egress rule on ${groupNames(sourceGroups)}. A network ACL is stateless, so it would drop the reply even though the request was allowed.`,
  );

  return {
    outcome: replyAllowed.allowed ? 'allow' : 'deny',
    summary: replyAllowed.allowed
      ? `Allowed: the request and the stateless reply both cross the rule sets.`
      : `Denied on the way back: ${groupNames(sourceGroups)} allows the request but not the reply to ${replyPort}. Security groups are stateful and would not do this; a network ACL would.`,
    steps,
  };
}



/* ------------------------------------------------------------------------- *
 * Findings
 * ------------------------------------------------------------------------- */

const DOC_SG = 'https://docs.aws.amazon.com/vpc/latest/userguide/security-group-rules.html';

function push(findings: Finding[], input: Finding): void {
  findings.push(input);
}

export function collectFindings(state: SecurityGroupsState): readonly Finding[] {
  const findings: Finding[] = [];

  for (const group of state.groups) {
    const attached = attachedInstances(state, group.id);
    const attachedNames = attached.map((entry) => entry.name).join(', ');

    /* --- Administration ports open to the world -------------------------- */
    for (const rule of group.inbound.filter(isWorld)) {
      for (const admin of ADMIN_PORTS) {
        if (!coversPort(rule, admin.port)) continue;
        push(findings, {
          id: `security-groups:security:${admin.port === 22 ? 'ssh' : 'rdp'}-open-to-world:${group.name}`,
          area: 'security',
          severity: 'critical',
          title: `${group.name} accepts ${admin.name} from anywhere on the internet`,
          detail: `${ruleLabel(rule)} admits ${admin.port} from 0.0.0.0/0. That is the most scanned port on the internet: automated scanners find the instance within minutes and begin brute-force attempts, and one successful guess hands over a shell. A security group cannot rate-limit, geo-block or log those attempts.`,
          fix:
            admin.port === 22
              ? 'Remove the 0.0.0.0/0 rule and use AWS Systems Manager (SSM) Session Manager, or scope port 22 to a bastion subnet CIDR.'
              : 'Remove the 0.0.0.0/0 rule and reach the instance through a bastion host, a VPN or SSM port forwarding.',
          resourceName: group.name,
          evidence: [
            { label: 'Rule', value: ruleLabel(rule) },
            { label: 'Reachable from', value: '0.0.0.0/0 — the whole internet' },
            { label: 'Attached to', value: attachedNames.length > 0 ? attachedNames : 'nothing yet' },
          ],
          docsUrl: DOC_SG,
        });
      }
    }

    /* --- All traffic open ------------------------------------------------- */
    for (const rule of group.inbound.filter(isWorld)) {
      if (rule.protocol !== 'all' && !isAllPorts(rule.fromPort, rule.toPort)) continue;
      push(findings, {
        id: `security-groups:security:all-traffic-inbound:${group.name}`,
        area: 'security',
        severity: 'critical',
        title: `${group.name} admits every protocol and port from the internet`,
        detail: `All traffic from 0.0.0.0/0 means any service that starts listening on the instance is immediately reachable from anywhere, including ones you did not intend to expose. This one rule defeats every other rule in the group.`,
        fix: 'Replace it with the specific protocol and port the workload actually serves, for example TCP 443 from 0.0.0.0/0.',
        resourceName: group.name,
        evidence: [{ label: 'Rule', value: ruleLabel(rule) }],
        docsUrl: DOC_SG,
      });
    }

    /* --- Wide range ------------------------------------------------------- */
    for (const rule of group.inbound.filter(isWorld)) {
      if (rule.protocol !== 'tcp' && rule.protocol !== 'udp') continue;
      if (isAllPorts(rule.fromPort, rule.toPort)) continue;
      const span = portSpan(rule);
      if (span < WIDE_RANGE_PORTS) continue;
      push(findings, {
        id: `security-groups:configuration:wide-port-range:${group.name}:${rule.id}`,
        area: 'security',
        severity: 'high',
        title: `${group.name} opens ${formatCount(span)} ports to the internet`,
        detail: `${ruleLabel(rule)} exposes ${formatCount(span)} consecutive ports to 0.0.0.0/0. Ranges are usually chosen because the exact port was unknown; every port in the range that runs a listener is now attack surface.`,
        fix: 'Narrow the rule to the ports the service uses, or place the service behind a load balancer.',
        resourceName: group.name,
        evidence: [
          { label: 'Rule', value: ruleLabel(rule) },
          { label: 'Ports exposed', value: formatCount(span) },
        ],
        docsUrl: DOC_SG,
      });
    }

    /* --- Unrestricted egress ---------------------------------------------- */
    if (attached.length > 0) {
      const openEgress = group.outbound.find((rule) => isWorld(rule) && rule.protocol === 'all');
      if (openEgress) {
        push(findings, {
          id: `security-groups:security:unrestricted-egress:${group.name}`,
          area: 'security',
          severity: 'low',
          title: `${group.name} allows unrestricted outbound traffic`,
          detail: `This is AWS's default egress rule and the reason a compromised instance can do damage: it can reach any address and port, so it can be used for data exfiltration, to download a payload, or to join a mining pool. Egress rules are the cheapest control you are not using.`,
          fix: 'Replace the default with the destinations the workload needs — its dependencies, its package mirrors, its AWS endpoints.',
          resourceName: group.name,
          evidence: [
            { label: 'Rule', value: ruleLabel(openEgress) },
            { label: 'Attached to', value: attachedNames },
          ],
          docsUrl: DOC_SG,
        });
      }
    }

    /* --- No egress at all ------------------------------------------------- */
    if (attached.length > 0 && group.outbound.length === 0) {
      push(findings, {
        id: `security-groups:configuration:no-outbound-rules:${group.name}`,
        area: 'connectivity',
        severity: 'medium',
        title: `${group.name} blocks all outbound traffic`,
        detail: `The group has no egress rules, and security groups deny by default. Anything ${attachedNames} initiates — package installs, AWS API calls, DNS lookups — is dropped at the network interface.`,
        fix: 'Add the egress rules the workload needs, starting with the endpoints it depends on.',
        resourceName: group.name,
        evidence: [
          { label: 'Egress rules', value: '0' },
          { label: 'Attached to', value: attachedNames },
        ],
        docsUrl: DOC_SG,
      });
    }

    /* --- Empty group attached to an instance ------------------------------ */
    if (attached.length > 0 && group.inbound.length === 0 && group.outbound.length === 0) {
      push(findings, {
        id: `security-groups:configuration:empty-group-attached:${group.name}`,
        area: 'configuration',
        severity: 'high',
        title: `${group.name} has no rules and is attached to ${attachedNames}`,
        detail: `An empty group denies every packet in both directions. ${attachedNames} is isolated: no inbound connection completes and no outbound call leaves the interface.`,
        fix: 'Add the inbound and outbound rules the workload needs, or detach the group.',
        resourceName: group.name,
        evidence: [
          { label: 'Inbound rules', value: '0' },
          { label: 'Outbound rules', value: '0' },
          { label: 'Attached to', value: attachedNames },
        ],
        docsUrl: DOC_SG,
      });
    }

    /* --- Duplicate and overlapping rules ---------------------------------- */
    for (const direction of ['inbound', 'outbound'] as const) {
      const rules = direction === 'inbound' ? group.inbound : group.outbound;
      for (let i = 0; i < rules.length; i += 1) {
        for (let j = i + 1; j < rules.length; j += 1) {
          const first = rules[i];
          const second = rules[j];
          if (!first || !second) continue;
          if (first.protocol !== second.protocol) continue;
          if (peerKey(first.peer) !== peerKey(second.peer)) continue;
          const identical =
            first.fromPort === second.fromPort &&
            first.toPort === second.toPort &&
            first.icmpType === second.icmpType &&
            first.icmpCode === second.icmpCode;
          if (identical) {
            push(findings, {
              id: `security-groups:configuration:duplicate-rule:${group.name}:${first.id}:${second.id}`,
              area: 'configuration',
              severity: 'medium',
              title: `${group.name} has the same ${direction} rule twice`,
              detail: `Rules ${first.id} and ${second.id} both say ${ruleLabel(first)}. AWS evaluates every rule and allows on the first match, so the second copy changes nothing — but it makes the group harder to read and hides which rule is actually load-bearing.`,
              fix: 'Delete the duplicate and keep one description that explains why the rule exists.',
              resourceName: group.name,
              evidence: [
                { label: 'Rule A', value: `${first.id}: ${ruleLabel(first)}` },
                { label: 'Rule B', value: `${second.id}: ${ruleLabel(second)}` },
              ],
              docsUrl: DOC_SG,
            });
            continue;
          }
          const overlaps =
            (first.protocol === 'tcp' || first.protocol === 'udp') &&
            !isAllPorts(first.fromPort, first.toPort) &&
            !isAllPorts(second.fromPort, second.toPort) &&
            (first.fromPort ?? 0) <= (second.toPort ?? 0) &&
            (second.fromPort ?? 0) <= (first.toPort ?? 0);
          if (!overlaps) continue;
          push(findings, {
            id: `security-groups:configuration:overlapping-rule:${group.name}:${first.id}:${second.id}`,
            area: 'configuration',
            severity: 'low',
            title: `${group.name} has two overlapping ${direction} ranges`,
            detail: `${ruleLabel(first)} and ${ruleLabel(second)} cover the same ports from the same peer. The wider rule already permits everything the narrower one does.`,
            fix: 'Merge the two rules into the single range you actually need.',
            resourceName: group.name,
            evidence: [
              { label: 'Rule A', value: ruleLabel(first) },
              { label: 'Rule B', value: ruleLabel(second) },
            ],
            docsUrl: DOC_SG,
          });
        }
      }
    }

    /* --- Least-privilege group references --------------------------------- */
    const references = [...group.inbound, ...group.outbound].filter(
      (rule) => rule.peer.kind === 'security-group',
    );
    if (references.length > 0) {
      push(findings, {
        id: `security-groups:security:reference-based-access:${group.name}`,
        area: 'security',
        severity: 'good',
        title: `${group.name} trusts a group, not an address range`,
        detail: `This group admits ${references
          .map((rule) => describePeer(rule.peer))
          .join(', ')} by reference. Membership follows the instances that are attached to the referenced group, so the rule keeps working when the address range changes and cannot be spoofed by an instance outside the group.`,
        resourceName: group.name,
        evidence: references.map((rule) => ({ label: 'Rule', value: ruleLabel(rule) })),
        docsUrl: DOC_SG,
      });
    }

    /* --- Unused group ----------------------------------------------------- */
    const referenced = state.groups.some(
      (other) =>
        other.id !== group.id &&
        [...other.inbound, ...other.outbound].some(
          (rule) => rule.peer.kind === 'security-group' && rule.peer.value === group.id,
        ),
    );
    if (attached.length === 0 && !referenced) {
      push(findings, {
        id: `security-groups:configuration:unused-group:${group.name}`,
        area: 'configuration',
        severity: 'info',
        title: `${group.name} is not attached to anything`,
        detail: `No instance uses this group and no other group references it, so its ${pluralise(
          group.inbound.length + group.outbound.length,
          'rule',
        )} apply to nothing. A security group with no attachments is either a leftover or a half-finished change.`,
        fix: 'Attach it to the instances it was written for, or delete it.',
        resourceName: group.name,
        evidence: [
          { label: 'Inbound rules', value: String(group.inbound.length) },
          { label: 'Outbound rules', value: String(group.outbound.length) },
          { label: 'Attached instances', value: '0' },
        ],
        docsUrl: DOC_SG,
      });
    }
  }

  /* --- Mutual references ------------------------------------------------ */
  for (const [first, second] of referenceCycles(state)) {
    push(findings, {
      id: `security-groups:configuration:group-reference-cycle:${first}:${second}`,
      area: 'security',
      severity: 'high',
      title: `${first} and ${second} reference each other`,
      detail: `${first} admits ${second} and ${second} admits ${first}. Whatever lands in either group can reach the other on the referenced ports, and a new instance attached to one group silently inherits that access. AWS allows the cycle; it is still a widening you probably did not intend.`,
      fix: 'Keep the reference one-directional — the tier that initiates should be the only one named in the other group.',
      evidence: [
        { label: 'Reference A', value: `${first} → ${second}` },
        { label: 'Reference B', value: `${second} → ${first}` },
      ],
      docsUrl: DOC_SG,
    });
  }

  return findings;
}

/* ------------------------------------------------------------------------- *
 * Metrics
 * ------------------------------------------------------------------------- */

export function collectMetrics(state: SecurityGroupsState): readonly Metric[] {
  const score = safetyScore(state);
  const ruleCount = state.groups.reduce(
    (sum, group) => sum + group.inbound.length + group.outbound.length,
    0,
  );
  const exposed = state.groups.reduce(
    (sum, group) => sum + group.inbound.filter(isWorld).length,
    0,
  );
  const references = state.groups.reduce(
    (sum, group) =>
      sum +
      [...group.inbound, ...group.outbound].filter((rule) => rule.peer.kind === 'security-group')
        .length,
    0,
  );

  return [
    {
      id: 'security-groups:metric:groups',
      label: 'Security groups',
      value: formatCount(state.groups.length),
      hint: `${pluralise(state.instances.length, 'instance')} using them`,
    },
    {
      id: 'security-groups:metric:rules',
      label: 'Rules',
      value: formatCount(ruleCount),
      hint: `${pluralise(references, 'group reference')}`,
    },
    {
      id: 'security-groups:metric:safety',
      label: 'Safety score',
      value: `${score.score} / 100`,
      hint: `${score.band} — ${pluralise(score.contributors.length, 'penalty', 'penalties')} applied`,
    },
    {
      id: 'security-groups:metric:exposed',
      label: 'World-open ports',
      value: formatCount(exposed),
      hint: 'Inbound rules whose source is 0.0.0.0/0',
    },
  ];
}

/* ------------------------------------------------------------------------- *
 * Security group versus network ACL
 * ------------------------------------------------------------------------- */

export interface ComparisonPoint {
  readonly heading: string;
  readonly securityGroup: string;
  readonly networkAcl: string;
}

/**
 * The comparison the lab shows next to the trace. Deliberately three lines, not
 * a table of feature tick boxes: this is the mental model an operator needs.
 */
export const SG_VS_NACL_HEADLINE =
  'A network ACL is stateless: the reply needs its own rule. A security group is not.';

export const SG_VS_NACL: readonly ComparisonPoint[] = [
  {
    heading: 'State',
    securityGroup:
      'Stateful. An allowed connection is tracked, so the response returns automatically without an outbound rule.',
    networkAcl:
      'Stateless. Each direction is evaluated on its own, so the reply needs a matching outbound rule or it is dropped.',
  },
  {
    heading: 'Rules',
    securityGroup:
      'Allow only, evaluated as a set. Every rule is checked and the first match allows; there is no deny rule and no ordering.',
    networkAcl:
      'Allow and deny, evaluated in order. The lowest numbered rule that matches decides, and an unmatched packet hits the final deny.',
  },
  {
    heading: 'Scope',
    securityGroup:
      'Attached to a network interface. All groups on the interface are evaluated together, and any one of them can allow the packet.',
    networkAcl:
      'Attached to a subnet. It applies to every instance in the subnet and is the coarse control you reach for in an incident.',
  },
];

/* ------------------------------------------------------------------------- *
 * evaluate
 * ------------------------------------------------------------------------- */

const SEVERITY_ORDER: Readonly<Record<Finding['severity'], number>> = {
  critical: 0,
  high: 1,
  medium: 2,
  low: 3,
  info: 4,
  good: 5,
};

function headlineFor(state: SecurityGroupsState, findings: readonly Finding[]): string {
  if (state.groups.length === 0) {
    return 'No security group yet — create one and the rule editor fills in.';
  }
  const critical = findings.filter((entry) => entry.severity === 'critical').length;
  const score = safetyScore(state);
  if (critical > 0) {
    return `${pluralise(critical, 'critical exposure')} ${critical === 1 ? 'is' : 'are'} reachable from the internet; the safety score is ${score.score} of 100.`;
  }
  const problems = findings.filter((entry) => entry.severity !== 'good').length;
  if (problems > 0) {
    return `${pluralise(problems, 'finding')} to review; the safety score is ${score.score} of 100 (${score.band}).`;
  }
  return `Every rule is scoped to what it needs; the safety score is ${score.score} of 100.`;
}

export function evaluate(state: SecurityGroupsState): SimulationResult {
  const findings = [...collectFindings(state)].sort(
    (a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity] || a.id.localeCompare(b.id),
  );
  return {
    headline: headlineFor(state, findings),
    findings,
    metrics: collectMetrics(state),
    evaluatedAt: UNSTAMPED_TIME,
  };
}

/** Every finding id prefix the evaluation can emit. */
export const SG_FINDING_IDS = [
  'security-groups:security:ssh-open-to-world',
  'security-groups:security:rdp-open-to-world',
  'security-groups:security:all-traffic-inbound',
  'security-groups:configuration:wide-port-range',
  'security-groups:security:unrestricted-egress',
  'security-groups:security:reference-based-access',
  'security-groups:configuration:no-outbound-rules',
  'security-groups:configuration:empty-group-attached',
  'security-groups:configuration:duplicate-rule',
  'security-groups:configuration:overlapping-rule',
  'security-groups:configuration:unused-group',
  'security-groups:configuration:group-reference-cycle',
] as const;
