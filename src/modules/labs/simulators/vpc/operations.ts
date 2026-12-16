/**
 * Amazon VPC simulator — state transitions.
 *
 * Every operation is a pure `(state, input) → OperationOutcome`. A rejected
 * operation returns the unchanged state's *reason* only, so the caller can log
 * a `rejected` record with the exact AWS constraint that was violated, and the
 * workspace never has to guess why nothing happened.
 */
import { parseCidr } from '@simulation/net/ipv4';
import { checkRouteDestination } from '@simulation/net/routes';
import { clampNumber } from '@lib/validation';
import { createId } from '@lib/ids';
import {
  validateSubnetCidr,
  validateVpcCidr,
  subnetsInVpc,
  internetGatewayFor,
} from './state';
import { subnetAccess } from './evaluate';
import type { RouteTargetKind } from '@simulation/net/routes';
import type {
  InternetGateway,
  NatGateway,
  OperationOutcome,
  Subnet,
  Vpc,
  VpcConnectivityTest,
  VpcRoute,
  VpcRouteTable,
  VpcState,
} from './types';

/**
 * Deterministic Elastic IP for a new NAT gateway. AWS allocates from a pool;
 * the simulator shows a stable documentation address so screenshots and tests
 * do not shuffle.
 */
function nextPublicIp(state: VpcState): string {
  return `203.0.113.${20 + state.natGateways.length}`;
}

/** Route target kinds a user may add by hand. `local` is implicit and read-only. */
const ADDABLE_TARGETS: readonly RouteTargetKind[] = [
  'igw',
  'nat',
  'peering',
  'vpc-endpoint',
  'transit-gateway',
  'egress-only-igw',
];

export interface CreateVpcInput {
  readonly name: string;
  readonly cidr: string;
  readonly region?: string;
}

export function createVpc(state: VpcState, input: CreateVpcInput): OperationOutcome {
  const name = input.name.trim();
  if (name.length === 0) return { ok: false, reason: 'A VPC name is required.' };
  if (state.vpcs.some((entry) => entry.name === name)) {
    return { ok: false, reason: `A VPC named ${name} already exists in this design.` };
  }
  const validated = validateVpcCidr(input.cidr, state.vpcs);
  if (!validated.ok) return { ok: false, reason: validated.issue.message };

  const id = createId('vpc');
  const vpc: Vpc = {
    id,
    name,
    cidr: validated.value,
    region: input.region ?? state.vpcs[0]?.region ?? 'us-east-1',
    enableDnsHostnames: true,
    enableDnsSupport: true,
  };
  const mainTable: VpcRouteTable = {
    id: createId('rtb'),
    name: 'main',
    vpcId: id,
    isMain: true,
    routes: [],
  };
  return {
    ok: true,
    state: {
      ...state,
      vpcs: [...state.vpcs, vpc],
      routeTables: [...state.routeTables, mainTable],
      selectedResourceId: id,
    },
    message: `Created ${name} (${vpc.cidr}) with a main route table.`,
  };
}

export interface CreateSubnetInput {
  readonly name: string;
  readonly vpcId: string;
  readonly cidr: string;
  readonly availabilityZone: string;
  readonly routeTableId?: string | null;
  readonly mapPublicIpOnLaunch?: boolean;
}

export function createSubnet(state: VpcState, input: CreateSubnetInput): OperationOutcome {
  const name = input.name.trim();
  if (name.length === 0) return { ok: false, reason: 'A subnet name is required.' };
  const vpc = state.vpcs.find((entry) => entry.id === input.vpcId);
  if (!vpc) return { ok: false, reason: `No VPC with id ${input.vpcId}.` };
  if (input.availabilityZone.trim().length === 0) {
    return { ok: false, reason: 'Choose an Availability Zone for the subnet.' };
  }
  const siblings = subnetsInVpc(state, vpc.id);
  if (siblings.some((entry) => entry.name === name)) {
    return { ok: false, reason: `A subnet named ${name} already exists in ${vpc.name}.` };
  }
  const validated = validateSubnetCidr(input.cidr, vpc, siblings);
  if (!validated.ok) return { ok: false, reason: validated.issue.message };

  const routeTableId = input.routeTableId ?? null;
  if (routeTableId !== null) {
    const table = state.routeTables.find((entry) => entry.id === routeTableId);
    if (!table) return { ok: false, reason: `No route table with id ${routeTableId}.` };
    if (table.vpcId !== vpc.id) {
      return {
        ok: false,
        reason: `Route table ${table.name} belongs to another VPC; a subnet can only use a route table from its own VPC.`,
      };
    }
  }

  const subnet: Subnet = {
    id: createId('subnet'),
    name,
    vpcId: vpc.id,
    cidr: validated.value.cidr,
    availabilityZone: input.availabilityZone,
    routeTableId,
    mapPublicIpOnLaunch: input.mapPublicIpOnLaunch ?? false,
  };
  return {
    ok: true,
    state: { ...state, subnets: [...state.subnets, subnet], selectedResourceId: subnet.id },
    message: `Created ${name} (${subnet.cidr}) in ${subnet.availabilityZone} with ${validated.value.awsUsableAddresses} usable addresses.`,
  };
}

