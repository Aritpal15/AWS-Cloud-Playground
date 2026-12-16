import { describe, expect, it } from 'vitest';
import {
  SUBNET_PREFIX_MAX,
  VPC_PREFIX_MAX,
  VPC_PREFIX_MIN,
  createState,
  migrate,
  vpcAddressReport,
  validateSubnetCidr,
  validateVpcCidr,
} from '@modules/labs/simulators/vpc/state';
import { subnetAccess, effectiveRouteTable, resolveSubnetRoute } from '@modules/labs/simulators/vpc/evaluate';

const existingVpc = (cidr: string) => ({
  id: 'vpc-existing',
  name: 'existing',
  cidr,
  region: 'us-east-1',
  enableDnsHostnames: true,
  enableDnsSupport: true,
});

const subnet = (id: string, cidr: string) => ({
  id,
  name: id,
  vpcId: 'vpc-main',
  cidr,
  availabilityZone: 'us-east-1a',
  routeTableId: 'rtb-public-a',
  mapPublicIpOnLaunch: false,
});

const vpc = {
  id: 'vpc-main',
  name: 'prod-vpc',
  cidr: '10.0.0.0/16',
  region: 'us-east-1',
  enableDnsHostnames: true,
  enableDnsSupport: true,
};

describe('VPC prefix bounds', () => {
  it('is the AWS-documented /16 to /28 window', () => {
    expect(VPC_PREFIX_MIN).toBe(16);
    expect(VPC_PREFIX_MAX).toBe(28);
    expect(SUBNET_PREFIX_MAX).toBe(28);
  });
});

describe('validateVpcCidr', () => {
  it('accepts a /16 and normalises host bits to the network address', () => {
    const result = validateVpcCidr('10.20.0.9/16', []);
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.value).toBe('10.20.0.0/16');
  });

  it('accepts the /28 edge of the allowed window', () => {
    const result = validateVpcCidr('192.168.0.16/28', []);
    expect(result.ok).toBe(true);
  });

  it('rejects a prefix larger than /16 with an actionable message', () => {
    const result = validateVpcCidr('10.0.0.0/8', []);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.issue.message).toContain('/16');
      expect(result.issue.message).toContain('/28');
    }
  });

  it('rejects a prefix smaller than /28', () => {
    expect(validateVpcCidr('10.0.0.0/29', []).ok).toBe(false);
    expect(validateVpcCidr('10.0.0.4/30', []).ok).toBe(false);
  });

  it('rejects text that is not a CIDR at all', () => {
    expect(validateVpcCidr('', []).ok).toBe(false);
    expect(validateVpcCidr('10.0.0.0', []).ok).toBe(false);
    expect(validateVpcCidr('not-a-cidr/16', []).ok).toBe(false);
    expect(validateVpcCidr('999.0.0.0/16', []).ok).toBe(false);
  });

  it('rejects an overlap with an existing VPC and names it', () => {
    const result = validateVpcCidr('10.0.5.0/24', [existingVpc('10.0.0.0/16')]);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.issue.message).toContain('existing');
      expect(result.issue.message).toContain('10.0.0.0/16');
    }
  });

  it('rejects a block that contains an existing VPC', () => {
    expect(validateVpcCidr('10.0.0.0/16', [existingVpc('10.0.4.0/24')]).ok).toBe(false);
  });

  it('accepts a disjoint block next to an existing VPC', () => {
    const result = validateVpcCidr('172.31.0.0/16', [existingVpc('10.0.0.0/16')]);
    expect(result.ok).toBe(true);
  });

  it('rejects a mask written as a prefix literal AWS will not accept', () => {
    expect(validateVpcCidr('10.0.0.0/016', []).ok).toBe(false);
  });
});

describe('validateSubnetCidr', () => {
  it('accepts a subnet inside the VPC and reports the address maths', () => {
    const result = validateSubnetCidr('10.0.3.0/24', vpc, [subnet('s1', '10.0.1.0/24')]);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.cidr).toBe('10.0.3.0/24');
      // 256 addresses minus the 5 AWS reserves in every subnet.
      expect(result.value.awsUsableAddresses).toBe(251);
    }
  });

  it('normalises host bits before the overlap check', () => {
    const result = validateSubnetCidr('10.0.1.77/24', vpc, []);
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.value.cidr).toBe('10.0.1.0/24');
  });

  it('rejects a subnet outside the VPC CIDR', () => {
    const result = validateSubnetCidr('10.1.0.0/24', vpc, []);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.issue.message).toContain('10.0.0.0/16');
    }
  });

  it('rejects a subnet that straddles the VPC boundary', () => {
    // Inside a /20 VPC, 10.0.8.0/19 normalises to 10.0.0.0-10.0.31.255: it starts
    // inside the VPC and runs out of it, so containment must fail, not pass.
    const smallVpc = { ...vpc, cidr: '10.0.0.0/20' };
    const result = validateSubnetCidr('10.0.8.0/19', smallVpc, []);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.issue.message).toContain('10.0.0.0/20');
  });

  it('rejects an overlap with a sibling subnet and names it', () => {
    const result = validateSubnetCidr('10.0.1.0/25', vpc, [subnet('public-a', '10.0.1.0/24')]);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.issue.message).toContain('public-a');
      expect(result.issue.message).toContain('10.0.1.0/24');
    }
  });

  it('rejects the same block twice even when one has host bits set', () => {
    expect(validateSubnetCidr('10.0.1.200/24', vpc, [subnet('public-a', '10.0.1.0/26')]).ok).toBe(
      false,
    );
  });

  it('rejects a subnet prefix larger than the VPC itself', () => {
    expect(validateSubnetCidr('10.0.0.0/8', vpc, []).ok).toBe(false);
  });

  it('rejects a subnet smaller than /28', () => {
    expect(validateSubnetCidr('10.0.0.0/29', vpc, []).ok).toBe(false);
    expect(validateSubnetCidr('10.0.0.0/32', vpc, []).ok).toBe(false);
  });

  it('accepts a /28, the smallest subnet AWS allows', () => {
    const result = validateSubnetCidr('10.0.200.0/28', vpc, []);
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.value.awsUsableAddresses).toBe(11);
  });
});

