/**
 * Route-table resolution and internet reachability traces.
 *
 * Public API:
 *  - `RouteEntry`, `RouteTarget`, `RouteTable`, `SubnetRef`  — the routing model
 *  - `resolveRoute(routes, destinationIp)`                   → `RouteMatch`
 *  - `resolveRouteInTable(table, destinationIp)`             → `RouteMatch`
 *  - `routeTargetLabel(target)`                              — `internet gateway igw-0a1b`
 *  - `isPublicSubnet(table | routes)`                        — active `0.0.0.0/0` → `igw`
 *  - `subnetEgressKind(table | routes)`                      → `'igw' | 'nat' | … | 'none'`
 *  - `evaluateInboundFromInternet(input)`                    → `TraceResult`
 *  - `evaluateOutboundToInternet(input)`                     → `TraceResult`
 *
 * Resolution rules, in the order AWS applies them:
 *  1. Only routes whose destination contains the address are candidates.
 *  2. The longest prefix wins, so `10.0.1.0/24` beats `10.0.0.0/16` beats `0.0.0.0/0`.
 *  3. A tie at the same prefix length goes to the `local` route, then to any
 *     route that is not in the `blackhole` state. The VPC's local route always
 *     exists and cannot be deleted, so it dominates its own prefix.
 *  4. A winning route in the `blackhole` state never forwards: the address is
 *     reported as unreachable with the reason naming the dead route.
 *
 * The traces name every hop in the order the packet actually travels, which is
 * not the order the console lists the components in:
 *  - inbound: return-path route lookup → network ACL (subnet boundary) →
 *    security group (network interface) → delivery to the network interface;
 *  - outbound: route lookup → security group egress → network ACL outbound →
 *    the gateway hop that carries the packet off the VPC.
 * The first deny stops the walk, so the steps shown are exactly the hops that
 * were evaluated. A route lookup on the inbound path is a return-path test: the
 * packet is delivered to the subnet either way, but the reply needs the route.
 */
import { cidrContains, parseCidr } from './ipv4';
import { formatRule, protocolLabel, type ProtocolName } from './protocols';
import {
  describePacket,
  evaluateInbound,
  evaluateNacl,
  evaluateOutbound,
  packetRange,
  type NetworkAcl,
  type RuleDirection,
  type SecurityGroup,
  type TrafficPacket,
} from './rules';
import type { TraceResult, TraceStep } from '../types';

export type RouteTargetKind =
  | 'local'
  | 'igw'
  | 'nat'
  | 'egress-only-igw'
  | 'peering'
  | 'transit-gateway'
  | 'vpc-endpoint'
  | 'instance'
  | 'network-interface'
  | 'blackhole';

export interface RouteTarget {
  readonly kind: RouteTargetKind;
  /** Resource id such as `igw-0a1b2c3d`. Required for every kind except `local`. */
  readonly id?: string;
}

export interface RouteEntry {
  /** Destination CIDR, e.g. `0.0.0.0/0` or `10.0.0.0/16`. */
  readonly destination: string;
  readonly target: RouteTarget;
  /** `active` (default) forwards; `blackhole` reports the target as unavailable. */
  readonly status?: 'active' | 'blackhole';
  /** True when the route was learned by propagation rather than added by hand. */
  readonly propagated?: boolean;
}

export interface RouteTable {
  readonly id: string;
  readonly name: string;
  /** The VPC CIDR this table's local route covers. */
  readonly vpcCidr: string;
  readonly routes: readonly RouteEntry[];
  /** Subnets using this table. When present, association is checked. */
  readonly associatedSubnetIds?: readonly string[];
}

export interface SubnetRef {
  readonly id: string;
  readonly name?: string;
  readonly cidr: string;
}

/** One route and why it did or did not win. */
export interface RouteCandidate {
  readonly entry: RouteEntry;
  readonly prefix: number;
  readonly matched: boolean;
  readonly reason: string;
}

export interface RouteMatch {
  readonly entry: RouteEntry | null;
  readonly prefix: number | null;
  readonly matchType: 'local' | 'prefix' | 'none';
  readonly reason: string;
  readonly considered: readonly RouteCandidate[];
}