export interface CreateRouteTableInput {
  readonly name: string;
  readonly vpcId: string;
}

export function createRouteTable(
  state: VpcState,
  input: CreateRouteTableInput,
): OperationOutcome {
  const name = input.name.trim();
  if (name.length === 0) return { ok: false, reason: 'A route table name is required.' };
  if (!state.vpcs.some((entry) => entry.id === input.vpcId)) {
    return { ok: false, reason: `No VPC with id ${input.vpcId}.` };
  }
  if (
    state.routeTables.some((entry) => entry.vpcId === input.vpcId && entry.name === name)
  ) {
    return { ok: false, reason: `A route table named ${name} already exists in this VPC.` };
  }
  const table: VpcRouteTable = {
    id: createId('rtb'),
    name,
    vpcId: input.vpcId,
    isMain: false,
    routes: [],
  };
  return {
    ok: true,
    state: { ...state, routeTables: [...state.routeTables, table], selectedResourceId: table.id },
    message: `Created route table ${name}; it has only the implicit local route until you add one.`,
  };
}

export interface AssociateRouteTableInput {
  readonly subnetId: string;
  /** `null` disassociates the subnet, handing it back to the main table. */
  readonly routeTableId: string | null;
}

export function associateRouteTable(
  state: VpcState,
  input: AssociateRouteTableInput,
): OperationOutcome {
  const subnet = state.subnets.find((entry) => entry.id === input.subnetId);
  if (!subnet) return { ok: false, reason: `No subnet with id ${input.subnetId}.` };
  if (input.routeTableId !== null) {
    const table = state.routeTables.find((entry) => entry.id === input.routeTableId);
    if (!table) return { ok: false, reason: `No route table with id ${input.routeTableId}.` };
    if (table.vpcId !== subnet.vpcId) {
      return { ok: false, reason: `Route table ${table.name} belongs to another VPC; a subnet can only use a route table from its own VPC.` };
    }
  }
  return {
    ok: true,
    state: {
      ...state,
      subnets: state.subnets.map((entry) =>
        entry.id === subnet.id ? { ...entry, routeTableId: input.routeTableId } : entry,
      ),
    },
    message:
      input.routeTableId === null
        ? `Disassociated ${subnet.name}; it now uses the VPC's main route table.`
        : `Associated ${subnet.name} with route table ${input.routeTableId}.`,
  };
}

export interface AddRouteInput {
  readonly routeTableId: string;
  readonly destination: string;
  readonly targetKind: RouteTargetKind;
  readonly targetId: string;
}

export function addRoute(state: VpcState, input: AddRouteInput): OperationOutcome {
  const table = state.routeTables.find((entry) => entry.id === input.routeTableId);
  if (!table) return { ok: false, reason: `No route table with id ${input.routeTableId}.` };
  const vpc = state.vpcs.find((entry) => entry.id === table.vpcId);
  if (!vpc) return { ok: false, reason: `Route table ${table.name} belongs to a VPC that no longer exists.` };

  const block = parseCidr(input.destination);
  if (!block) {
    return {
      ok: false,
      reason: `"${input.destination}" is not a CIDR block. Use the form 0.0.0.0/0 or 10.99.0.0/16.`,
    };
  }
  if (!ADDABLE_TARGETS.includes(input.targetKind)) {
    return { ok: false, reason: `${input.targetKind} is not a target you can add by hand.` };
  }
  const targetId = input.targetId.trim();
  if (targetId.length === 0) {
    return { ok: false, reason: 'Choose the gateway or connection this route points at.' };
  }
  if (input.targetKind === 'igw' || input.targetKind === 'egress-only-igw') {
    const gateway = state.internetGateways.find((entry) => entry.id === targetId);
    if (!gateway) return { ok: false, reason: `No internet gateway with id ${targetId}.` };
    if (gateway.vpcId !== vpc.id) {
      return { ok: false, reason: `${gateway.name} is attached to another VPC.` };
    }
  }
  if (input.targetKind === 'nat') {
    const nat = state.natGateways.find((entry) => entry.id === targetId);
    if (!nat) return { ok: false, reason: `No NAT gateway with id ${targetId}.` };
    if (nat.vpcId !== vpc.id) {
      return { ok: false, reason: `${nat.name} belongs to another VPC.` };
    }
  }

  // AWS keeps exactly one route per destination, and the local route for the VPC
  // block is created with the table. Both are rejected at creation time, by the
  // shared engine guard, so the reason shown is the same one every simulator gives.
  const destinationCheck = checkRouteDestination(table.routes, block.text, {
    vpcCidr: vpc.cidr,
  });
  if (!destinationCheck.ok) return { ok: false, reason: destinationCheck.reason };

  const routes = [
    ...table.routes,
    {
      id: createId('route'),
      destination: block.text,
      target: { kind: input.targetKind, id: targetId },
      status: 'active' as const,
    },
  ];
  return {
    ok: true,
    state: {
      ...state,
      routeTables: state.routeTables.map((entry) =>
        entry.id === table.id ? { ...entry, routes } : entry,
      ),
    },
    message: `Added ${block.text} → ${input.targetKind} ${targetId} to ${table.name}.`,
  };
}