describe('vpcAddressReport', () => {
  it('reports allocated and free space for the seeded VPC', () => {
    const report = vpcAddressReport('10.0.0.0/16', ['10.0.0.0/24', '10.0.10.0/24']);
    expect(report.totalAddresses).toBe(65_536);
    expect(report.allocatedAddresses).toBe(512);
    expect(report.freeAddresses).toBe(65_024);
    expect(report.freePercent).toBeCloseTo(99.22, 2);
  });

  it('reports zero free space when subnets cover the VPC', () => {
    const report = vpcAddressReport('10.0.0.0/24', ['10.0.0.0/25', '10.0.0.128/25']);
    expect(report.freeAddresses).toBe(0);
    expect(report.freePercent).toBe(0);
  });

  it('ignores unparseable subnet entries instead of throwing', () => {
    const report = vpcAddressReport('10.0.0.0/24', ['nonsense', '10.0.0.0/26']);
    expect(report.allocatedAddresses).toBe(64);
  });

  it('never reports negative free space when subnets overlap', () => {
    const report = vpcAddressReport('10.0.0.0/24', ['10.0.0.0/24', '10.0.0.0/24']);
    expect(report.freeAddresses).toBe(0);
  });
});

describe('createState', () => {
  const state = createState();

  it('seeds one VPC with a /16 and four subnets across two AZs', () => {
    expect(state.vpcs).toHaveLength(1);
    expect(state.vpcs[0]?.cidr).toBe('10.0.0.0/16');
    expect(state.subnets).toHaveLength(4);
    expect(new Set(state.subnets.map((entry) => entry.availabilityZone))).toEqual(
      new Set(['us-east-1a', 'us-east-1b']),
    );
  });

  it('seeds an internet gateway attached to the VPC', () => {
    expect(state.internetGateways).toHaveLength(1);
    expect(state.internetGateways[0]?.vpcId).toBe(state.vpcs[0]?.id);
  });

  it('seeds exactly one NAT gateway, in a public subnet', () => {
    expect(state.natGateways).toHaveLength(1);
    const nat = state.natGateways[0];
    const host = state.subnets.find((entry) => entry.id === nat?.subnetId);
    expect(host).toBeDefined();
    expect(host && subnetAccess(host, state)).toBe('public');
  });

  it('seeds two instances and a default connectivity test that is allowed', () => {
    expect(state.instances).toHaveLength(2);
    expect(state.test.sourceKind).toBe('internet');
    expect(state.test.destinationInstanceId).toBe('i-web-a');
    expect(state.test.protocol).toBe('tcp');
    expect(state.test.port).toBe(443);
  });

  it('seeds every subnet with a route table and derives public/private from it', () => {
    for (const entry of state.subnets) {
      expect(entry.routeTableId).not.toBeNull();
    }
    const publicSubnet = state.subnets.find((entry) => entry.id === 'subnet-public-a');
    const privateSubnet = state.subnets.find((entry) => entry.id === 'subnet-private-a');
    expect(publicSubnet && subnetAccess(publicSubnet, state)).toBe('public');
    expect(privateSubnet && subnetAccess(privateSubnet, state)).toBe('private');
  });

  it('is serialisable JSON with no class instances or functions', () => {
    const round = JSON.parse(JSON.stringify(state)) as unknown;
    expect(round).toEqual(state);
  });

  it('is deterministic: two calls produce the same ids', () => {
    expect(createState()).toEqual(createState());
  });
});

