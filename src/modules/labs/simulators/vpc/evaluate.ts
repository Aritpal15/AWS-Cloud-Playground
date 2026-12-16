/**
 * Amazon VPC simulator — evaluation.
 *
 * Two pure products come out of `evaluate`:
 *
 *  - the `SimulationResult` (headline, findings, metrics) the shell renders in
 *    the inspector; and
 *  - `simulateConnection`, the numbered `TraceResult` that names every hop a
 *    packet takes: source → subnet association → route lookup → gateway hop →
 *    subnet exposure → security group → response path.
 *
 * Route resolution is delegated to `@simulation/net/routes` so the VPC, the load
 * balancer and any scenario check resolve routes identically. The only thing
 * added here is AWS's implicit `local` route, which every route table has and
 * which can never be removed.
 */
import {
  awsUsableAddressCount,
  cidrContains,
  cidrCoveredBy,
  cidrOverlaps,
  parseCidr,
} from '@simulation/net/ipv4';
import { formatRule, protocolMatches } from '@simulation/net/protocols';
import type { PacketDescriptor } from '@simulation/net/protocols';
import {
  routeTargetLabel,
  resolveRoute,
  subnetEgressKind,
  type RouteEntry,
  type RouteMatch,
  type RouteTargetKind,
} from '@simulation/net/routes';
import { formatCount, formatUsd, pluralise } from '@lib/format';
import {
  HOURS_PER_MONTH,
  NAT_GATEWAY_HOURLY_USD,
  PUBLIC_IPV4_HOURLY_USD,
  internetGatewayFor,
  natGatewaysFor,
  subnetsInVpc,
} from './state';
import type {
  Finding,
  Metric,
  SimulationResult,
  TraceResult,
  TraceStep,
} from '@simulation/types';
import type {
  Instance,
  InstanceInboundRule,
  Subnet,
  VpcRouteTable,
  VpcState,
} from './types';

/**
 * `evaluate` is a pure function, so it cannot read the clock. It stamps this
 * sentinel and the workspace replaces it with the real time when it renders —
 * which is exactly where `docs/ARCHITECTURE.md` puts the responsibility.
 */
export const UNSTAMPED_TIME = '1970-01-01T00:00:00.000Z';

/** RFC 5737 documentation address used as "somewhere on the internet". */
export const INTERNET_TEST_PEER = '198.51.100.7';

/* ------------------------------------------------------------------------- *
 * Route and egress resolution
 * ------------------------------------------------------------------------- */

/** A route table joined with the VPC CIDR its local route covers. */
export interface VpcRouteTableView extends VpcRouteTable {
  readonly vpcCidr: string;
}

/**
 * The table that actually governs a subnet: the associated one, or the VPC's
 * main table when the subnet has no explicit association.
 */
export function effectiveRouteTable(subnet: Subnet, state: VpcState): VpcRouteTableView | null {
  const vpc = state.vpcs.find((entry) => entry.id === subnet.vpcId);
  if (!vpc) return null;
  const table =
    state.routeTables.find((entry) => entry.id === subnet.routeTableId) ??
    state.routeTables.find((entry) => entry.vpcId === subnet.vpcId && entry.isMain) ??
    null;
  if (!table) return null;
  return { ...table, vpcCidr: vpc.cidr };
}

/** The table's routes plus the implicit `local` route AWS never lets you delete. */
export function effectiveRoutes(table: VpcRouteTableView): readonly RouteEntry[] {
  const hasLocal = table.routes.some((entry) => entry.target.kind === 'local');
  if (hasLocal) return table.routes;
  const local: RouteEntry = {
    destination: table.vpcCidr,
    target: { kind: 'local' },
    status: 'active',
    propagated: true,
  };
  return [local, ...table.routes];
}

/** Longest-prefix match for an address, with the local route included. */
export function resolveSubnetRoute(table: VpcRouteTableView, destinationIp: string): RouteMatch {
  return resolveRoute(effectiveRoutes(table), destinationIp);
}

export type SubnetAccess = 'public' | 'private' | 'isolated' | 'unknown';

export interface EgressDecision {
  readonly access: SubnetAccess;
  readonly table: VpcRouteTableView | null;
  /** The active `0.0.0.0/0` entry, or null when the subnet has no default route. */
  readonly defaultEntry: RouteEntry | null;
  readonly targetKind: RouteTargetKind | 'none';
  /** False when the route names a gateway that no longer exists. */
  readonly targetResolved: boolean;
}

/**
 * Derives what a subnet can reach. A subnet is public only when its route table
 * sends `0.0.0.0/0` to an internet gateway that is actually attached — the
 * definition AWS documents, computed rather than labelled.
 */
export function egressDecision(subnet: Subnet, state: VpcState): EgressDecision {
  const table = effectiveRouteTable(subnet, state);
  if (!table) {
    return { access: 'unknown', table: null, defaultEntry: null, targetKind: 'none', targetResolved: false };
  }
  const routes = effectiveRoutes(table);
  const kind = subnetEgressKind(routes);
  const defaultEntry =
    routes.find((entry) => parseCidr(entry.destination)?.prefix === 0) ?? null;
  const targetResolved = resolveTarget(defaultEntry, state) !== null;
  const access: SubnetAccess =
    kind === 'igw'
      ? targetResolved
        ? 'public'
        : 'isolated'
      : kind === 'none'
        ? 'isolated'
        : targetResolved
          ? 'private'
          : 'isolated';
  return { access, table, defaultEntry, targetKind: kind, targetResolved };
}

export interface ResolvedTargetInfo {
  readonly kind: RouteTargetKind;
  readonly label: string;
  readonly vpcId: string | null;
  readonly subnetId: string | null;
  /** The address the target translates to, when it has one (a NAT's Elastic IP). */
  readonly address: string | null;
}