const KIND_LABELS: Readonly<Record<RouteTargetKind, string>> = {
  local: 'local',
  igw: 'internet gateway',
  nat: 'NAT gateway',
  'egress-only-igw': 'egress-only internet gateway',
  peering: 'VPC peering',
  'transit-gateway': 'transit gateway',
  'vpc-endpoint': 'VPC endpoint',
  instance: 'instance',
  'network-interface': 'network interface',
  blackhole: 'blackhole',
};

/** `internet gateway igw-0a1b2c3d` — used in every route reason. */
export function routeTargetLabel(target: RouteTarget): string {
  const label = KIND_LABELS[target.kind] ?? 'route target';
  return target.id && target.id.length > 0 ? `${label} ${target.id}` : label;
}

function isForwarding(entry: RouteEntry): boolean {
  return entry.status !== 'blackhole' && entry.target.kind !== 'blackhole';
}

function asRoutes(source: RouteTable | readonly RouteEntry[]): readonly RouteEntry[] {
  return Array.isArray(source) ? source : (source as RouteTable).routes;
}

/**
 * Longest-prefix match with local-route dominance on ties and blackhole
 * awareness. Pure: the same table and address always produce the same match.
 */
export function resolveRoute(
  routes: readonly RouteEntry[],
  destinationIp: string,
): RouteMatch {
  if (parseCidr(`${destinationIp}/32`) === null) {
    return {
      entry: null,
      prefix: null,
      matchType: 'none',
      reason: `${destinationIp} is not a valid IPv4 address`,
      considered: [],
    };
  }

  const considered: RouteCandidate[] = [];
  let winner: { entry: RouteEntry; prefix: number } | null = null;

  for (const entry of routes) {
    const block = typeof entry.destination === 'string' ? parseCidr(entry.destination) : null;
    if (!block) {
      considered.push({
        entry,
        prefix: -1,
        matched: false,
        reason: `${String(entry.destination)} is not a valid CIDR block`,
      });
      continue;
    }

    const matched = cidrContains(block, destinationIp);
    considered.push({
      entry,
      prefix: block.prefix,
      matched,
      reason: matched
        ? `${String(entry.destination)} contains ${destinationIp}`
        : `${String(entry.destination)} does not contain ${destinationIp}`,
    });

    if (!matched) continue;
    if (winner === null) {
      winner = { entry, prefix: block.prefix };
      continue;
    }
    if (block.prefix > winner.prefix) {
      winner = { entry, prefix: block.prefix };
      continue;
    }
    if (block.prefix === winner.prefix) {
      // Defensive only: a valid route table holds one static route per
      // destination (AWS refuses a second route for the same CIDR and reserves
      // the local route's destination), so this branch exists for imported or
      // hand-edited state. Callers that create routes should refuse the
      // duplicate first, with `checkRouteDestination`.
      const winnerIsLocal = winner.entry.target.kind === 'local';
      const candidateIsLocal = entry.target.kind === 'local';
      const winnerForwards = isForwarding(winner.entry);
      const candidateForwards = isForwarding(entry);
      if ((candidateIsLocal && !winnerIsLocal) || (candidateForwards && !winnerForwards)) {
        winner = { entry, prefix: block.prefix };
      }
    }
  }

  if (winner === null) {
    return {
      entry: null,
      prefix: null,
      matchType: 'none',
      reason: `No route matches ${destinationIp}, so the packet is dropped`,
      considered,
    };
  }

  if (!isForwarding(winner.entry)) {
    return {
      entry: null,
      prefix: winner.prefix,
      matchType: 'none',
      reason: `The best match for ${destinationIp} is ${winner.entry.destination} → ${routeTargetLabel(winner.entry.target)}, but that route is in the blackhole state, so the packet is dropped`,
      considered: considered.map((candidate) =>
        candidate.matched && candidate.entry === winner?.entry
          ? { ...candidate, reason: `${candidate.reason}, but the route is a blackhole` }
          : candidate,
      ),
    };
  }

  const matchType = winner.entry.target.kind === 'local' ? 'local' : 'prefix';
  return {
    entry: winner.entry,
    prefix: winner.prefix,
    matchType,
    reason:
      matchType === 'local'
        ? `${destinationIp} stays inside the VPC: the local route ${winner.entry.destination} matches`
        : `${destinationIp} matches ${winner.entry.destination} → ${routeTargetLabel(winner.entry.target)}`,
    considered,
  };
}