export interface RemoveRouteInput {
  readonly routeTableId: string;
  readonly routeId: string;
}

export function removeRoute(state: VpcState, input: RemoveRouteInput): OperationOutcome {
  const table = state.routeTables.find((entry) => entry.id === input.routeTableId);
  if (!table) return { ok: false, reason: `No route table with id ${input.routeTableId}.` };
  const route = table.routes.find((entry) => entry.id === input.routeId);
  if (!route) {
    return { ok: false, reason: `No route with id ${input.routeId} in ${table.name}.` };
  }
  const remaining: readonly VpcRoute[] = table.routes.filter((entry) => entry.id !== input.routeId);
  return {
    ok: true,
    state: {
      ...state,
      routeTables: state.routeTables.map((entry) =>
        entry.id === table.id ? { ...entry, routes: remaining } : entry,
      ),
    },
    message: `Removed ${route.destination} from ${table.name}.`,
  };
}

export interface CreateInternetGatewayInput {
  readonly name: string;
  readonly vpcId: string;
}

export function createInternetGateway(
  state: VpcState,
  input: CreateInternetGatewayInput,
): OperationOutcome {
  const name = input.name.trim();
  if (name.length === 0) return { ok: false, reason: 'An internet gateway name is required.' };
  const vpc = state.vpcs.find((entry) => entry.id === input.vpcId);
  if (!vpc) return { ok: false, reason: `No VPC with id ${input.vpcId}.` };
  if (internetGatewayFor(state, vpc.id) !== null) {
    return {
      ok: false,
      reason: `${vpc.name} already has an internet gateway attached; a VPC can have only one.`,
    };
  }
  const gateway: InternetGateway = { id: createId('igw'), name, vpcId: vpc.id };
  return {
    ok: true,
    state: {
      ...state,
      internetGateways: [...state.internetGateways, gateway],
      selectedResourceId: gateway.id,
    },
    message: `Created ${name} and attached it to ${vpc.name}.`,
  };
}

export interface AttachInternetGatewayInput {
  readonly internetGatewayId: string;
  readonly vpcId: string;
}

export function attachInternetGateway(
  state: VpcState,
  input: AttachInternetGatewayInput,
): OperationOutcome {
  const gateway = state.internetGateways.find((entry) => entry.id === input.internetGatewayId);
  if (!gateway) return { ok: false, reason: `No internet gateway with id ${input.internetGatewayId}.` };
  const vpc = state.vpcs.find((entry) => entry.id === input.vpcId);
  if (!vpc) return { ok: false, reason: `No VPC with id ${input.vpcId}.` };
  const existing = internetGatewayFor(state, vpc.id);
  if (existing && existing.id !== gateway.id) {
    return {
      ok: false,
      reason: `${vpc.name} already has ${existing.name} attached. Detach it before attaching another gateway.`,
    };
  }
  return {
    ok: true,
    state: {
      ...state,
      internetGateways: state.internetGateways.map((entry) =>
        entry.id === gateway.id ? { ...entry, vpcId: vpc.id } : entry,
      ),
    },
    message: `Attached ${gateway.name} to ${vpc.name}.`,
  };
}

export interface CreateNatGatewayInput {
  readonly name: string;
  readonly subnetId: string;
}

/**
 * A NAT gateway must live in a public subnet. AWS gives it an Elastic IP and it
 * forwards through its own subnet's route table, so a private host subnet
 * leaves it with no path out and every connection through it times out.
 */