function resolveTarget(entry: RouteEntry | null, state: VpcState): ResolvedTargetInfo | null {
  if (!entry) return null;
  const target = entry.target;
  if (target.kind === 'local') {
    return { kind: 'local', label: 'local', vpcId: null, subnetId: null, address: null };
  }
  if (target.id === undefined) return null;
  switch (target.kind) {
    case 'igw':
    case 'egress-only-igw': {
      const gateway = state.internetGateways.find((item) => item.id === target.id);
      if (!gateway) return null;
      return {
        kind: target.kind,
        label: `${gateway.name} (${gateway.id})`,
        vpcId: gateway.vpcId,
        subnetId: null,
        address: null,
      };
    }
    case 'nat': {
      const nat = state.natGateways.find((item) => item.id === target.id);
      if (!nat) return null;
      return {
        kind: target.kind,
        label: `${nat.name} (${nat.id})`,
        vpcId: nat.vpcId,
        subnetId: nat.subnetId,
        address: nat.publicIp,
      };
    }
    default:
      return {
        kind: target.kind,
        label: routeTargetLabel(target),
        vpcId: null,
        subnetId: null,
        address: null,
      };
  }
}

/** The derived access state, used by the rail, the canvas and the findings. */
export function subnetAccess(subnet: Subnet, state: VpcState): SubnetAccess {
  return egressDecision(subnet, state).access;
}

export function subnetOf(instance: Instance, state: VpcState): Subnet | null {
  return state.subnets.find((entry) => entry.id === instance.subnetId) ?? null;
}

/* ------------------------------------------------------------------------- *
 * Cost
 * ------------------------------------------------------------------------- */

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

export interface CostEstimate {
  readonly natGatewayCount: number;
  readonly publicIpv4Count: number;
  readonly natCostUsd: number;
  readonly publicIpv4CostUsd: number;
  readonly totalUsd: number;
}

/**
 * Monthly cost of the two address-related charges this design incurs: NAT
 * gateways ($0.045/hour) and public IPv4 addresses ($0.005/hour). Every NAT
 * gateway consumes an Elastic IP, so it costs one public IPv4 on top.
 */
export function estimateMonthlyCost(state: VpcState): CostEstimate {
  const natGatewayCount = state.natGateways.length;
  const instancePublicIps = state.instances.filter((entry) => entry.publicIp !== null).length;
  const publicIpv4Count = instancePublicIps + natGatewayCount;
  const natCostUsd = round2(natGatewayCount * NAT_GATEWAY_HOURLY_USD * HOURS_PER_MONTH);
  const publicIpv4CostUsd = round2(publicIpv4Count * PUBLIC_IPV4_HOURLY_USD * HOURS_PER_MONTH);
  return {
    natGatewayCount,
    publicIpv4Count,
    natCostUsd,
    publicIpv4CostUsd,
    totalUsd: round2(natCostUsd + publicIpv4CostUsd),
  };
}

/* ------------------------------------------------------------------------- *
 * Connectivity simulation
 * ------------------------------------------------------------------------- */

function step(
  steps: TraceStep[],
  verdict: TraceStep['verdict'],
  source: string,
  detail: string,
): void {
  steps.push({ step: steps.length + 1, verdict, source, detail });
}

function packetPort(test: VpcState['test']): number | undefined {
  return test.protocol === 'tcp' || test.protocol === 'udp' ? test.port : undefined;
}

export interface IngressDecision {
  readonly allowed: boolean;
  readonly rule: InstanceInboundRule | null;
  readonly reason: string;
}

/** Does the instance's reduced security-group model admit this packet? */
export function evaluateInstanceIngress(
  instance: Instance,
  packet: PacketDescriptor,
  sourceIp: string,
): IngressDecision {
  for (const rule of instance.inbound) {
    if (!protocolMatches(rule, packet)) continue;
    if (!cidrContains(rule.cidr, sourceIp)) continue;
    return {
      allowed: true,
      rule,
      reason: `${formatRule(rule, 'from', rule.cidr)} is admitted`,
    };
  }
  return {
    allowed: false,
    rule: null,
    reason: `no inbound rule in ${instance.securityGroupName} matches ${formatRule(
      { protocol: packet.protocol, fromPort: packet.port, toPort: packet.port },
      'from',
      sourceIp,
    )}`,
  };
}

function deny(steps: readonly TraceStep[], summary: string): TraceResult {
  return { outcome: 'deny', summary, steps };
}

/**
 * Replays the configured test and returns every hop with its verdict.
 *
 * The four shapes the simulator models are: internet → instance (inbound),
 * instance → instance (inside the VPC), instance → internet (egress) and
 * internet → internet, which is rejected as meaningless.
 */
export function simulateConnection(state: VpcState): TraceResult {
  const test = state.test;
  const steps: TraceStep[] = [];
  const destination =
    test.destinationKind === 'instance'
      ? (state.instances.find((entry) => entry.id === test.destinationInstanceId) ?? null)
      : null;
  const source =
    test.sourceKind === 'instance'
      ? (state.instances.find((entry) => entry.id === test.sourceInstanceId) ?? null)
      : null;
  const packet: PacketDescriptor = { protocol: test.protocol, port: packetPort(test) };

  if (test.sourceKind === 'instance' && source === null) {
    step(steps, 'error', 'Source', 'The selected source instance no longer exists.');
    return deny(steps, 'Pick a source instance in the inspector, then run the test again.');
  }
  if (test.destinationKind === 'internet' && test.sourceKind === 'internet') {
    step(
      steps,
      'error',
      'Route lookup',
      'Both ends are outside the VPC, so no route table in this design is consulted.',
    );
    return deny(steps, 'Choose an instance at one end of the test; the internet cannot reach itself.');
  }
  if (test.destinationKind === 'instance' && destination === null) {
    step(steps, 'error', 'Destination', 'The selected destination instance no longer exists.');
    return deny(steps, 'Pick a destination instance in the inspector, then run the test again.');
  }

  if (test.sourceKind === 'internet') {
    step(
      steps,
      'skip',
      'Source · internet',
      `The request originates on the internet from ${INTERNET_TEST_PEER} and enters through the VPC's internet gateway.`,
    );
    return inboundFromInternet(state, steps, destination as Instance, packet);
  }

  const origin = source as Instance;
  const originSubnet = subnetOf(origin, state);
  if (!originSubnet) {
    step(steps, 'error', 'Subnet association', `${origin.name} has no subnet.`);
    return deny(steps, 'Move the instance into a subnet before testing.');
  }
  step(
    steps,
    'allow',
    `Source · ${origin.name}`,
    `The request starts on ${origin.name} at ${origin.privateIp} in ${originSubnet.name}.`,
  );

  if (test.destinationKind === 'internet') {
    return outboundToInternet(state, steps, origin, originSubnet, packet);
  }

  return instanceToInstance(state, steps, origin, originSubnet, destination as Instance, packet);
}