/** `resolveRoute` against a table's own route list. */
export function resolveRouteInTable(table: RouteTable, destinationIp: string): RouteMatch {
  return resolveRoute(table.routes, destinationIp);
}

/** The route that already owns `destination`, compared as a canonical block. */
export function findRouteConflict(
  routes: readonly RouteEntry[],
  destination: string,
): RouteEntry | null {
  const candidate = parseCidr(destination);
  if (!candidate) return null;
  for (const entry of routes) {
    const block = parseCidr(entry.destination);
    if (!block) continue;
    if (block.network.value === candidate.network.value && block.prefix === candidate.prefix) {
      return entry;
    }
  }
  return null;
}

export type RouteDestinationCheck =
  | { readonly ok: true }
  | { readonly ok: false; readonly reason: string };

export interface RouteDestinationOptions {
  /** The VPC CIDR whose local route is automatic and cannot be replaced. */
  readonly vpcCidr?: string;
}

/**
 * Would AWS accept a route to `destination` in this table?
 *
 * A route table keeps exactly one **static** route per destination, and the
 * `local` route for the VPC CIDR is created with the table and cannot be
 * replaced or duplicated. (A propagated VPN route may share a destination with a
 * static route, with the static route taking precedence; Site-to-Site VPN is out
 * of scope for this simulator, §6.4.) Rejecting the duplicate at creation time is
 * what teaches the rule; `resolveRoute`'s equal-prefix tie-break only exists to
 * keep imported state deterministic and would otherwise hide the mistake.
 *
 * AWS's own error text is not reproduced (§11.1 of `docs/AWS-ACCURACY.md`); the
 * reason is authored copy naming the conflict.
 */
export function checkRouteDestination(
  routes: readonly RouteEntry[],
  destination: string,
  options: RouteDestinationOptions = {},
): RouteDestinationCheck {
  const candidate = parseCidr(destination);
  if (!candidate) {
    return { ok: false, reason: `${destination.trim() || 'The destination'} is not a valid CIDR block` };
  }

  const vpc = options.vpcCidr ? parseCidr(options.vpcCidr) : null;
  if (vpc && vpc.network.value === candidate.network.value && vpc.prefix === candidate.prefix) {
    return {
      ok: false,
      reason: `${candidate.text} is the VPC's local route; it is created with the route table and cannot be replaced`,
    };
  }

  const conflict = findRouteConflict(routes, destination);
  if (conflict) {
    return {
      ok: false,
      reason: `${conflict.destination} is already routed to ${routeTargetLabel(conflict.target)}; a route table keeps one static route per destination`,
    };
  }

  return { ok: true };
}

function defaultRoute(routes: readonly RouteEntry[]): RouteEntry | null {
  for (const entry of routes) {
    const block = parseCidr(entry.destination);
    if (block && block.prefix === 0) return entry;
  }
  return null;
}

/** The target kind of the active `0.0.0.0/0` route, or `'none'`. */
export function subnetEgressKind(
  source: RouteTable | readonly RouteEntry[],
): RouteTargetKind | 'none' {
  const entry = defaultRoute(asRoutes(source));
  if (!entry || !isForwarding(entry)) return 'none';
  return entry.target.kind;
}

/**
 * A subnet is public only when its route table sends `0.0.0.0/0` to an active
 * internet gateway. A NAT gateway, a peering connection or no default route all
 * leave the subnet private.
 */
export function isPublicSubnet(source: RouteTable | readonly RouteEntry[]): boolean {
  return subnetEgressKind(source) === 'igw';
}

