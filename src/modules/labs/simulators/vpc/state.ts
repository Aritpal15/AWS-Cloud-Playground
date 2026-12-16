/**
 * Amazon VPC simulator — state, validation and migration.
 *
 * Everything here is pure: no clocks, no randomness, no I/O. `createState` uses
 * fixed identifiers so the seeded playground and its tests are reproducible,
 * and `migrate` treats persisted data as hostile input — it either returns a
 * repaired state or `null`, and it never throws.
 */
import {
  awsUsableAddressCount,
  cidrCoveredBy,
  cidrOverlaps,
  parseCidr,
} from '@simulation/net/ipv4';
import { parseProtocol } from '@simulation/net/protocols';
import { clampNumber } from '@lib/validation';
import type { CidrBlock } from '@simulation/net/ipv4';
import type { RouteTargetKind } from '@simulation/net/routes';
import type {
  Instance,
  InstanceInboundRule,
  InternetGateway,
  NatGateway,
  Subnet,
  ValidationIssue,
  ValidationResult,
  Vpc,
  VpcRoute,
  VpcRouteTable,
  VpcState,
} from './types';

/** The persisted schema this build writes. */
export const SCHEMA_VERSION = 1;

/** AWS allows a VPC block between /16 (65,536 addresses) and /28 (16). */
export const VPC_PREFIX_MIN = 16;
export const VPC_PREFIX_MAX = 28;
/** A subnet may not be smaller than the smallest block AWS accepts. */
export const SUBNET_PREFIX_MAX = 28;

/** Prices AWS publishes for the two resources this simulator bills. */
export const HOURS_PER_MONTH = 730;
export const NAT_GATEWAY_HOURLY_USD = 0.045;
export const PUBLIC_IPV4_HOURLY_USD = 0.005;

/* ------------------------------------------------------------------------- *
 * Address reporting
 * ------------------------------------------------------------------------- */

export interface VpcAddressReport {
  readonly totalAddresses: number;
  readonly allocatedAddresses: number;
  readonly freeAddresses: number;
  readonly freePercent: number;
  /** How many /28 blocks still fit in the unallocated space. */
  readonly freeBlocks: number;
  /** True when nothing larger than a /28 can be carved out any more. */
  readonly exhausted: boolean;
}

function parseAll(texts: readonly string[]): CidrBlock[] {
  const blocks: CidrBlock[] = [];
  for (const text of texts) {
    const block = parseCidr(text);
    if (block) blocks.push(block);
  }
  return blocks;
}

/**
 * How much of the VPC block is still free. Overlapping or invalid subnet
 * entries can never produce a negative figure: the answer is clamped to zero.
 */
export function vpcAddressReport(
  vpcCidr: string,
  subnetCidrs: readonly string[],
): VpcAddressReport {
  const vpc = parseCidr(vpcCidr);
  if (!vpc) {
    return {
      totalAddresses: 0,
      allocatedAddresses: 0,
      freeAddresses: 0,
      freePercent: 0,
      freeBlocks: 0,
      exhausted: true,
    };
  }
  const allocated = parseAll(subnetCidrs).reduce((sum, block) => sum + block.totalAddresses, 0);
  const free = Math.max(0, vpc.totalAddresses - allocated);
  return {
    totalAddresses: vpc.totalAddresses,
    allocatedAddresses: Math.min(allocated, vpc.totalAddresses),
    freeAddresses: free,
    freePercent: (free / vpc.totalAddresses) * 100,
    freeBlocks: Math.floor(free / 16),
    exhausted: free < 16,
  };
}

/* ------------------------------------------------------------------------- *
 * Validation
 * ------------------------------------------------------------------------- */

function fail(message: string, hint?: string): ValidationResult<never> {
  const issue: ValidationIssue = hint === undefined ? { message } : { message, hint };
  return { ok: false, issue };
}

/**
 * Validates a VPC CIDR the way AWS does: it must parse, the prefix must fall in
 * the /16–/28 window, and it may not overlap another VPC in the account.
 */