function associationStep(
  steps: TraceStep[],
  subnet: Subnet,
  table: VpcRouteTableView | null,
  explicit: boolean,
): void {
  if (!table) {
    step(steps, 'deny', 'Subnet association', `${subnet.name} has no route table at all.`);
    return;
  }
  step(
    steps,
    'allow',
    `Subnet association · ${subnet.name}`,
    explicit
      ? `${subnet.name} is explicitly associated with ${table.name} (${table.id}).`
      : `${subnet.name} has no explicit association, so the VPC's main table ${table.name} governs it.`,
  );
}

function inboundFromInternet(
  state: VpcState,
  steps: TraceStep[],
  destination: Instance,
  packet: PacketDescriptor,
): TraceResult {
  const subnet = state.subnets.find((entry) => entry.id === destination.subnetId) ?? null;
  if (!subnet) {
    step(steps, 'error', 'Subnet association', `${destination.name} has no subnet.`);
    return deny(steps, 'The destination instance is not in a subnet.');
  }
  const vpc = state.vpcs.find((entry) => entry.id === subnet.vpcId) ?? null;
  const gateway = vpc ? internetGatewayFor(state, vpc.id) : null;
  if (!gateway) {
    step(
      steps,
      'deny',
      'Internet gateway',
      `No internet gateway is attached to ${vpc?.name ?? 'the VPC'}, so nothing outside AWS can reach it. Packets are dropped before routing.`,
    );
    return deny(
      steps,
      'Denied at the internet gateway: without an attached gateway the VPC has no path to or from the internet.',
    );
  }
  step(
    steps,
    'allow',
    `Internet gateway · ${gateway.name}`,
    `${gateway.name} is attached to ${vpc?.name ?? 'the VPC'}, so the packet can cross the VPC boundary.`,
  );

  const decision = egressDecision(subnet, state);
  associationStep(steps, subnet, decision.table, subnet.routeTableId !== null);

  const route = decision.table ? resolveSubnetRoute(decision.table, destination.privateIp) : null;
  if (!route || route.entry === null) {
    step(
      steps,
      'deny',
      'Route lookup · local',
      `No route in ${decision.table?.name ?? 'the table'} matches ${destination.privateIp}, so the packet has nowhere to go.`,
    );
    return deny(steps, `Denied: no route to ${destination.privateIp}.`);
  }
  step(
    steps,
    'allow',
    `Route lookup · ${route.matchType === 'local' ? 'local' : 'prefix'}`,
    `${destination.privateIp} matches the local route ${decision.table?.vpcCidr ?? ''}, so the packet is forwarded inside the VPC to ${subnet.name}.`,
  );

  if (decision.access !== 'public') {
    step(
      steps,
      'deny',
      `Subnet exposure · ${subnet.name}`,
      `${subnet.name} is ${decision.access}: its route table does not send 0.0.0.0/0 to an internet gateway, so an inbound connection from the internet is dropped at the boundary.`,
    );
    return deny(
      steps,
      `Denied: ${subnet.name} is ${decision.access}, so nothing on the internet can initiate a connection to ${destination.name}.`,
    );
  }
  step(
    steps,
    'allow',
    `Subnet exposure · ${subnet.name}`,
    `${subnet.name} sends 0.0.0.0/0 to an internet gateway, which is what makes it public.`,
  );

  if (destination.publicIp === null) {
    step(
      steps,
      'deny',
      `Public IPv4 · ${destination.name}`,
      `${destination.name} has no public IPv4 address, so the internet gateway has no address to translate to ${destination.privateIp}.`,
    );
    return deny(
      steps,
      `Denied: ${destination.name} has no public IPv4 address, so it is not reachable from the internet even though its subnet is public.`,
    );
  }
  step(
    steps,
    'allow',
    `Public IPv4 · ${destination.name}`,
    `The internet gateway translates ${destination.publicIp} to the private address ${destination.privateIp}.`,
  );

  const ingress = evaluateInstanceIngress(destination, packet, INTERNET_TEST_PEER);
  step(
    steps,
    ingress.allowed ? 'allow' : 'deny',
    `Security group inbound · ${destination.securityGroupName}`,
    ingress.allowed
      ? `${ingress.reason} for ${INTERNET_TEST_PEER}.`
      : `No inbound rule matches, and security groups deny by default: ${ingress.reason}.`,
  );
  if (!ingress.allowed) {
    return deny(
      steps,
      `Denied at the destination: ${destination.securityGroupName} has no inbound rule for this traffic, so the packet is dropped at the elastic network interface.`,
    );
  }

  step(
    steps,
    'allow',
    'Response path · stateful',
    `Security groups are stateful, so the response from ${destination.privateIp} back to ${INTERNET_TEST_PEER} is allowed by the connection tracking table without an outbound rule.`,
  );

  return {
    outcome: 'allow',
    summary: `Allowed: the internet reaches ${destination.name} (${destination.publicIp}) through ${subnet.name} and ${destination.securityGroupName} admits the traffic.`,
    steps,
  };
}

