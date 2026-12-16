/**
 * Security-group and network-ACL evaluation.
 *
 * Public API:
 *  - `SecurityGroup`, `SecurityGroupRule`, `RulePeer`   — the rule model
 *  - `TrafficPacket`                                    — the packet under test
 *  - `evaluateInbound(group, packet)`                   → `GroupEvaluation`
 *  - `evaluateOutbound(group, packet)`                  → `GroupEvaluation`
 *  - `evaluateSgPath({ packet, sourceGroup?, destinationGroup })` → `TraceResult`
 *  - `NetworkAcl`, `NaclRule`, `evaluateNacl(acl, direction, packet)` → `NaclEvaluation`
 *  - `describePeer(peer)`                               — `0.0.0.0/0`, `security group sg-web`
 *
 * Semantics modelled:
 *  - Security groups are allow-only. There is no deny rule; anything not
 *    matched falls through to the implicit deny, and the reason string says so
 *    in the console's words: `No inbound rule matches TCP 22 from 203.0.113.5`.
 *  - Security groups are stateful. Once inbound is allowed the response is
 *    permitted automatically, so an empty outbound list does not break a
 *    request that the destination initiated no traffic for.
 *  - Network ACLs are stateless and ordered: the lowest matching rule number
 *    wins, and an unmatched packet hits the `*` deny.
 *  - A `prefix-list` peer cannot be resolved from the simulator's state, so it
 *    is reported as skipped and never treated as an allow.
 */
import { cidrContains } from './ipv4';
import {
  formatRule,
  protocolMatches,
  type PacketDescriptor,
  type ProtocolRange,
} from './protocols';
import type { TraceResult, TraceStep } from '../types';

export type RuleDirection = 'inbound' | 'outbound';

/** Where a rule's traffic comes from or goes to. */
export type RulePeer =
  | { readonly kind: 'cidr'; readonly value: string }
  | { readonly kind: 'security-group'; readonly value: string }
  | { readonly kind: 'prefix-list'; readonly value: string }
  | { readonly kind: 'self' };

/** One security-group rule: protocol + ports + peer. */
export interface SecurityGroupRule extends ProtocolRange {
  /** Stable id for the UI; optional so authored state stays terse. */
  readonly id?: string;
  readonly direction: RuleDirection;
  readonly peer: RulePeer;
  readonly description?: string;
}

export interface SecurityGroup {
  readonly id: string;
  readonly name: string;
  readonly inbound: readonly SecurityGroupRule[];
  readonly outbound: readonly SecurityGroupRule[];
  readonly tags?: Readonly<Record<string, string>>;
}

/** One packet as it crosses the boundary being evaluated. */
export interface TrafficPacket extends PacketDescriptor {
  readonly sourceIp: string;
  readonly destinationIp: string;
  /** Security groups the source instance belongs to. */
  readonly sourceSecurityGroupIds?: readonly string[];
  /** Security groups the destination instance belongs to. */
  readonly destinationSecurityGroupIds?: readonly string[];
}

/** Per-rule verdict, used by the rule table's explanation column. */
export interface RuleEvaluation {
  readonly rule: SecurityGroupRule;
  readonly ruleIndex: number;
  readonly verdict: 'allow' | 'skip';
  readonly reason: string;
}

/** The verdict for one security group in one direction. */
export interface GroupEvaluation {
  readonly groupId: string;
  readonly groupName: string;
  readonly direction: RuleDirection;
  readonly outcome: 'allow' | 'deny';
  readonly matchedRule: SecurityGroupRule | null;
  readonly matchedIndex: number | null;
  readonly evaluations: readonly RuleEvaluation[];
  /** Plain-language decision the UI shows verbatim. */
  readonly reason: string;
}

/** Human description of a peer, used in reasons and rule tables. */
export function describePeer(peer: RulePeer): string {
  switch (peer.kind) {
    case 'cidr':
      return peer.value;
    case 'security-group':
      return `security group ${peer.value}`;
    case 'prefix-list':
      return `prefix list ${peer.value}`;
    case 'self':
      return 'itself';
  }
}

/**
 * Does this rule admit the packet? `null` means "not this rule".
 * A prefix list returns a skip, never an allow: the simulator has no prefix-list
 * state, and pretending it matched would teach the wrong lesson.
 */
function ruleVerdict(
  rule: SecurityGroupRule,
  group: SecurityGroup,
  packet: TrafficPacket,
): { verdict: 'allow' } | { verdict: 'skip'; reason: string } | null {
  if (!protocolMatches(rule, packet)) return null;

  const peerIp = rule.direction === 'inbound' ? packet.sourceIp : packet.destinationIp;
  const peerIds =
    rule.direction === 'inbound' ? packet.sourceSecurityGroupIds : packet.destinationSecurityGroupIds;

  switch (rule.peer.kind) {
    case 'cidr':
      return cidrContains(rule.peer.value, peerIp) ? { verdict: 'allow' } : null;
    case 'security-group':
      return peerIds?.includes(rule.peer.value) ? { verdict: 'allow' } : null;
    case 'self':
      return peerIds?.includes(group.id) ? { verdict: 'allow' } : null;
    case 'prefix-list':
      return {
        verdict: 'skip',
        reason: `prefix list ${rule.peer.value} is not modelled by this simulator`,
      };
  }
}