export function validateVpcCidr(
  text: string,
  existing: readonly Pick<Vpc, 'name' | 'cidr'>[],
): ValidationResult<string> {
  const trimmed = text.trim();
  if (trimmed.length === 0) {
    return fail('Enter a CIDR block, for example 10.0.0.0/16', 'A VPC always has one IPv4 block.');
  }
  const block = parseCidr(trimmed);
  if (!block) {
    return fail(
      `"${trimmed}" is not an IPv4 CIDR block`,
      'Use the form network/prefix, for example 10.0.0.0/16',
    );
  }
  if (block.prefix < VPC_PREFIX_MIN || block.prefix > VPC_PREFIX_MAX) {
    return fail(
      `A VPC CIDR must be between /${VPC_PREFIX_MIN} and /${VPC_PREFIX_MAX}; /${block.prefix} is outside that range`,
      `/${VPC_PREFIX_MIN} gives 65,536 addresses, /${VPC_PREFIX_MAX} gives 16. AWS enforces this window.`,
    );
  }
  for (const other of existing) {
    if (cidrOverlaps(block.text, other.cidr)) {
      return fail(
        `This block overlaps ${other.name} (${other.cidr})`,
        'Two VPCs in the same Region cannot share address space. Pick a disjoint block.',
      );
    }
  }
  return { ok: true, value: block.text };
}

export interface ValidatedSubnet {
  /** Normalised block, host bits masked off. */
  readonly cidr: string;
  readonly prefix: number;
  readonly totalAddresses: number;
  /** Addresses left after the five AWS reserves in every subnet. */
  readonly awsUsableAddresses: number;
  readonly firstHost: string;
  readonly lastHost: string;
}

/**
 * Validates a subnet block: it must parse, sit inside the VPC, avoid its
 * siblings, and stay inside the address window AWS accepts for a subnet.
 */
export function validateSubnetCidr(
  text: string,
  vpc: Pick<Vpc, 'cidr' | 'name'>,
  siblings: readonly Pick<Subnet, 'id' | 'name' | 'cidr'>[],
): ValidationResult<ValidatedSubnet> {
  const trimmed = text.trim();
  const vpcBlock = parseCidr(vpc.cidr);
  if (!vpcBlock) {
    return fail('The VPC has no valid CIDR block', 'Add a VPC block before creating subnets.');
  }
  if (trimmed.length === 0) {
    return fail('Enter a subnet CIDR block, for example 10.0.1.0/24');
  }
  const block = parseCidr(trimmed);
  if (!block) {
    return fail(
      `"${trimmed}" is not an IPv4 CIDR block`,
      'Use the form network/prefix, for example 10.0.1.0/24',
    );
  }
  if (block.prefix <= vpcBlock.prefix) {
    return fail(
      `A subnet must be smaller than the VPC; /${block.prefix} cannot sit inside ${vpcBlock.text}`,
      `Choose a prefix between /${vpcBlock.prefix + 1} and /${SUBNET_PREFIX_MAX}.`,
    );
  }
  if (block.prefix > SUBNET_PREFIX_MAX) {
    return fail(
      `A subnet cannot be smaller than /${SUBNET_PREFIX_MAX}`,
      `AWS reserves five addresses in every subnet, so /${SUBNET_PREFIX_MAX} leaves 11 usable.`,
    );
  }
  if (!cidrCoveredBy(block, vpcBlock)) {
    return fail(
      `${block.text} is not inside the VPC CIDR ${vpcBlock.text}`,
      'Every address in the subnet must fall inside the VPC block.',
    );
  }
  for (const sibling of siblings) {
    if (cidrOverlaps(block, sibling.cidr)) {
      return fail(
        `${block.text} overlaps subnet ${sibling.name} (${sibling.cidr})`,
        'Subnets in the same VPC cannot share addresses.',
      );
    }
  }
  return {
    ok: true,
    value: {
      cidr: block.text,
      prefix: block.prefix,
      totalAddresses: block.totalAddresses,
      awsUsableAddresses: awsUsableAddressCount(block.prefix),
      firstHost: block.firstHost.text,
      lastHost: block.lastHost.text,
    },
  };
}