function outboundToInternet(
  state: VpcState,
  steps: TraceStep[],
  origin: Instance,
  subnet: Subnet,
  packet: PacketDescriptor,
): TraceResult {
  const decision = egressDecision(subnet, state);
  associationStep(steps, subnet, decision.table, subnet.routeTableId !== null);

  if (!decision.table || decision.targetKind === 'none') {
    step(
      steps,
      'deny',
      'Route lookup · none',
      `${decision.table?.name ?? 'The route table'} has no 0.0.0.0/0 route, so there is no path off the subnet. The packet is dropped before it leaves the VPC.`,
    );
    return deny(
      steps,
      `Denied: ${subnet.name} has no default route. A private subnet needs a NAT gateway or a VPC endpoint to reach anything outside the VPC.`,
    );
  }

  step(
    steps,
    'allow',
    'Route lookup · prefix',
    `${INTERNET_TEST_PEER} matches 0.0.0.0/0 → ${routeTargetLabel(decision.defaultEntry?.target ?? { kind: 'blackhole' })}.`,
  );

  const resolved = resolveTarget(decision.defaultEntry, state);

  if (decision.targetKind === 'nat') {
    if (resolved === null) {
      step(
        steps,
        'deny',
        'NAT gateway',
        'The route points at a NAT gateway that no longer exists, so the target is a blackhole.',
      );
      return deny(steps, 'Denied: the NAT gateway in the default route has been deleted.');
    }
    const natSubnet = state.subnets.find((entry) => entry.id === resolved.subnetId) ?? null;
    const natAccess = natSubnet ? subnetAccess(natSubnet, state) : 'unknown';
    if (natAccess !== 'public') {
      step(
        steps,
        'deny',
        'NAT gateway',
        `${resolved.label} sits in ${natSubnet?.name ?? 'an unknown subnet'}, which is ${natAccess}. A NAT gateway must live in a public subnet: it forwards through its own subnet's route table, so without a 0.0.0.0/0 route to an internet gateway it has no path out.`,
      );
      return deny(
        steps,
        `Denied at the NAT gateway: ${resolved.label} is not in a public subnet, so it has no path to the internet.`,
      );
    }
    step(
      steps,
      'allow',
      'NAT gateway',
      `${resolved.label} is in the public subnet ${natSubnet?.name ?? ''} and translates ${origin.privateIp} to its Elastic IP ${resolved.address ?? ''}. The NAT gateway also follows its own subnet's 0.0.0.0/0 route to the internet gateway.`,
    );
  } else if (decision.targetKind === 'igw') {
    if (origin.publicIp === null) {
      step(
        steps,
        'deny',
        'Internet gateway',
        `The route points at ${resolved?.label ?? 'an internet gateway'}, but ${origin.name} has no public IPv4 address, so there is no address for the gateway to translate.`,
      );
      return deny(
        steps,
        `Denied: ${origin.name} sits behind an internet gateway route but has no public IPv4 address. Add one, or route the subnet through a NAT gateway instead.`,
      );
    }
    step(
      steps,
      'allow',
      'Internet gateway',
      `${origin.name} keeps its public address ${origin.publicIp} and the internet gateway forwards the packet outward.`,
    );
  } else if (decision.targetKind === 'egress-only-igw') {
    step(
      steps,
      'deny',
      'Egress-only internet gateway',
      'An egress-only internet gateway forwards IPv6 only, so an IPv4 packet has no path out.',
    );
    return deny(steps, 'Denied: an egress-only internet gateway does not forward IPv4 traffic.');
  } else {
    const label = routeTargetLabel(decision.defaultEntry?.target ?? { kind: 'blackhole' });
    step(
      steps,
      'deny',
      'Default route',
      `The 0.0.0.0/0 route points at ${label}, which does not provide internet egress.`,
    );
    return deny(
      steps,
      `Denied: ${label} gives no path to the internet from ${subnet.name}.`,
    );
  }

  step(
    steps,
    'allow',
    `Security group outbound · ${origin.securityGroupName}`,
    `${origin.securityGroupName} uses the default egress rule that allows all outbound traffic, so the request leaves the interface.`,
  );
  step(
    steps,
    'allow',
    'Response path · stateful',
    `The gateway tracks the connection, so the reply returns to ${origin.privateIp} and the security group admits it without an inbound rule — this is the return half of a connection the instance opened.`,
  );

  return {
    outcome: 'allow',
    summary: `${origin.name} reaches the internet from ${subnet.name} and ${formatRule(packet, 'to', INTERNET_TEST_PEER)} is permitted.`,
    steps,
  };
}

function instanceToInstance(
  state: VpcState,
  steps: TraceStep[],
  origin: Instance,
  subnet: Subnet,
  destination: Instance,
  packet: PacketDescriptor,
): TraceResult {
  const decision = egressDecision(subnet, state);
  associationStep(steps, subnet, decision.table, subnet.routeTableId !== null);

  const route = decision.table ? resolveSubnetRoute(decision.table, destination.privateIp) : null;
  if (!route || route.entry === null) {
    step(
      steps,
      'deny',
      'Route lookup · none',
      `No route in ${decision.table?.name ?? 'the table'} covers ${destination.privateIp}, so the packet is dropped.`,
    );
    return deny(steps, `Denied: no route to ${destination.privateIp}.`);
  }
  step(
    steps,
    'allow',
    `Route lookup · ${route.matchType === 'local' ? 'local' : 'prefix'}`,
    `${destination.privateIp} matches ${route.entry.destination} (${route.entry.target.kind}), so the packet stays inside the VPC.`,
  );

  if (route.entry.target.kind !== 'local' && route.entry.target.kind !== 'peering') {
    step(
      steps,
      'deny',
      'Gateway hop',
      `${route.entry.destination} forwards to ${routeTargetLabel(route.entry.target)}, which does not carry traffic to another subnet in this VPC.`,
    );
    return deny(
      steps,
      `Denied: ${destination.privateIp} is reached through ${routeTargetLabel(route.entry.target)}, not the local route.`,
    );
  }
  step(
    steps,
    'skip',
    'Gateway hop',
    'Both instances are in the same VPC, so the local route forwards the packet between subnets and no gateway is involved.',
  );

  step(
    steps,
    'allow',
    `Security group outbound · ${origin.securityGroupName}`,
    `${origin.securityGroupName} uses the default egress rule that allows all outbound traffic.`,
  );

  const ingress = evaluateInstanceIngress(destination, packet, origin.privateIp);
  step(
    steps,
    ingress.allowed ? 'allow' : 'deny',
    `Security group inbound · ${destination.securityGroupName}`,
    ingress.allowed
      ? `${ingress.reason} for ${origin.privateIp}.`
      : `No inbound rule matches, and security groups deny by default: ${ingress.reason}.`,
  );
  if (!ingress.allowed) {
    return deny(
      steps,
      `Denied at the destination: ${destination.securityGroupName} has no inbound rule admitting ${origin.privateIp}.`,
    );
  }

  step(
    steps,
    'allow',
    'Response path · stateful',
    `The connection is tracked, so ${destination.name} can reply to ${origin.privateIp} without an outbound rule of its own.`,
  );

  return {
    outcome: 'allow',
    summary: `Allowed: ${origin.name} reaches ${destination.name} over the local route and ${destination.securityGroupName} admits the traffic.`,
    steps,
  };
}

