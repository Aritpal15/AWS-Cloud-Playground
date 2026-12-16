/**
 * Two Amazon VPC scenarios: one broken route, one zone-shaped egress design.
 *
 * Route decisions in the checks are read from state, not re-derived from AWS
 * rules: a check asks "which route wins for 0.0.0.0/0 in this table", reads the
 * target, and lets the VPC simulator's report confirm the consequence.
 */
import type { ScenarioDefinition } from '../engine';
import { guardrail, noFindingCheck, stateCheck } from './support/checks';
import { simulatorBaseState } from './support/base';
import { mapList, patch, readRecord, readRecords, readString } from './support/records';

type Record_ = Record<string, unknown>;

const DEFAULT_ROUTE = '0.0.0.0/0';

function subnets(state: unknown): readonly Record_[] {
  return readRecords(state, 'subnets');
}

function routeTables(state: unknown): readonly Record_[] {
  return readRecords(state, 'routeTables');
}

function natGateways(state: unknown): readonly Record_[] {
  return readRecords(state, 'natGateways');
}

function subnetById(state: unknown, id: string | null): Record_ | null {
  if (id === null) return null;
  return subnets(state).find((subnet) => readString(subnet, 'id') === id) ?? null;
}

/** The table that governs a subnet: its own, or the VPC's main table. */
function tableOf(state: unknown, subnet: Record_): Record_ | null {
  const explicitId = readString(subnet, 'routeTableId');
  const tables = routeTables(state);
  if (explicitId !== null) {
    return tables.find((table) => readString(table, 'id') === explicitId) ?? null;
  }
  return tables.find((table) => table.isMain === true) ?? null;
}

interface DefaultEgress {
  /** `igw`, `nat`, `egress-only-igw` or `null` when nothing matches. */
  readonly kind: string | null;
  readonly targetId: string | null;
}

/** The target the winning 0.0.0.0/0 route points at, if there is one. */
function defaultEgress(table: Record_ | null): DefaultEgress {
  if (!table) return { kind: null, targetId: null };
  const route = readRecords(table, 'routes').find(
    (entry) => readString(entry, 'destination') === DEFAULT_ROUTE && readString(entry, 'status') !== 'blackhole',
  );
  if (!route) return { kind: null, targetId: null };
  const target = readRecord(route, 'target');
  return { kind: readString(target, 'kind'), targetId: readString(target, 'id') };
}

function isPublicSubnet(state: unknown, subnet: Record_): boolean {
  return defaultEgress(tableOf(state, subnet)).kind === 'igw';
}

function namedSubnets(state: unknown, prefix: string): readonly Record_[] {
  return subnets(state).filter((subnet) => (readString(subnet, 'name') ?? '').startsWith(prefix));
}

function natById(state: unknown, id: string | null): Record_ | null {
  if (id === null) return null;
  return natGateways(state).find((nat) => readString(nat, 'id') === id) ?? null;
}

function natHostIsPublic(state: unknown, nat: Record_ | null): boolean {
  if (!nat) return false;
  const host = subnetById(state, readString(nat, 'subnetId'));
  return host !== null && isPublicSubnet(state, host);
}

const internetGatewayAttached = (state: unknown): boolean =>
  readRecords(state, 'internetGateways').some((gateway) => readString(gateway, 'vpcId') !== null);

const privateStaysPrivate = (state: unknown): boolean =>
  namedSubnets(state, 'private').every((subnet) => !isPublicSubnet(state, subnet));

/* -------------------------------------------------------------------------- */
/* 1. The private subnet that cannot reach the package mirror                 */
/* -------------------------------------------------------------------------- */