/* ------------------------------------------------------------------------- *
 * Seed state — a realistic two-AZ VPC that already contains one real problem
 * ------------------------------------------------------------------------- */

export function createState(): VpcState {
  return {
    vpcs: [
      {
        id: 'vpc-main',
        name: 'prod-vpc',
        cidr: '10.0.0.0/16',
        region: 'us-east-1',
        enableDnsHostnames: true,
        enableDnsSupport: true,
      },
    ],
    subnets: [
      {
        id: 'subnet-public-a',
        name: 'public-1a',
        vpcId: 'vpc-main',
        cidr: '10.0.0.0/24',
        availabilityZone: 'us-east-1a',
        routeTableId: 'rtb-public-a',
        mapPublicIpOnLaunch: true,
      },
      {
        id: 'subnet-public-b',
        name: 'public-1b',
        vpcId: 'vpc-main',
        cidr: '10.0.1.0/24',
        availabilityZone: 'us-east-1b',
        routeTableId: 'rtb-public-b',
        mapPublicIpOnLaunch: true,
      },
      {
        id: 'subnet-private-a',
        name: 'private-1a',
        vpcId: 'vpc-main',
        cidr: '10.0.10.0/24',
        availabilityZone: 'us-east-1a',
        routeTableId: 'rtb-private-a',
        mapPublicIpOnLaunch: false,
      },
      {
        id: 'subnet-private-b',
        name: 'private-1b',
        vpcId: 'vpc-main',
        cidr: '10.0.11.0/24',
        availabilityZone: 'us-east-1b',
        routeTableId: 'rtb-private-b',
        mapPublicIpOnLaunch: false,
      },
    ],
    routeTables: [
      {
        id: 'rtb-main',
        name: 'main',
        vpcId: 'vpc-main',
        isMain: true,
        routes: [],
      },
      {
        id: 'rtb-public-a',
        name: 'public-1a-rtb',
        vpcId: 'vpc-main',
        isMain: false,
        routes: [internetRoute('route-public-a', 'igw-main')],
      },
      {
        id: 'rtb-public-b',
        name: 'public-1b-rtb',
        vpcId: 'vpc-main',
        isMain: false,
        routes: [internetRoute('route-public-b', 'igw-main')],
      },
      {
        id: 'rtb-private-a',
        name: 'private-1a-rtb',
        vpcId: 'vpc-main',
        isMain: false,
        routes: [natRoute('route-private-a', 'nat-a')],
      },
      {
        id: 'rtb-private-b',
        name: 'private-1b-rtb',
        vpcId: 'vpc-main',
        isMain: false,
        // Both private tables point at the NAT gateway in us-east-1a.
        routes: [natRoute('route-private-b', 'nat-a')],
      },
    ],
    internetGateways: [{ id: 'igw-main', name: 'prod-igw', vpcId: 'vpc-main' }],
    natGateways: [
      {
        id: 'nat-a',
        name: 'prod-nat-1a',
        vpcId: 'vpc-main',
        subnetId: 'subnet-public-a',
        publicIp: '203.0.113.10',
      },
    ],
    instances: [
      {
        id: 'i-web-a',
        name: 'web-1a',
        subnetId: 'subnet-public-a',
        privateIp: '10.0.0.10',
        publicIp: '203.0.113.24',
        securityGroupName: 'web-sg',
        inbound: [
          { id: 'in-web-https', protocol: 'tcp', fromPort: 443, toPort: 443, cidr: '0.0.0.0/0' },
          { id: 'in-web-ssh', protocol: 'tcp', fromPort: 22, toPort: 22, cidr: '10.0.0.0/16' },
        ],
      },
      {
        id: 'i-app-a',
        name: 'app-1a',
        subnetId: 'subnet-private-a',
        privateIp: '10.0.10.20',
        publicIp: null,
        securityGroupName: 'app-sg',
        inbound: [
          { id: 'in-app-http', protocol: 'tcp', fromPort: 8080, toPort: 8080, cidr: '10.0.0.0/16' },
        ],
      },
    ],
    test: {
      sourceKind: 'internet',
      sourceInstanceId: null,
      destinationKind: 'instance',
      destinationInstanceId: 'i-web-a',
      protocol: 'tcp',
      port: 443,
    },
    selectedResourceId: 'subnet-private-b',
  };
}