/* ------------------------------------------------------------------------- *
 * Findings
 * ------------------------------------------------------------------------- */

function finding(input: Finding): Finding {
  return input;
}

const DOC_ROUTES =
  'https://docs.aws.amazon.com/vpc/latest/userguide/VPC_Route_Tables.html';
const DOC_NAT = 'https://docs.aws.amazon.com/vpc/latest/userguide/vpc-nat-gateway.html';
const DOC_SUBNETS = 'https://docs.aws.amazon.com/vpc/latest/userguide/configure-subnets.html';

export function collectFindings(state: VpcState): readonly Finding[] {
  const findings: Finding[] = [];

  for (let vpcIndex = 0; vpcIndex < state.vpcs.length; vpcIndex += 1) {
    const vpc = state.vpcs[vpcIndex];
    if (!vpc) continue;
    const subnets = subnetsInVpc(state, vpc.id);
    const gateway = internetGatewayFor(state, vpc.id);
    const nats = natGatewaysFor(state, vpc.id);

    /* --- Overlapping VPCs ------------------------------------------------ */
    // Compared as unordered pairs: two VPCs with the same block overlap each
    // other, so an alphabetical de-duplication would hide the worst case.
    for (let otherIndex = vpcIndex + 1; otherIndex < state.vpcs.length; otherIndex += 1) {
      const other = state.vpcs[otherIndex];
      if (!other) continue;
      if (!cidrOverlaps(vpc.cidr, other.cidr)) continue;
      findings.push(
        finding({
          id: `vpc:configuration:overlapping-vpcs:${vpc.id}:${other.id}`,
          area: 'configuration',
          severity: 'critical',
          title: `${vpc.name} shares address space with ${other.name}`,
          detail: `${vpc.name} uses ${vpc.cidr} and ${other.name} uses ${other.cidr}: the two blocks overlap. AWS will not route or peer between overlapping VPCs, so any peering you create stays in the pending state and never activates.`,
          fix: 'Give each VPC a disjoint block, or re-create the newer VPC with the correct CIDR.',
          resourceName: vpc.name,
          evidence: [
            { label: 'This VPC', value: `${vpc.name} ${vpc.cidr}` },
            { label: 'Other VPC', value: `${other.name} ${other.cidr}` },
          ],
          docsUrl:
            'https://docs.aws.amazon.com/vpc/latest/peering/invalid-peering-configurations.html',
        }),
      );
    }

    /* --- Subnets beyond the VPC block ------------------------------------ */
    for (const subnet of subnets) {
      if (!cidrCoveredBy(subnet.cidr, vpc.cidr)) {
        findings.push(
          finding({
            id: `vpc:configuration:subnet-outside-vpc:${subnet.id}`,
            area: 'configuration',
            severity: 'critical',
            title: `${subnet.name} sits outside ${vpc.cidr}`,
            detail: `The subnet is ${subnet.cidr}, which is not contained in the VPC block. AWS rejects a subnet that is not wholly inside its VPC, and no instance launched there could route.`,
            fix: `Move the subnet to a free range inside ${vpc.cidr}.`,
            resourceName: subnet.name,
            evidence: [
              { label: 'Subnet', value: subnet.cidr },
              { label: 'VPC', value: vpc.cidr },
            ],
            docsUrl: DOC_SUBNETS,
          }),
        );
      }
    }

    /* --- Overlapping subnets --------------------------------------------- */
    for (let i = 0; i < subnets.length; i += 1) {
      for (let j = i + 1; j < subnets.length; j += 1) {
        const first = subnets[i];
        const second = subnets[j];
        if (!first || !second) continue;
        if (!cidrOverlaps(first.cidr, second.cidr)) continue;
        findings.push(
          finding({
            id: `vpc:configuration:overlapping-subnets:${first.id}:${second.id}`,
            area: 'configuration',
            severity: 'critical',
            title: `${first.name} and ${second.name} overlap`,
            detail: `${first.name} (${first.cidr}) and ${second.name} (${second.cidr}) share addresses. AWS refuses to create a subnet that overlaps an existing one, and an overlap silently breaks routing between the two.`,
            fix: 'Re-create one of the subnets with a non-overlapping block.',
            resourceName: first.name,
            evidence: [
              { label: 'Subnet A', value: `${first.name} ${first.cidr}` },
              { label: 'Subnet B', value: `${second.name} ${second.cidr}` },
            ],
            docsUrl: DOC_SUBNETS,
          }),
        );
      }
    }

    /* --- Address exhaustion ---------------------------------------------- */
    const report = subnets.length
      ? (() => {
          const total = parseCidr(vpc.cidr)?.totalAddresses ?? 0;
          const used = subnets.reduce(
            (sum, entry) => sum + (parseCidr(entry.cidr)?.totalAddresses ?? 0),
            0,
          );
          return { total, free: Math.max(0, total - used) };
        })()
      : { total: parseCidr(vpc.cidr)?.totalAddresses ?? 0, free: parseCidr(vpc.cidr)?.totalAddresses ?? 0 };
    if (report.total >= 65_536 && report.free < 4096) {
      findings.push(
        finding({
          id: `vpc:configuration:vpc-address-exhausted:${vpc.id}`,
          area: 'configuration',
          severity: 'high',
          title: `${vpc.name} has almost no address space left`,
          detail: `The /16 block holds ${formatCount(report.total)} addresses and the subnets already claim all but ${formatCount(report.free)}. A /16 cannot be resized, so the next growth step is a second VPC and peering.`,
          fix: 'Reclaim unused subnets, or plan a second non-overlapping VPC for growth.',
          resourceName: vpc.name,
          evidence: [
            { label: 'Block', value: vpc.cidr },
            { label: 'Free', value: `${formatCount(report.free)} addresses` },
          ],
          docsUrl: 'https://docs.aws.amazon.com/vpc/latest/userguide/vpc-cidr-blocks.html',
        }),
      );
    }

    /* --- Oversized subnets ----------------------------------------------- */
    for (const subnet of subnets) {
      const block = parseCidr(subnet.cidr);
      if (!block) continue;
      // A subnet that claims a quarter or more of the VPC block leaves no room
      // for the same shape of subnet in the remaining Availability Zones.
      if (block.totalAddresses * 4 < report.total) continue;
      findings.push(
        finding({
          id: `vpc:configuration:oversized-subnet:${subnet.id}`,
          area: 'configuration',
          severity: 'low',
          title: `${subnet.name} takes a quarter or more of ${vpc.name}`,
          detail: `${subnet.cidr} is ${formatCount(block.totalAddresses)} addresses, at least a quarter of the ${formatCount(report.total)}-address VPC. Provisioning the same block in a second Availability Zone leaves the VPC with no space for anything else.`,
          fix: 'Size each subnet to what it will host — /24 for most workloads — and keep the rest of the block free.',
          resourceName: subnet.name,
          evidence: [
            { label: 'Subnet size', value: `${formatCount(block.totalAddresses)} addresses` },
            { label: 'VPC size', value: `${formatCount(report.total)} addresses` },
          ],
          docsUrl: DOC_SUBNETS,
        }),
      );
    }

    /* --- Subnets left on the main route table ---------------------------- */
    for (const subnet of subnets) {
      if (subnet.routeTableId !== null) continue;
      findings.push(
        finding({
          id: `vpc:configuration:subnet-uses-main-route-table:${subnet.id}`,
          area: 'configuration',
          severity: 'high',
          title: `${subnet.name} has no route table of its own`,
          detail: `The subnet falls back to the VPC's main table. That works until someone adds a route to the main table for one subnet and silently changes the path for every other unassociated subnet.`,
          fix: 'Associate the subnet with an explicit route table.',
          resourceName: subnet.name,
          evidence: [{ label: 'Association', value: 'none — using the main table' }],
          docsUrl: DOC_ROUTES,
        }),
      );
    }

    /* --- NAT placement --------------------------------------------------- */
    for (const nat of nats) {
      const host = state.subnets.find((entry) => entry.id === nat.subnetId);
      if (!host) continue;
      const access = subnetAccess(host, state);
      if (access === 'public') continue;
      findings.push(
        finding({
          id: `vpc:connectivity:nat-gateway-in-private-subnet:${nat.id}`,
          area: 'connectivity',
          severity: 'critical',
          title: `${nat.name} cannot work from ${host.name}`,
          detail: `AWS places the NAT gateway in the subnet you choose and gives it an Elastic IP. Its own traffic follows that subnet's route table, and ${host.name} is ${access}, so the NAT gateway has no route to the internet and every connection through it times out.`,
          fix: 'Create the NAT gateway in a public subnet — one whose route table sends 0.0.0.0/0 to an internet gateway.',
          resourceName: nat.name,
          evidence: [
            { label: 'NAT subnet', value: `${host.name} ${host.cidr}` },
            { label: 'Derived access', value: access },
          ],
          docsUrl: DOC_NAT,
        }),
      );
    }

    /* --- Single-AZ NAT --------------------------------------------------- */
    const privateSubnets = subnets.filter((entry) => subnetAccess(entry, state) === 'private');
    const crossAz = privateSubnets.filter((subnet) => {
      const decision = egressDecision(subnet, state);
      if (decision.targetKind !== 'nat') return false;
      const natId = decision.defaultEntry?.target.id;
      const nat = state.natGateways.find((entry) => entry.id === natId);
      if (!nat) return false;
      const host = state.subnets.find((entry) => entry.id === nat.subnetId);
      return host !== undefined && host.availabilityZone !== subnet.availabilityZone;
    });
    if (natGatewaysFor(state, vpc.id).length > 0 && crossAz.length > 0) {
      findings.push(
        finding({
          id: `vpc:availability:single-az-nat:${vpc.id}`,
          area: 'availability',
          severity: 'medium',
          title: `Egress depends on one Availability Zone`,
          detail: `${crossAz.map((entry) => entry.name).join(', ')} route through a NAT gateway in a different Availability Zone. If that zone fails, those subnets lose all egress even though their own zone is healthy. Each NAT gateway also costs $0.045 per hour.`,
          fix: 'Create one NAT gateway per Availability Zone and point each private route table at the gateway in its own zone.',
          resourceName: vpc.name,
          evidence: crossAz.map((entry) => ({
            label: entry.name,
            value: `${entry.availabilityZone} → NAT in another zone`,
          })),
          docsUrl: DOC_NAT,
        }),
      );
    }

    /* --- No egress ------------------------------------------------------- */
    for (const subnet of subnets) {
      const decision = egressDecision(subnet, state);
      // A subnet whose default route names an internet gateway is covered by the
      // "internet gateway the VPC does not have" finding instead of this one.
      if (decision.targetKind === 'igw' || decision.targetKind === 'egress-only-igw') continue;
      if (decision.access !== 'isolated') continue;
      const hosts = state.instances.filter((entry) => entry.subnetId === subnet.id);
      if (hosts.length === 0) continue;
      findings.push(
        finding({
          id: `vpc:connectivity:private-subnet-without-nat:${subnet.id}`,
          area: 'connectivity',
          severity: 'high',
          title: `${subnet.name} has no path to the internet`,
          detail: `The route table governing ${subnet.name} has no 0.0.0.0/0 route, so ${hosts
            .map((entry) => entry.name)
            .join(', ')} cannot reach the internet: package installs, AWS APIs and time sync all fail. This is correct for a fully isolated subnet, and a problem for anything that needs updates.`,
          fix: 'Add a 0.0.0.0/0 route to a NAT gateway in a public subnet, or a VPC endpoint for the specific AWS services you need.',
          resourceName: subnet.name,
          evidence: [
            { label: 'Subnet', value: subnet.cidr },
            { label: 'Instances', value: hosts.map((entry) => entry.name).join(', ') },
          ],
          docsUrl: DOC_ROUTES,
        }),
      );
    }

    /* --- Routes to a target that is gone --------------------------------- */
    for (const table of state.routeTables.filter((entry) => entry.vpcId === vpc.id)) {
      for (const route of table.routes) {
        if (route.target.kind === 'local') continue;
        if (resolveTarget(route, state) !== null) continue;
        findings.push(
          finding({
            id: `vpc:connectivity:route-to-missing-target:${route.id}`,
            area: 'connectivity',
            severity: 'high',
            title: `${table.name} routes ${route.destination} to a target that is gone`,
            detail: `The route names ${routeTargetLabel(route.target)}, which no longer exists in this design. AWS reports this as a blackhole route: the match still wins, and the packet is dropped.`,
            fix: 'Re-point the route at an existing gateway, or delete it.',
            resourceName: table.name,
            evidence: [
              { label: 'Destination', value: route.destination },
              { label: 'Target', value: routeTargetLabel(route.target) },
            ],
            docsUrl: DOC_ROUTES,
          }),
        );
      }
    }

    /* --- Public subnet with no gateway ----------------------------------- */
    if (gateway === null) {
      const looksPublic = subnets.filter(
        (subnet) => egressDecision(subnet, state).targetKind === 'igw',
      );
      for (const subnet of looksPublic) {
        findings.push(
          finding({
            id: `vpc:connectivity:public-subnet-without-igw:${subnet.id}`,
            area: 'connectivity',
            severity: 'critical',
            title: `${subnet.name} routes to an internet gateway the VPC does not have`,
            detail: `The subnet's route table sends 0.0.0.0/0 to an internet gateway, but no gateway is attached to ${vpc.name}. Instances there will time out on everything, and the subnet is not actually public.`,
            fix: 'Attach an internet gateway to the VPC, or remove the 0.0.0.0/0 route and add a NAT gateway instead.',
            resourceName: subnet.name,
            evidence: [
              { label: 'Subnet', value: subnet.cidr },
              { label: 'Internet gateway', value: 'none attached' },
            ],
            docsUrl: DOC_ROUTES,
          }),
        );
      }
    }

    /* --- Instances with no public address in a public subnet ------------- */
    for (const instance of state.instances) {
      const subnet = state.subnets.find((entry) => entry.id === instance.subnetId);
      if (!subnet) continue;
      if (subnetAccess(subnet, state) !== 'public') continue;
      if (instance.publicIp !== null) continue;
      findings.push(
        finding({
          id: `vpc:connectivity:instance-without-public-ip:${instance.id}`,
          area: 'connectivity',
          severity: 'medium',
          title: `${instance.name} is in a public subnet with no public IPv4 address`,
          detail: `${subnet.name} can reach the internet, but ${instance.name} has only ${instance.privateIp}. An internet gateway cannot translate a private address, so the instance cannot send or receive internet traffic until it gets a public address.`,
          fix: 'Assign a public IPv4 address, or turn on auto-assign public IPv4 for the subnet before launch.',
          resourceName: instance.name,
          evidence: [
            { label: 'Private IP', value: instance.privateIp },
            { label: 'Public IPv4', value: 'none' },
          ],
          docsUrl: 'https://docs.aws.amazon.com/vpc/latest/userguide/vpc-ip-addressing.html',
        }),
      );
    }

    /* --- Administration ports exposed to the internet -------------------- */
    for (const instance of state.instances) {
      for (const rule of instance.inbound) {
        const world = rule.cidr === '0.0.0.0/0';
        if (!world) continue;
        for (const port of [22, 3389]) {
          if (!protocolMatches(rule, { protocol: 'tcp', port })) continue;
          findings.push(
            finding({
              id: `vpc:security:admin-port-open:${instance.id}:${port}`,
              area: 'security',
              severity: 'critical',
              title: `${instance.name} accepts ${port === 22 ? 'SSH' : 'RDP'} from anywhere`,
              detail: `${instance.securityGroupName} lets 0.0.0.0/0 reach port ${port}. That is the most scanned port on the internet, so the instance will be under brute-force attempts within minutes of launch.`,
              fix: `Restrict port ${port} to a bastion subnet CIDR, or replace it with AWS Systems Manager Session Manager and close the port.`,
              resourceName: instance.name,
              evidence: [
                { label: 'Rule', value: formatRule(rule, 'from', rule.cidr) },
                { label: 'Instance', value: `${instance.name} ${instance.privateIp}` },
              ],
              docsUrl: 'https://docs.aws.amazon.com/vpc/latest/userguide/security-group-rules.html',
            }),
          );
        }
      }
    }

    /* --- Unused route tables --------------------------------------------- */
    for (const table of state.routeTables.filter((entry) => entry.vpcId === vpc.id)) {
      if (table.isMain) continue;
      const used = subnets.some((subnet) => subnet.routeTableId === table.id);
      if (used) continue;
      findings.push(
        finding({
          id: `vpc:configuration:unused-route-table:${table.id}`,
          area: 'configuration',
          severity: 'info',
          title: `${table.name} is not associated with a subnet`,
          detail: `No subnet uses this table, so none of its ${pluralise(table.routes.length, 'route')} apply to anything. An unassociated table is either left over from a migration or a route that was never wired up.`,
          fix: 'Associate it with the subnet it was created for, or delete it.',
          resourceName: table.name,
          evidence: [
            { label: 'Routes', value: String(table.routes.length) },
            { label: 'Associated subnets', value: '0' },
          ],
          docsUrl: DOC_ROUTES,
        }),
      );
    }

    /* --- Verified-correct states ----------------------------------------- */
    const publicSubnets = subnets.filter((entry) => subnetAccess(entry, state) === 'public');
    if (gateway !== null && publicSubnets.length > 0) {
      const addresses = publicSubnets.map((entry) => awsUsableAddressCount(
        parseCidr(entry.cidr)?.prefix ?? 32,
      ));
      findings.push(
        finding({
          id: `vpc:connectivity:public-subnet-routed-via-igw:${vpc.id}`,
          area: 'connectivity',
          severity: 'good',
          title: `Public subnets route 0.0.0.0/0 to ${gateway.name}`,
          detail: `${publicSubnets.map((entry) => entry.name).join(', ')} send internet-bound traffic to the attached internet gateway, which is exactly what makes a subnet public. Instances there can hold a public IPv4 address and be reached from outside.`,
          resourceName: vpc.name,
          evidence: publicSubnets.map((entry, index) => ({
            label: entry.name,
            value: `${entry.cidr} · ${formatCount(addresses[index] ?? 0)} usable`,
          })),
          docsUrl: DOC_ROUTES,
        }),
      );
    }
    const natBacked = privateSubnets.filter((entry) => {
      const decision = egressDecision(entry, state);
      if (decision.targetKind !== 'nat') return false;
      const nat = state.natGateways.find((item) => item.id === decision.defaultEntry?.target.id);
      const host = nat ? state.subnets.find((item) => item.id === nat.subnetId) : null;
      return host !== null && host !== undefined && subnetAccess(host, state) === 'public';
    });
    if (natBacked.length > 0) {
      findings.push(
        finding({
          id: `vpc:connectivity:private-egress-via-nat:${vpc.id}`,
          area: 'connectivity',
          severity: 'good',
          title: `Private subnets reach the internet through a NAT gateway`,
          detail: `${natBacked.map((entry) => entry.name).join(', ')} keep their instances private while still allowing outbound traffic. The NAT gateway translates the source address, so nothing on the internet can initiate a connection back in.`,
          resourceName: vpc.name,
          evidence: natBacked.map((entry) => ({ label: entry.name, value: entry.cidr })),
          docsUrl: DOC_NAT,
        }),
      );
    }
  }

  return findings;
}