export interface InternetPathInput {
  readonly routeTable: RouteTable;
  readonly subnet: SubnetRef;
  readonly sourceIp: string;
  readonly destinationIp: string;
  readonly protocol: ProtocolName;
  readonly port?: number;
  readonly icmpType?: number;
  readonly icmpCode?: number;
  /** Every group attached to the instance must allow; evaluation stops at the first deny. */
  readonly securityGroups?: readonly SecurityGroup[];
  readonly networkAcl?: NetworkAcl | null;
  readonly sourceSecurityGroupIds?: readonly string[];
  readonly destinationSecurityGroupIds?: readonly string[];
}

function subnetLabel(subnet: SubnetRef): string {
  return subnet.name && subnet.name.length > 0
    ? `${subnet.name} (${subnet.cidr})`
    : `${subnet.id} (${subnet.cidr})`;
}

function pushStep(
  steps: TraceStep[],
  verdict: TraceStep['verdict'],
  source: string,
  detail: string,
): void {
  steps.push({ step: steps.length + 1, verdict, source, detail });
}

function toPacket(input: InternetPathInput): TrafficPacket {
  return {
    protocol: input.protocol,
    port: input.port,
    icmpType: input.icmpType,
    icmpCode: input.icmpCode,
    sourceIp: input.sourceIp,
    destinationIp: input.destinationIp,
    sourceSecurityGroupIds: input.sourceSecurityGroupIds,
    destinationSecurityGroupIds: input.destinationSecurityGroupIds,
  };
}

/** Association failure, or `null` when the table applies to the subnet. */
function associationProblem(input: InternetPathInput): string | null {
  const associated = input.routeTable.associatedSubnetIds;
  if (!associated || associated.length === 0) return null;
  if (associated.includes(input.subnet.id)) return null;
  return `Subnet ${subnetLabel(input.subnet)} is associated with a different route table, so ${input.routeTable.name} does not route its traffic`;
}

interface GroupWalk {
  readonly steps: readonly TraceStep[];
  readonly deniedBy: SecurityGroup | null;
}

/** Appends one step per security group in the given direction. */
function walkSecurityGroups(
  groups: readonly SecurityGroup[] | undefined,
  direction: RuleDirection,
  packet: TrafficPacket,
  steps: TraceStep[],
): GroupWalk {
  if (!groups || groups.length === 0) return { steps, deniedBy: null };

  for (const group of groups) {
    const evaluation =
      direction === 'inbound' ? evaluateInbound(group, packet) : evaluateOutbound(group, packet);
    const label = direction === 'inbound' ? 'inbound' : 'outbound';
    pushStep(
      steps,
      evaluation.outcome,
      `Security group ${group.name} (${group.id}) ${label}`,
      evaluation.reason,
    );
    if (evaluation.outcome === 'deny') {
      return { steps, deniedBy: group };
    }
  }
  return { steps, deniedBy: null };
}

function walkNacl(
  acl: NetworkAcl | null | undefined,
  direction: RuleDirection,
  packet: TrafficPacket,
  steps: TraceStep[],
): boolean {
  if (!acl) return false;
  const evaluation = evaluateNacl(acl, direction, packet);
  pushStep(
    steps,
    evaluation.outcome,
    `Network ACL ${acl.name} (${acl.id}) ${direction}`,
    evaluation.reason,
  );
  return evaluation.outcome === 'deny';
}

function names(groups: readonly SecurityGroup[] | undefined): string {
  if (!groups || groups.length === 0) return '';
  return `, the ${groups.map((group) => group.name).join(' and ')} rule set${groups.length > 1 ? 's' : ''}`;
}

/**
 * Internet → instance, in the order the packet travels: the return-path route
 * lookup, then the subnet boundary (network ACL), then the network interface
 * (security groups), then delivery. The internet gateway is the entry hop and is
 * named by the route lookup, which is where its decision belongs: whether the
 * subnet it fronts has a way out again.
 *
 * A private subnet fails at that lookup with the reason that names the NAT
 * gateway, peering connection or missing route that blocks the reply.
 */