function internetRoute(id: string, gatewayId: string): VpcRoute {
  return {
    id,
    destination: '0.0.0.0/0',
    target: { kind: 'igw', id: gatewayId },
    status: 'active',
  };
}

function natRoute(id: string, natId: string): VpcRoute {
  return {
    id,
    destination: '0.0.0.0/0',
    target: { kind: 'nat', id: natId },
    status: 'active',
  };
}

/* ------------------------------------------------------------------------- *
 * Selectors
 * ------------------------------------------------------------------------- */

export function subnetsInVpc(state: VpcState, vpcId: string): readonly Subnet[] {
  return state.subnets.filter((entry) => entry.vpcId === vpcId);
}

export function instancesInSubnet(state: VpcState, subnetId: string): readonly Instance[] {
  return state.instances.filter((entry) => entry.subnetId === subnetId);
}

export function internetGatewayFor(state: VpcState, vpcId: string): InternetGateway | null {
  return state.internetGateways.find((entry) => entry.vpcId === vpcId) ?? null;
}

export function natGatewaysFor(state: VpcState, vpcId: string): readonly NatGateway[] {
  return state.natGateways.filter((entry) => entry.vpcId === vpcId);
}

export function routeTablesFor(state: VpcState, vpcId: string): readonly VpcRouteTable[] {
  return state.routeTables.filter((entry) => entry.vpcId === vpcId);
}

/* ------------------------------------------------------------------------- *
 * Migration — untrusted input in, trustworthy state or null out
 * ------------------------------------------------------------------------- */

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readString(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null;
}

function readBoolean(value: unknown): boolean | null {
  return typeof value === 'boolean' ? value : null;
}

function readArray<T>(
  value: unknown,
  read: (entry: unknown, index: number) => T | null,
): T[] | null {
  if (!Array.isArray(value)) return null;
  const result: T[] = [];
  for (let index = 0; index < value.length; index += 1) {
    const item = read(value[index], index);
    if (item === null) return null;
    result.push(item);
  }
  return result;
}

const TARGET_KINDS: readonly RouteTargetKind[] = [
  'local',
  'igw',
  'nat',
  'egress-only-igw',
  'peering',
  'transit-gateway',
  'vpc-endpoint',
  'instance',
  'network-interface',
  'blackhole',
];

function readVpc(raw: unknown): Vpc | null {
  if (!isRecord(raw)) return null;
  const id = readString(raw.id);
  const name = readString(raw.name);
  const cidr = readString(raw.cidr);
  const region = readString(raw.region);
  if (!id || !name || !cidr || !region) return null;
  const block = parseCidr(cidr);
  if (!block) return null;
  return {
    id,
    name,
    cidr: block.text,
    region,
    enableDnsHostnames: readBoolean(raw.enableDnsHostnames) ?? true,
    enableDnsSupport: readBoolean(raw.enableDnsSupport) ?? true,
  };
}

function readSubnet(raw: unknown): Subnet | null {
  if (!isRecord(raw)) return null;
  const id = readString(raw.id);
  const name = readString(raw.name);
  const vpcId = readString(raw.vpcId);
  const cidr = readString(raw.cidr);
  const availabilityZone = readString(raw.availabilityZone);
  if (!id || !name || !vpcId || !cidr || !availabilityZone) return null;
  const block = parseCidr(cidr);
  if (!block) return null;
  return {
    id,
    name,
    vpcId,
    cidr: block.text,
    availabilityZone,
    routeTableId: readString(raw.routeTableId),
    mapPublicIpOnLaunch: readBoolean(raw.mapPublicIpOnLaunch) ?? false,
  };
}