/* ------------------------------------------------------------------------- *
 * Metrics
 * ------------------------------------------------------------------------- */

export function collectMetrics(state: VpcState): readonly Metric[] {
  const cost = estimateMonthlyCost(state);
  const subnets = state.subnets;
  const freeIps = subnets.reduce((sum, subnet) => {
    const usable = awsUsableAddressCount(parseCidr(subnet.cidr)?.prefix ?? 32);
    const claimed = state.instances.filter((entry) => entry.subnetId === subnet.id).length;
    return sum + Math.max(0, usable - claimed);
  }, 0);
  const accesses = subnets.map((subnet) => subnetAccess(subnet, state));
  const publicCount = accesses.filter((entry) => entry === 'public').length;
  const privateCount = accesses.filter((entry) => entry === 'private').length;
  const isolatedCount = accesses.filter((entry) => entry === 'isolated').length;

  return [
    {
      id: 'vpc:metric:subnets',
      label: 'Subnets',
      value: formatCount(subnets.length),
      hint: `${pluralise(state.vpcs.length, 'VPC')} · ${pluralise(state.routeTables.length, 'route table')}`,
    },
    {
      id: 'vpc:metric:free-ips',
      label: 'Free IPs',
      value: formatCount(freeIps),
      hint: 'Usable addresses not yet taken by an instance',
    },
    {
      id: 'vpc:metric:split',
      label: 'Public / private',
      value: `${publicCount} / ${privateCount}`,
      hint:
        isolatedCount > 0
          ? `${pluralise(isolatedCount, 'isolated subnet')} with no default route`
          : 'Derived from each subnet route table',
    },
    {
      id: 'vpc:metric:nat-cost',
      label: 'NAT gateway cost',
      value: formatUsd(cost.natCostUsd),
      hint: `${pluralise(cost.natGatewayCount, 'NAT gateway')} at $0.045/hour`,
    },
    {
      id: 'vpc:metric:ipv4-cost',
      label: 'Public IPv4 cost',
      value: formatUsd(cost.publicIpv4CostUsd),
      hint: `${pluralise(cost.publicIpv4Count, 'address', 'addresses')} at $0.005/hour`,
    },
    {
      id: 'vpc:metric:monthly-cost',
      label: 'Monthly total',
      value: formatUsd(cost.totalUsd),
      hint: 'Address and NAT charges only; data processing is extra',
    },
  ];
}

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