/** `TCP 22 from 203.0.113.5` — the exact wording the console shows. */
export function describePacket(
  packet: TrafficPacket,
  direction: RuleDirection,
): string {
  return formatRule(
    packetRange(packet),
    direction === 'inbound' ? 'from' : 'to',
    direction === 'inbound' ? packet.sourceIp : packet.destinationIp,
  );
}

/**
 * A single packet expressed as a one-port rule range, so `formatRule` can
 * describe it: `{ protocol: 'tcp', port: 443 }` → `TCP 443`.
 */
export function packetRange(packet: PacketDescriptor): ProtocolRange {
  return {
    protocol: packet.protocol,
    fromPort: packet.port,
    toPort: packet.port,
    icmpType: packet.icmpType,
    icmpCode: packet.icmpCode,
  };
}

function evaluateGroup(
  group: SecurityGroup,
  direction: RuleDirection,
  packet: TrafficPacket,
): GroupEvaluation {
  const rules = direction === 'inbound' ? group.inbound : group.outbound;
  const evaluations: RuleEvaluation[] = [];
  let matchedRule: SecurityGroupRule | null = null;
  let matchedIndex: number | null = null;
  const skipped: string[] = [];

  rules.forEach((rule, index) => {
    const verdict = ruleVerdict(rule, group, packet);
    if (verdict === null) {
      evaluations.push({
        rule,
        ruleIndex: index,
        verdict: 'skip',
        reason: `${formatRule(rule, direction === 'inbound' ? 'from' : 'to', describePeer(rule.peer))} does not match this packet`,
      });
      return;
    }

    if (verdict.verdict === 'skip') {
      skipped.push(verdict.reason);
      evaluations.push({
        rule,
        ruleIndex: index,
        verdict: 'skip',
        reason: verdict.reason,
      });
      return;
    }

    evaluations.push({
      rule,
      ruleIndex: index,
      verdict: 'allow',
      reason: `Allowed by ${formatRule(rule, direction === 'inbound' ? 'from' : 'to', describePeer(rule.peer))}`,
    });
    if (matchedRule === null) {
      matchedRule = rule;
      matchedIndex = index;
    }
  });

  const matched = matchedRule as SecurityGroupRule | null;
  if (matched !== null) {
    return {
      groupId: group.id,
      groupName: group.name,
      direction,
      outcome: 'allow',
      matchedRule: matched,
      matchedIndex,
      evaluations,
      reason: `Allowed by ${formatRule(
        matched,
        direction === 'inbound' ? 'from' : 'to',
        describePeer(matched.peer),
      )}`,
    };
  }

  const base = `No ${direction} rule matches ${describePacket(packet, direction)}`;
  const suffix =
    skipped.length > 0 ? ` (${[...new Set(skipped)].join('; ')} — nothing is assumed)` : '';

  return {
    groupId: group.id,
    groupName: group.name,
    direction,
    outcome: 'deny',
    matchedRule: null,
    matchedIndex: null,
    evaluations,
    reason: `${base}${suffix}`,
  };
}

/** Inbound verdict for a group. Deny-by-omission when nothing matches. */
export function evaluateInbound(group: SecurityGroup, packet: TrafficPacket): GroupEvaluation {
  return evaluateGroup(group, 'inbound', { ...packet });
}

/** Outbound verdict for a group. Deny-by-omission when nothing matches. */
export function evaluateOutbound(group: SecurityGroup, packet: TrafficPacket): GroupEvaluation {
  return evaluateGroup(group, 'outbound', { ...packet });
}

export interface SgPathInput {
  readonly packet: TrafficPacket;
  /** The instance's own group. Omitted for traffic arriving from the internet. */
  readonly sourceGroup?: SecurityGroup | null;
  readonly destinationGroup: SecurityGroup;
}

function step(index: number, verdict: TraceStep['verdict'], source: string, detail: string): TraceStep {
  return { step: index, verdict, source, detail };
}

/**
 * Walks a request across security groups, in order:
 *
 *  1. source group outbound (`sg-web outbound rules`) — skipped when the
 *     traffic arrives from the internet;
 *  2. destination group inbound (`sg-db inbound rules`);
 *  3. the stateful return path, which needs no rule of its own.
 *
 * The first deny stops the walk, so the steps the user sees are exactly the
 * hops that were evaluated.
 */