describe('migrate', () => {
  it('returns null for values that are not objects', () => {
    expect(migrate(null, 1)).toBeNull();
    expect(migrate(undefined, 1)).toBeNull();
    expect(migrate('state', 1)).toBeNull();
    expect(migrate(42, 1)).toBeNull();
    expect(migrate([], 1)).toBeNull();
  });

  it('returns null when a required collection is missing or the wrong shape', () => {
    expect(migrate({ vpcs: [] }, 1)).toBeNull();
    expect(migrate({ ...createState(), subnets: 'none' }, 1)).toBeNull();
  });

  it('round-trips the seeded state', () => {
    const state = createState();
    expect(migrate(JSON.parse(JSON.stringify(state)), 1)).toEqual(state);
  });

  it('never throws on hostile input', () => {
    const hostile = { vpcs: [{ id: 1 }], subnets: [null], routeTables: [{}], test: 7 };
    expect(() => migrate(hostile, 1)).not.toThrow();
    expect(migrate(hostile, 1)).toBeNull();
  });

  it('returns null when the persisted schema version is newer than this build', () => {
    expect(migrate(createState(), 99)).toBeNull();
  });

  it('coerces an older schema version forward instead of discarding it', () => {
    expect(migrate(createState(), 0)).not.toBeNull();
  });

  it('drops a subnet pointing at a route table that no longer exists', () => {
    const state = createState();
    const broken = {
      ...state,
      subnets: state.subnets.map((entry) => ({ ...entry, routeTableId: 'rtb-deleted' })),
    };
    const migrated = migrate(JSON.parse(JSON.stringify(broken)), 1);
    expect(migrated).not.toBeNull();
    expect(migrated?.subnets.every((entry) => entry.routeTableId === null)).toBe(true);
  });

  it('drops a NAT gateway whose subnet disappeared, leaving the table routable', () => {
    const state = createState();
    const broken = {
      ...state,
      subnets: state.subnets.filter((entry) => entry.id !== 'subnet-public-a'),
    };
    const migrated = migrate(JSON.parse(JSON.stringify(broken)), 1);
    expect(migrated).not.toBeNull();
    expect(migrated?.natGateways).toHaveLength(0);
  });

  it('drops an instance whose subnet disappeared', () => {
    const state = createState();
    const broken = {
      ...state,
      subnets: state.subnets.filter((entry) => entry.id !== 'subnet-private-a'),
    };
    const migrated = migrate(JSON.parse(JSON.stringify(broken)), 1);
    expect(migrated?.instances.some((entry) => entry.id === 'i-app-a')).toBe(false);
  });

  it('repairs a connectivity test that points at deleted instances', () => {
    const state = createState();
    const broken = {
      ...state,
      test: { ...state.test, destinationInstanceId: 'i-gone' },
    };
    const migrated = migrate(JSON.parse(JSON.stringify(broken)), 1);
    expect(migrated).not.toBeNull();
    expect(migrated?.test.destinationInstanceId).not.toBe('i-gone');
  });

  it('keeps out-of-range ports usable by clamping instead of discarding state', () => {
    const state = createState();
    const broken = { ...state, test: { ...state.test, port: 99_999 } };
    const migrated = migrate(JSON.parse(JSON.stringify(broken)), 1);
    expect(migrated?.test.port).toBe(65_535);
  });
});

describe('route table resolution helpers', () => {
  const state = createState();

  it('gives every subnet an effective route table, falling back to the main table', () => {
    const orphan = { ...subnet('subnet-orphan', '10.0.99.0/24'), routeTableId: null };
    const table = effectiveRouteTable(orphan, state);
    expect(table).not.toBeNull();
    expect(table?.isMain).toBe(true);
  });

  it('derives an internet-gateway default route for a public subnet', () => {
    const entry = state.subnets.find((item) => item.id === 'subnet-public-a');
    const table = entry ? effectiveRouteTable(entry, state) : null;
    const match = table ? resolveSubnetRoute(table, '8.8.8.8') : null;
    expect(match?.entry?.target.kind).toBe('igw');
    expect(match?.prefix).toBe(0);
  });

  it('derives a NAT default route for a private subnet', () => {
    const entry = state.subnets.find((item) => item.id === 'subnet-private-a');
    const table = entry ? effectiveRouteTable(entry, state) : null;
    const match = table ? resolveSubnetRoute(table, '8.8.8.8') : null;
    expect(match?.entry?.target.kind).toBe('nat');
  });

  it('keeps the implicit local route for in-VPC destinations', () => {
    const entry = state.subnets.find((item) => item.id === 'subnet-private-a');
    const table = entry ? effectiveRouteTable(entry, state) : null;
    const match = table ? resolveSubnetRoute(table, '10.0.0.10') : null;
    expect(match?.matchType).toBe('local');
    expect(match?.entry?.target.kind).toBe('local');
  });

  it('prefers the longest prefix when a more specific route exists', () => {
    const entry = state.subnets.find((item) => item.id === 'subnet-private-a');
    const base = entry ? effectiveRouteTable(entry, state) : null;
    expect(base).not.toBeNull();
    if (!base) return;
    const withPeering = {
      ...base,
      routes: [
        ...base.routes,
        {
          id: 'r-peered',
          destination: '10.99.0.0/16',
          target: { kind: 'peering' as const, id: 'vpc-shared' },
          status: 'active' as const,
        },
      ],
    };
    expect(resolveSubnetRoute(withPeering, '10.99.4.4')?.entry?.target.kind).toBe('peering');
    expect(resolveSubnetRoute(withPeering, '10.0.4.4')?.entry?.target.kind).toBe('local');
    expect(resolveSubnetRoute(withPeering, '8.8.8.8')?.entry?.target.kind).toBe('nat');
  });
});