function headlineFor(state: VpcState, findings: readonly Finding[]): string {
  if (state.vpcs.length === 0) {
    return 'No VPC yet — create one with a /16 block and the canvas will fill in.';
  }
  const critical = findings.filter((entry) => entry.severity === 'critical').length;
  const problems = findings.filter((entry) => entry.severity !== 'good').length;
  if (critical > 0) {
    return `${pluralise(critical, 'critical problem')} ${critical === 1 ? 'blocks' : 'block'} this VPC from behaving as designed.`;
  }
  if (problems > 0) {
    return `${pluralise(problems, 'finding')} to review; the network forwards traffic as configured.`;
  }
  return 'Every subnet routes as designed and no exposure was found.';
}

export function evaluate(state: VpcState): SimulationResult {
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

/** Every finding id the evaluation can emit, for tests and documentation. */
export const VPC_FINDING_IDS = [
  'vpc:configuration:overlapping-vpcs',
  'vpc:configuration:subnet-outside-vpc',
  'vpc:configuration:overlapping-subnets',
  'vpc:configuration:vpc-address-exhausted',
  'vpc:configuration:oversized-subnet',
  'vpc:configuration:subnet-uses-main-route-table',
  'vpc:configuration:unused-route-table',
  'vpc:connectivity:nat-gateway-in-private-subnet',
  'vpc:connectivity:private-subnet-without-nat',
  'vpc:connectivity:route-to-missing-target',
  'vpc:connectivity:public-subnet-without-igw',
  'vpc:connectivity:instance-without-public-ip',
  'vpc:security:admin-port-open',
  'vpc:availability:single-az-nat',
  'vpc:connectivity:public-subnet-routed-via-igw',
  'vpc:connectivity:private-egress-via-nat',
] as const;