export function createNatGateway(
  state: VpcState,
  input: CreateNatGatewayInput,
): OperationOutcome {
  const name = input.name.trim();
  if (name.length === 0) return { ok: false, reason: 'A NAT gateway name is required.' };
  const subnet = state.subnets.find((entry) => entry.id === input.subnetId);
  if (!subnet) return { ok: false, reason: `No subnet with id ${input.subnetId}.` };
  const vpc = state.vpcs.find((entry) => entry.id === subnet.vpcId);
  if (!vpc) return { ok: false, reason: `Subnet ${subnet.name} belongs to a VPC that no longer exists.` };
  const access = subnetAccess(subnet, state);
  if (access !== 'public') {
    return {
      ok: false,
      reason: `${subnet.name} is ${access}, not a public subnet. A NAT gateway needs a public subnet whose route table sends 0.0.0.0/0 to an internet gateway, because the gateway forwards through its own subnet's route table.`,
    };
  }
  const nat: NatGateway = {
    id: createId('nat'),
    name,
    vpcId: vpc.id,
    subnetId: subnet.id,
    publicIp: nextPublicIp(state),
  };
  return {
    ok: true,
    state: { ...state, natGateways: [...state.natGateways, nat], selectedResourceId: nat.id },
    message: `Created ${name} in ${subnet.name} with Elastic IP ${nat.publicIp}. It costs $0.045 per hour while it exists.`,
  };
}

export interface DeleteSubnetInput {
  readonly subnetId: string;
}

export function deleteSubnet(state: VpcState, input: DeleteSubnetInput): OperationOutcome {
  const subnet = state.subnets.find((entry) => entry.id === input.subnetId);
  if (!subnet) return { ok: false, reason: `No subnet with id ${input.subnetId}.` };
  const hosts = state.instances.filter((entry) => entry.subnetId === subnet.id);
  if (hosts.length > 0) {
    return {
      ok: false,
      reason: `${subnet.name} still holds ${hosts.map((entry) => entry.name).join(', ')}. Terminate or move the instances first — AWS refuses to delete a subnet that has resources in it.`,
    };
  }
  const nat = state.natGateways.find((entry) => entry.subnetId === subnet.id);
  if (nat) {
    return {
      ok: false,
      reason: `NAT gateway ${nat.name} lives in ${subnet.name}. Delete the NAT gateway first.`,
    };
  }
  return {
    ok: true,
    state: {
      ...state,
      subnets: state.subnets.filter((entry) => entry.id !== subnet.id),
      selectedResourceId: subnet.vpcId,
    },
    message: `Deleted ${subnet.name} (${subnet.cidr}).`,
  };
}

export interface SetTestInput {
  readonly sourceKind?: VpcConnectivityTest['sourceKind'];
  readonly sourceInstanceId?: string | null;
  readonly destinationKind?: VpcConnectivityTest['destinationKind'];
  readonly destinationInstanceId?: string | null;
  readonly protocol?: VpcConnectivityTest['protocol'];
  readonly port?: number;
}

/** Updates the connectivity test, rejecting references to instances that are gone. */
export function setConnectivityTest(state: VpcState, input: SetTestInput): OperationOutcome {
  const sourceKind = input.sourceKind ?? state.test.sourceKind;
  const sourceInstanceId =
    input.sourceInstanceId === undefined
      ? sourceKind === 'instance'
        ? (state.instances[0]?.id ?? null)
        : null
      : input.sourceInstanceId;
  if (sourceKind === 'instance' && sourceInstanceId !== null) {
    if (!state.instances.some((entry) => entry.id === sourceInstanceId)) {
      return { ok: false, reason: `No instance with id ${sourceInstanceId}.` };
    }
  }

  const destinationKind = input.destinationKind ?? state.test.destinationKind;
  const destinationInstanceId =
    input.destinationInstanceId === undefined
      ? state.test.destinationInstanceId
      : input.destinationInstanceId;
  if (destinationKind === 'instance' && destinationInstanceId !== null) {
    if (!state.instances.some((entry) => entry.id === destinationInstanceId)) {
      return { ok: false, reason: `No instance with id ${destinationInstanceId}.` };
    }
  }

  const port = clampNumber(Math.round(input.port ?? state.test.port), 0, 65_535);
  return {
    ok: true,
    state: {
      ...state,
      test: {
        sourceKind,
        sourceInstanceId: sourceKind === 'instance' ? sourceInstanceId : null,
        destinationKind,
        destinationInstanceId: destinationKind === 'instance' ? destinationInstanceId : null,
        protocol: input.protocol ?? state.test.protocol,
        port,
      },
    },
    message: 'Updated the connectivity test.',
  };
}