export function evaluateInboundFromInternet(input: InternetPathInput): TraceResult {
  const steps: TraceStep[] = [];
  const packet = toPacket(input);
  const spec = packetRange(packet);
  const route = formatRule(spec, 'from', input.sourceIp);
  const problem = associationProblem(input);
  const lookupSource = `Route lookup (return path) ${input.routeTable.name} (${input.routeTable.id})`;

  if (problem) {
    pushStep(steps, 'deny', lookupSource, problem);
    return {
      outcome: 'deny',
      summary: `Denied: ${problem}.`,
      steps,
    };
  }

  const match = resolveRouteInTable(input.routeTable, input.sourceIp);
  if (!match.entry) {
    pushStep(
      steps,
      'deny',
      lookupSource,
      `${match.reason}. This is the return-path check: the inbound packet still reaches the subnet, but with no 0.0.0.0/0 route the reply cannot leave, so the connection is never established and the packet is dropped.`,
    );
    return {
      outcome: 'deny',
      summary: `Denied: route table ${input.routeTable.name} has no 0.0.0.0/0 route, so the reply from ${input.destinationIp} to ${input.sourceIp} cannot leave the subnet and the connection fails.`,
      steps,
    };
  }

  const egressEntry = match.entry;
  if (egressEntry.target.kind !== 'igw') {
    pushStep(
      steps,
      'deny',
      lookupSource,
      `Subnet ${subnetLabel(input.subnet)} is private: its 0.0.0.0/0 route points to ${routeTargetLabel(egressEntry.target)} instead of an internet gateway. This is the return-path check — the inbound packet is delivered to the subnet either way, but the reply has no way out, so no connection from the internet stays open.`,
    );
    return {
      outcome: 'deny',
      summary: `Denied: subnet ${subnetLabel(input.subnet)} is private — 0.0.0.0/0 points to ${routeTargetLabel(egressEntry.target)}, which only carries connections the instance started.`,
      steps,
    };
  }

  pushStep(
    steps,
    'allow',
    lookupSource,
    `Return path: the reply from ${input.destinationIp} to ${input.sourceIp} matches ${egressEntry.destination} → ${routeTargetLabel(egressEntry.target)}.`,
  );

  // The packet crosses the subnet boundary before it reaches the interface, so
  // the network ACL is evaluated first and the security group second.
  if (walkNacl(input.networkAcl, 'inbound', packet, steps)) {
    return {
      outcome: 'deny',
      summary: `Denied by network ACL ${input.networkAcl?.name ?? ''}: no inbound rule allows ${route}.`,
      steps,
    };
  }

  const groups = walkSecurityGroups(input.securityGroups, 'inbound', packet, steps);
  if (groups.deniedBy) {
    return {
      outcome: 'deny',
      summary: `Denied at ${groups.deniedBy.name}: no inbound rule allows ${route}.`,
      steps,
    };
  }

  pushStep(
    steps,
    'allow',
    `Delivered · subnet ${subnetLabel(input.subnet)}`,
    `The packet reaches the network interface in subnet ${subnetLabel(input.subnet)} after the network ACL and security groups accepted it. The reply leaves through 0.0.0.0/0 → ${routeTargetLabel(egressEntry.target)}.`,
  );

  return {
    outcome: 'allow',
    summary: `Allowed: ${route} reaches ${input.destinationIp} through internet gateway ${egressEntry.target.id ?? ''}${input.networkAcl ? `, network ACL ${input.networkAcl.name}` : ''}${names(input.securityGroups)}, and the subnet's 0.0.0.0/0 route carries the reply back out.`,
    steps,
  };
}

/**
 * Instance → internet, in the order the packet actually travels:
 *
 *  1. route lookup — where would the packet go?
 *  2. security-group egress — the interface's filter;
 *  3. network-ACL outbound — the subnet boundary;
 *  4. the gateway hop that actually carries it off the VPC.
 *
 * A NAT gateway is allowed (egress works) but the summary states plainly that
 * nothing inbound can start a connection.
 */