export function evaluateSgPath(input: SgPathInput): TraceResult {
  const { packet, sourceGroup, destinationGroup } = input;
  const steps: TraceStep[] = [];
  const spec = packetRange(packet);
  const route = formatRule(spec, 'from', packet.sourceIp);

  if (sourceGroup) {
    const egress = evaluateOutbound(sourceGroup, packet);
    const target = formatRule(spec, 'to', packet.destinationIp);
    steps.push(
      step(
        1,
        egress.outcome,
        `Security group ${sourceGroup.name} (${sourceGroup.id}) outbound`,
        egress.outcome === 'allow'
          ? `${target} is permitted by the egress rule set (${describePeer(
              egress.matchedRule?.peer ?? { kind: 'cidr', value: packet.destinationIp },
            )}).`
          : `${target} matches no egress rule, and security groups deny by default, so the request never leaves the instance.`,
      ),
    );

    if (egress.outcome === 'deny') {
      return {
        outcome: 'deny',
        summary: `Denied at the source: ${sourceGroup.name} has no outbound rule for ${formatRule(spec, 'to', packet.destinationIp)}.`,
        steps,
      };
    }
  }

  const ingress = evaluateInbound(destinationGroup, packet);
  const nextStep = steps.length + 1;
  steps.push(
    step(
      nextStep,
      ingress.outcome,
      `Security group ${destinationGroup.name} (${destinationGroup.id}) inbound`,
      ingress.outcome === 'allow'
        ? `${route} is permitted by the ingress rule set.`
        : `${route} matches no ingress rule, and security groups deny by default.`,
    ),
  );

  if (ingress.outcome === 'deny') {
    return {
      outcome: 'deny',
      summary: `Denied at the destination: ${destinationGroup.name} has no inbound rule for ${route}.`,
      steps,
    };
  }

  steps.push(
    step(
      steps.length + 1,
      'allow',
      'Return traffic · stateful',
      `Security groups are stateful: because the inbound connection was allowed, the response back to ${packet.sourceIp} is permitted automatically without a separate outbound rule.`,
    ),
  );

  return {
    outcome: 'allow',
    summary: `Allowed: ${route} to ${packet.destinationIp} crosses the egress rule set and ${destinationGroup.name} ingress, and the response is handled by the stateful rule set.`,
    steps,
  };
}

/* ------------------------------------------------------------------------- *
 * Network ACLs — stateless, ordered by rule number
 * ------------------------------------------------------------------------- */

export interface NaclRule extends ProtocolRange {
  /** 1–32766. The lowest matching rule number decides. */
  readonly ruleNumber: number;
  readonly action: 'allow' | 'deny';
  /** IPv4 CIDR this rule applies to. */
  readonly cidr: string;
}

export interface NetworkAcl {
  readonly id: string;
  readonly name: string;
  readonly inbound: readonly NaclRule[];
  readonly outbound: readonly NaclRule[];
}

export interface NaclEvaluation {
  readonly aclId: string;
  readonly aclName: string;
  readonly direction: RuleDirection;
  readonly outcome: 'allow' | 'deny';
  readonly matchedRule: NaclRule | null;
  readonly reason: string;
  /** Always true: NACLs do not track connection state, unlike security groups. */
  readonly stateless: true;
}

/**
 * Ordered NACL evaluation. A packet is compared against each rule in ascending
 * rule number; the first rule whose CIDR, protocol and ports match decides. No
 * match means the `*` deny at the bottom of every NACL.
 */
export function evaluateNacl(
  acl: NetworkAcl,
  direction: RuleDirection,
  packet: TrafficPacket,
): NaclEvaluation {
  const rules = direction === 'inbound' ? acl.inbound : acl.outbound;
  const peerIp = direction === 'inbound' ? packet.sourceIp : packet.destinationIp;
  const ordered = [...rules].sort((a, b) => a.ruleNumber - b.ruleNumber);
  const spec = packetRange(packet);

  for (const rule of ordered) {
    if (!cidrContains(rule.cidr, peerIp)) continue;
    if (!protocolMatches(rule, packet)) continue;
    return {
      aclId: acl.id,
      aclName: acl.name,
      direction,
      outcome: rule.action === 'allow' ? 'allow' : 'deny',
      matchedRule: rule,
      reason:
        rule.action === 'allow'
          ? `Rule ${rule.ruleNumber} allows ${formatRule(spec, direction === 'inbound' ? 'from' : 'to', rule.cidr)}`
          : `Rule ${rule.ruleNumber} denies ${formatRule(spec, direction === 'inbound' ? 'from' : 'to', rule.cidr)}`,
      stateless: true,
    };
  }

  return {
    aclId: acl.id,
    aclName: acl.name,
    direction,
    outcome: 'deny',
    matchedRule: null,
    reason: `No ${direction} NACL rule matches ${describePacket(packet, direction)}, and this ACL has no catch-all allow (*), so the packet is dropped`,
    stateless: true,
  };
}