function readRoute(raw: unknown, index: number): VpcRoute | null {
  if (!isRecord(raw)) return null;
  const destination = readString(raw.destination);
  if (!destination) return null;
  const block = parseCidr(destination);
  if (!block) return null;
  if (!isRecord(raw.target)) return null;
  const kind = readString(raw.target.kind);
  if (!kind || !TARGET_KINDS.includes(kind as RouteTargetKind)) return null;
  const targetId = readString(raw.target.id) ?? undefined;
  const status = raw.status === 'blackhole' ? 'blackhole' : 'active';
  return {
    id: readString(raw.id) ?? `route-restored-${index}`,
    destination: block.text,
    target: targetId === undefined ? { kind: kind as RouteTargetKind } : { kind: kind as RouteTargetKind, id: targetId },
    status,
  };
}

function readRouteTable(raw: unknown): VpcRouteTable | null {
  if (!isRecord(raw)) return null;
  const id = readString(raw.id);
  const name = readString(raw.name);
  const vpcId = readString(raw.vpcId);
  if (!id || !name || !vpcId) return null;
  const routes = readArray(raw.routes, readRoute);
  if (routes === null) return null;
  return { id, name, vpcId, isMain: readBoolean(raw.isMain) ?? false, routes };
}

function readInternetGateway(raw: unknown): InternetGateway | null {
  if (!isRecord(raw)) return null;
  const id = readString(raw.id);
  const name = readString(raw.name);
  if (!id || !name) return null;
  return { id, name, vpcId: readString(raw.vpcId) };
}

function readNatGateway(raw: unknown): NatGateway | null {
  if (!isRecord(raw)) return null;
  const id = readString(raw.id);
  const name = readString(raw.name);
  const vpcId = readString(raw.vpcId);
  const subnetId = readString(raw.subnetId);
  const publicIp = readString(raw.publicIp);
  if (!id || !name || !vpcId || !subnetId || !publicIp) return null;
  return { id, name, vpcId, subnetId, publicIp };
}

function readInboundRule(raw: unknown, index: number): InstanceInboundRule | null {
  if (!isRecord(raw)) return null;
  const protocol = parseProtocol(typeof raw.protocol === 'string' ? raw.protocol : '');
  const cidr = readString(raw.cidr);
  if (!protocol || !cidr) return null;
  const fromPort = typeof raw.fromPort === 'number' ? clampNumber(raw.fromPort, -1, 65_535) : -1;
  const toPort = typeof raw.toPort === 'number' ? clampNumber(raw.toPort, -1, 65_535) : fromPort;
  return {
    id: readString(raw.id) ?? `in-restored-${index}`,
    protocol,
    fromPort,
    toPort,
    cidr,
  };
}

function readInstance(raw: unknown): Instance | null {
  if (!isRecord(raw)) return null;
  const id = readString(raw.id);
  const name = readString(raw.name);
  const subnetId = readString(raw.subnetId);
  const privateIp = readString(raw.privateIp);
  const securityGroupName = readString(raw.securityGroupName);
  if (!id || !name || !subnetId || !privateIp || !securityGroupName) return null;
  const inbound = readArray(raw.inbound, readInboundRule);
  if (inbound === null) return null;
  return {
    id,
    name,
    subnetId,
    privateIp,
    publicIp: readString(raw.publicIp),
    securityGroupName,
    inbound,
  };
}

function readTest(raw: unknown): VpcState['test'] | null {
  if (!isRecord(raw)) return null;
  const protocol = parseProtocol(typeof raw.protocol === 'string' ? raw.protocol : 'tcp');
  if (!protocol) return null;
  const sourceKind = raw.sourceKind === 'instance' ? 'instance' : 'internet';
  const destinationKind = raw.destinationKind === 'internet' ? 'internet' : 'instance';
  const port = typeof raw.port === 'number' ? clampNumber(Math.round(raw.port), 0, 65_535) : 443;
  return {
    sourceKind,
    sourceInstanceId: readString(raw.sourceInstanceId),
    destinationKind,
    destinationInstanceId: readString(raw.destinationInstanceId),
    protocol,
    port,
  };
}

/**
 * Repairs dangling references left behind by a delete, and guarantees the
 * connectivity test points at instances that still exist.
 */