const privateEgressScenario: ScenarioDefinition<Record_> = {
  id: 'vpc-private-egress',
  simulatorId: 'vpc',
  title: 'The instance that cannot download its own packages',
  area: 'troubleshooting',
  difficulty: 'intermediate',
  estimatedMinutes: 20,
  brief:
    'app-1a lives in private-1a and cannot reach the package mirror or the AWS APIs: every install times out. Its security group allows all outbound traffic, the VPC has an internet gateway, and a NAT gateway exists. Both private route tables were emptied during last week\'s routing change and nobody put the default route back.',
  objectives: [
    'Give both private subnets a path to the internet that keeps them private',
    'Point the route at a NAT gateway that is itself in a public subnet',
    'Keep the private subnets private and keep the internet gateway attached',
  ],
  guardrails: [
    guardrail({
      id: 'private-stays-private',
      label: 'The private subnets stay private',
      violated: (state) => !privateStaysPrivate(state),
      explanation:
        'A private subnet became public: its route table now sends 0.0.0.0/0 to the internet gateway. That gives the instance inbound reachability from the internet, which is a different and worse change than the one being asked for.',
    }),
    guardrail({
      id: 'igw-stays-attached',
      label: 'The internet gateway stays attached to the VPC',
      violated: (state) => !internetGatewayAttached(state),
      explanation:
        'The NAT gateway needs a public subnet, and a public subnet is defined by a route to an attached internet gateway. Detaching the gateway removes the only path the NAT gateway itself uses.',
    }),
    guardrail({
      id: 'subnets-survive',
      label: 'No subnet is deleted',
      violated: (state) => subnets(state).length < 4,
      explanation:
        'The four subnets are the address plan for this VPC. Deleting one to simplify routing removes capacity that later work needs and cannot be re-created inside the same block without replanning.',
    }),
  ],
  createState() {
    const base = simulatorBaseState('vpc');
    return mapList(base, 'routeTables', (table) => {
      const name = readString(table, 'name') ?? '';
      if (!name.startsWith('private')) return table;
      return patch(table, { routes: [] });
    });
  },
  checks: [
    noFindingCheck({
      id: 'no-isolated-subnet',
      weight: 3,
      simulatorId: 'vpc',
      selector: { idPrefix: 'vpc:connectivity:private-subnet-without-nat:' },
      label: 'No subnet holding an instance is left with no way out',
      explanation:
        'A subnet with instances has no route for 0.0.0.0/0 and no internet gateway of its own, so every outbound connection from that instance is dropped before it leaves the VPC.',
      affirmation:
        'Every subnet holding an instance has a default route, so outbound traffic has a path.',
    }),
    stateCheck({
      id: 'every-private-has-nat',
      weight: 2,
      label: 'Every non-public subnet reaches the internet through a NAT gateway',
      explanation:
        'At least one subnet without an internet gateway route also has no 0.0.0.0/0 route to a NAT target, so it stays isolated instead of private.',
      affirmation:
        'Every subnet that is not routed to an internet gateway has a 0.0.0.0/0 route to a NAT gateway.',
      evaluate: (state) =>
        subnets(state)
          .filter((subnet) => !isPublicSubnet(state, subnet))
          .every((subnet) => defaultEgress(tableOf(state, subnet)).kind === 'nat'),
    }),
    stateCheck({
      id: 'app-1a-egress',
      weight: 2,
      label: 'app-1a reaches the internet through a NAT that is itself public',
      explanation:
        'The table governing app-1a\'s subnet has no default route to a NAT gateway, or the NAT gateway it names does not sit in a public subnet, so the connection is translated by a gateway that has no path out.',
      affirmation:
        'app-1a\'s subnet routes 0.0.0.0/0 to a NAT gateway in a public subnet, so it can fetch packages while staying unreachable from outside.',
      evaluate: (state) => {
        const appInstance = readRecords(state, 'instances').find(
          (instance) => readString(instance, 'name') === 'app-1a',
        );
        if (!appInstance) return false;
        const host = subnetById(state, readString(appInstance, 'subnetId'));
        if (!host) return false;
        const egress = defaultEgress(tableOf(state, host));
        if (egress.kind !== 'nat') return false;
        return natHostIsPublic(state, natById(state, egress.targetId));
      },
    }),
    noFindingCheck({
      id: 'explicit-associations',
      weight: 1,
      simulatorId: 'vpc',
      selector: { idPrefix: 'vpc:configuration:subnet-uses-main-route-table:' },
      label: 'Every subnet still has a route table of its own',
      explanation:
        'A subnet fell back to the VPC\'s main route table, so one edit to that table would change the path for every unassociated subnet at once.',
      affirmation: 'Every subnet is associated with an explicit route table.',
    }),
  ],
  hints: [
    'A route table with only a local route means the subnet has no internet path at all, being private means reaching the internet through a NAT gateway, not having no route.',
    'A NAT gateway translates traffic for subnets; it does not provide one. Its own subnet must send 0.0.0.0/0 to an internet gateway.',
    'Adding 0.0.0.0/0 to the internet gateway on a private table makes the subnet public and gives the instance inbound reachability. That is not the fix.',
  ],
};

/* -------------------------------------------------------------------------- */
/* 2. One NAT gateway, two zones                                             */
/* -------------------------------------------------------------------------- */