export function evaluateOutboundToInternet(input: InternetPathInput): TraceResult {
  const steps: TraceStep[] = [];
  const packet = toPacket(input);
  const spec = packetRange(packet);
  const target = formatRule(spec, 'to', input.destinationIp);
  const problem = associationProblem(input);
  const lookupSource = `Route lookup ${input.routeTable.name} (${input.routeTable.id})`;

  if (problem) {
    pushStep(steps, 'deny', lookupSource, problem);
    return { outcome: 'deny', summary: `Denied: ${problem}.`, steps };
  }

  const match = resolveRouteInTable(input.routeTable, input.destinationIp);
  if (!match.entry) {
    pushStep(
      steps,
      'deny',
      lookupSource,
      `${match.reason}. The packet never leaves the network interface, so the security groups and network ACL are not reached.`,
    );
    return {
      outcome: 'deny',
      summary: `Denied: no route in ${input.routeTable.name} matches ${input.destinationIp}, so ${protocolLabel(input.protocol)} ${input.port ?? ''} never leaves subnet ${subnetLabel(input.subnet)}.`,
      steps,
    };
  }

  const hop = match.entry;
  if (hop.target.kind === 'local') {
    pushStep(
      steps,
      'deny',
      lookupSource,
      `${input.destinationIp} matches the local route ${hop.destination}, so the traffic stays inside the VPC and is not internet egress.`,
    );
    return {
      outcome: 'deny',
      summary: `Denied: ${input.destinationIp} resolves to the local route, so the traffic stays inside the VPC and cannot be evaluated as internet egress.`,
      steps,
    };
  }

  if (hop.target.kind !== 'igw' && hop.target.kind !== 'nat' && hop.target.kind !== 'egress-only-igw') {
    pushStep(
      steps,
      'deny',
      lookupSource,
      `The route sends ${input.destinationIp} to ${routeTargetLabel(hop.target)}, which is neither an internet nor a NAT gateway, so the packet never reaches the internet.`,
    );
    return {
      outcome: 'deny',
      summary: `Denied: the default route sends ${target} to ${routeTargetLabel(hop.target)}, not to the internet.`,
      steps,
    };
  }

  pushStep(
    steps,
    'allow',
    lookupSource,
    `${input.destinationIp} matches ${hop.destination} → ${routeTargetLabel(hop.target)}, so the packet is addressed to leave the VPC.`,
  );

  const groups = walkSecurityGroups(input.securityGroups, 'outbound', packet, steps);
  if (groups.deniedBy) {
    return {
      outcome: 'deny',
      summary: `Denied at ${groups.deniedBy.name}: no outbound rule allows ${target}.`,
      steps,
    };
  }

  if (walkNacl(input.networkAcl, 'outbound', packet, steps)) {
    return {
      outcome: 'deny',
      summary: `Denied by network ACL ${input.networkAcl?.name ?? ''}: no outbound rule allows ${target}.`,
      steps,
    };
  }

  if (hop.target.kind === 'igw') {
    pushStep(
      steps,
      'allow',
      `Internet gateway ${hop.target.id ?? '(attached)'}`,
      `The internet gateway forwards ${target} to ${input.destinationIp}.`,
    );
  } else {
    pushStep(
      steps,
      'allow',
      `${KIND_LABELS[hop.target.kind]} ${hop.target.id ?? '(attached)'}`,
      `${routeTargetLabel(hop.target)} translates the source address to its own elastic IP and tracks the connection, so the response returns through it; nothing on the internet can start a connection to the instance.`,
    );
  }

  const viaNat = hop.target.kind !== 'igw';
  return {
    outcome: 'allow',
    summary: viaNat
      ? `Allowed: ${target} leaves through ${routeTargetLabel(hop.target)}; the host cannot start a connection inbound because the subnet has no internet gateway route.`
      : `Allowed: ${target} leaves ${subnetLabel(input.subnet)} through ${routeTargetLabel(hop.target)}${names(input.securityGroups)}${input.networkAcl ? ` and network ACL ${input.networkAcl.name}` : ''}.`,
    steps,
  };
}

/** Re-exported so callers can describe a packet without importing two modules. */
export { describePacket };