function repair(candidate: VpcState): VpcState {
  const subnetIds = new Set(candidate.subnets.map((entry) => entry.id));
  const vpcIds = new Set(candidate.vpcs.map((entry) => entry.id));

  const subnets = candidate.subnets.map((entry) => {
    const table = candidate.routeTables.find((item) => item.id === entry.routeTableId);
    const valid = table !== undefined && table.vpcId === entry.vpcId && vpcIds.has(entry.vpcId);
    return valid ? entry : { ...entry, routeTableId: null };
  });

  const natGateways = candidate.natGateways.filter(
    (entry) => subnetIds.has(entry.subnetId) && vpcIds.has(entry.vpcId),
  );
  const natIds = new Set(natGateways.map((entry) => entry.id));
  const gatewayIds = new Set(candidate.internetGateways.map((entry) => entry.id));

  const routeTables = candidate.routeTables.filter((entry) => vpcIds.has(entry.vpcId)).map((table) => ({
    ...table,
    routes: table.routes.filter((route) => {
      const targetId = route.target.id;
      if (route.target.kind === 'nat') return targetId !== undefined && natIds.has(targetId);
      if (route.target.kind === 'igw') return targetId !== undefined && gatewayIds.has(targetId);
      return true;
    }),
  }));

  const instances = candidate.instances.filter((entry) => subnetIds.has(entry.subnetId));
  const instanceIds = new Set(instances.map((entry) => entry.id));

  const destination =
    candidate.test.destinationKind === 'internet'
      ? null
      : candidate.test.destinationInstanceId !== null &&
          instanceIds.has(candidate.test.destinationInstanceId)
        ? candidate.test.destinationInstanceId
        : (instances[0]?.id ?? null);
  const source =
    candidate.test.sourceInstanceId !== null && instanceIds.has(candidate.test.sourceInstanceId)
      ? candidate.test.sourceInstanceId
      : candidate.test.sourceKind === 'instance'
        ? (instances[0]?.id ?? null)
        : null;

  const selected = candidate.selectedResourceId;
  const selectedExists =
    selected !== null &&
    (vpcIds.has(selected) ||
      subnetIds.has(selected) ||
      instanceIds.has(selected) ||
      natIds.has(selected) ||
      gatewayIds.has(selected) ||
      candidate.routeTables.some((entry) => entry.id === selected));

  return {
    vpcs: candidate.vpcs,
    subnets,
    routeTables,
    internetGateways: candidate.internetGateways.filter(
      (entry) => entry.vpcId === null || vpcIds.has(entry.vpcId),
    ),
    natGateways,
    instances,
    test: {
      sourceKind: source === null ? 'internet' : candidate.test.sourceKind,
      sourceInstanceId: source,
      destinationKind: candidate.test.destinationKind,
      destinationInstanceId: destination,
      protocol: candidate.test.protocol,
      port: candidate.test.port,
    },
    selectedResourceId: selectedExists ? selected : null,
  };
}

/**
 * Validates persisted state. Returns `null` when the payload cannot be trusted,
 * which is the signal the shell uses to offer a reset instead of crashing.
 */
export function migrate(raw: unknown, fromVersion: number): VpcState | null {
  if (!Number.isFinite(fromVersion) || fromVersion > SCHEMA_VERSION) return null;
  if (!isRecord(raw)) return null;

  const vpcs = readArray(raw.vpcs, readVpc);
  if (vpcs === null) return null;
  const subnets = readArray(raw.subnets, readSubnet);
  if (subnets === null) return null;
  const routeTables = readArray(raw.routeTables, readRouteTable);
  if (routeTables === null) return null;
  const internetGateways = readArray(raw.internetGateways, readInternetGateway);
  if (internetGateways === null) return null;
  const natGateways = readArray(raw.natGateways, readNatGateway);
  if (natGateways === null) return null;
  const instances = readArray(raw.instances, readInstance);
  if (instances === null) return null;
  const test = readTest(raw.test);
  if (test === null) return null;

  return repair({
    vpcs,
    subnets,
    routeTables,
    internetGateways,
    natGateways,
    instances,
    test,
    selectedResourceId: readString(raw.selectedResourceId),
  });
}