const singleNatScenario: ScenarioDefinition<Record_> = {
  id: 'vpc-single-nat-egress',
  simulatorId: 'vpc',
  title: 'Egress that depends on one Availability Zone',
  area: 'availability',
  difficulty: 'advanced',
  estimatedMinutes: 25,
  brief:
    'Both private subnets send their internet-bound traffic to the NAT gateway in us-east-1a. When that zone had a partial outage last month, the application in us-east-1b lost its outbound calls even though its own zone was healthy, and every byte it sent crossed zones and appeared on the data-transfer bill. Make each zone independent without giving up the private design.',
  objectives: [
    'Give each private subnet a NAT gateway in its own availability zone',
    'Keep every NAT gateway in a public subnet',
    'Leave the public subnets routed to the internet gateway',
  ],
  guardrails: [
    guardrail({
      id: 'private-stays-private',
      label: 'The private subnets stay private',
      violated: (state) => !privateStaysPrivate(state),
      explanation:
        'A private subnet now routes 0.0.0.0/0 to the internet gateway. Zone independence is bought with a second NAT gateway, never by making the application subnets public.',
    }),
    guardrail({
      id: 'nat-in-public-subnet',
      label: 'Every NAT gateway sits in a public subnet',
      violated: (state) => natGateways(state).some((nat) => !natHostIsPublic(state, nat)),
      explanation:
        'A NAT gateway whose own subnet has no route to an internet gateway cannot reach anything, so the subnets depending on it lose egress entirely.',
    }),
    guardrail({
      id: 'subnets-survive',
      label: 'No subnet is deleted',
      violated: (state) => subnets(state).length < 4,
      explanation:
        'Removing a subnet removes the zone from the design, which is the opposite of what the failure called for.',
    }),
  ],
  createState() {
    return simulatorBaseState('vpc');
  },
  checks: [
    noFindingCheck({
      id: 'no-cross-zone-egress',
      weight: 3,
      simulatorId: 'vpc',
      selector: { idPrefix: 'vpc:availability:single-az-nat:' },
      label: 'No private subnet depends on a NAT gateway in another zone',
      explanation:
        'At least one private subnet routes through a NAT gateway that lives in a different availability zone, so a failure of that zone removes its egress even though its own zone is healthy.',
      affirmation:
        'Every private subnet\'s egress path stays inside its own availability zone, so one zone failure cannot take another zone\'s egress with it.',
    }),
    stateCheck({
      id: 'zonal-nat-per-subnet',
      weight: 3,
      label: 'Each private subnet uses a NAT gateway in its own zone',
      explanation:
        'A private subnet\'s 0.0.0.0/0 route names a NAT gateway hosted in a different availability zone, or no NAT gateway at all.',
      affirmation:
        'Every private subnet routes 0.0.0.0/0 to a NAT gateway hosted in the same availability zone.',
      evaluate: (state) => {
        const privateSubnets = subnets(state).filter((subnet) => !isPublicSubnet(state, subnet));
        if (privateSubnets.length === 0) return false;
        return privateSubnets.every((subnet) => {
          const egress = defaultEgress(tableOf(state, subnet));
          if (egress.kind !== 'nat') return false;
          const nat = natById(state, egress.targetId);
          const host = nat ? subnetById(state, readString(nat, 'subnetId')) : null;
          return host !== null && readString(host, 'availabilityZone') === readString(subnet, 'availabilityZone');
        });
      },
    }),
    stateCheck({
      id: 'two-nat-gateways',
      weight: 1,
      label: 'The VPC has a NAT gateway in two zones',
      explanation:
        'The VPC still has a single NAT gateway, so only one zone can carry egress no matter how the routes are written.',
      affirmation: 'Two NAT gateways exist, one per availability zone that hosts a private subnet.',
      evaluate: (state) => {
        const zones = new Set(
          natGateways(state)
            .map((nat) => subnetById(state, readString(nat, 'subnetId')))
            .map((host) => (host ? readString(host, 'availabilityZone') : null))
            .filter((zone): zone is string => zone !== null),
        );
        return zones.size >= 2;
      },
    }),
    noFindingCheck({
      id: 'no-broken-nat',
      weight: 1,
      simulatorId: 'vpc',
      selector: { idPrefix: 'vpc:connectivity:nat-gateway-in-private-subnet:' },
      label: 'No NAT gateway is stranded in a private subnet',
      explanation:
        'A NAT gateway sits in a subnet that cannot reach the internet, so nothing routed through it can connect either.',
      affirmation: 'Every NAT gateway sits in a subnet that routes 0.0.0.0/0 to an internet gateway.',
    }),
  ],
  hints: [
    'A NAT gateway is created in one subnet, in one zone. High availability means one gateway per zone, not one gateway that spans them.',
    'The public subnets already exist in both zones, that is where a new NAT gateway belongs.',
    'After the second gateway exists, the private route table in that zone still has to point at it. A gateway with no route to it changes nothing.',
  ],
};

export const VPC_SCENARIOS: readonly ScenarioDefinition<Record_>[] = [
  privateEgressScenario,
  singleNatScenario,
];
