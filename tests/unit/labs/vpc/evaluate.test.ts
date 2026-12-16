import { describe, expect, it } from 'vitest';
import {
  collectFindings,
  collectMetrics,
  estimateMonthlyCost,
  evaluate,
  subnetAccess,
  VPC_FINDING_IDS,
} from '@modules/labs/simulators/vpc/evaluate';
import { createState } from '@modules/labs/simulators/vpc/state';
import { formatUsd } from '@lib/format';
import type { Finding, VpcState } from '@modules/labs/simulators/vpc/types';

const ids = (findings: readonly Finding[]): string[] => findings.map((entry) => entry.id);
const byId = (state: VpcState, needle: string): Finding | undefined =>
  collectFindings(state).find((entry) => entry.id.includes(needle));

describe('estimateMonthlyCost', () => {
  it('bills one NAT gateway and the two public IPv4 addresses the seed uses', () => {
    const cost = estimateMonthlyCost(createState());
    expect(cost.natGatewayCount).toBe(1);
    expect(cost.publicIpv4Count).toBe(2);
    expect(cost.natCostUsd).toBeCloseTo(32.85, 2);
    expect(cost.publicIpv4CostUsd).toBeCloseTo(7.3, 2);
    expect(cost.totalUsd).toBeCloseTo(40.15, 2);
  });

  it('scales to the second NAT gateway a two-AZ design needs', () => {
    const base = createState();
    const cost = estimateMonthlyCost({
      ...base,
      natGateways: [
        ...base.natGateways,
        {
          id: 'nat-b',
          name: 'prod-nat-1b',
          vpcId: 'vpc-main',
          subnetId: 'subnet-public-b',
          publicIp: '203.0.113.11',
        },
      ],
    });
    expect(cost.natGatewayCount).toBe(2);
    expect(cost.publicIpv4Count).toBe(3);
    expect(cost.natCostUsd).toBeCloseTo(65.7, 2);
    expect(cost.totalUsd).toBeCloseTo(76.65, 2);
  });

  it('drops to the instance addresses alone when every NAT gateway is deleted', () => {
    const cost = estimateMonthlyCost({ ...createState(), natGateways: [] });
    expect(cost.natCostUsd).toBe(0);
    expect(cost.publicIpv4Count).toBe(1);
    expect(cost.totalUsd).toBeCloseTo(3.65, 2);
  });

  it('is deterministic and free of floating-point drift', () => {
    const first = estimateMonthlyCost(createState());
    expect(first.totalUsd).toBe(estimateMonthlyCost(createState()).totalUsd);
    expect(String(first.totalUsd)).toBe('40.15');
  });
});

describe('metrics', () => {
  const state = createState();
  const metrics = collectMetrics(state);
  const metric = (id: string): string | undefined => metrics.find((entry) => entry.id === id)?.value;

  it('reports subnets, free IPs and the public/private split', () => {
    expect(metric('vpc:metric:subnets')).toBe('4');
    // Four /24 subnets → 251 usable each, minus the two instances.
    expect(metric('vpc:metric:free-ips')).toBe('1,002');
    expect(metric('vpc:metric:split')).toBe('2 / 2');
  });

  it('reports the NAT and public IPv4 charges through formatUsd', () => {
    expect(metric('vpc:metric:nat-cost')).toBe(formatUsd(32.85));
    expect(metric('vpc:metric:ipv4-cost')).toBe(formatUsd(7.3));
    expect(metric('vpc:metric:monthly-cost')).toBe('$40.15');
  });

  it('gives every metric a stable id and a label', () => {
    expect(new Set(metrics.map((entry) => entry.id)).size).toBe(metrics.length);
    expect(metrics.every((entry) => entry.label.length > 0 && entry.value.length > 0)).toBe(true);
  });
});

describe('seeded findings', () => {
  const findings = collectFindings(createState());

  it('finds the single-AZ NAT dependency in a two-AZ design', () => {
    const finding = byId(createState(), 'single-az-nat');
    expect(finding?.severity).toBe('medium');
    expect(finding?.detail).toContain('private-1b');
    expect(finding?.area).toBe('availability');
  });

  it('confirms the parts that are correct', () => {
    expect(byId(createState(), 'public-subnet-routed-via-igw')?.severity).toBe('good');
    expect(byId(createState(), 'private-egress-via-nat')?.severity).toBe('good');
  });

  it('produces no critical finding in the seed', () => {
    expect(findings.some((entry) => entry.severity === 'critical')).toBe(false);
  });

  it('only emits documented finding ids', () => {
    for (const finding of findings) {
      const documented = VPC_FINDING_IDS.some((prefix) => finding.id.startsWith(prefix));
      expect(documented, finding.id).toBe(true);
    }
  });

  it('gives every finding evidence, a fix where one exists and the AWS doc link', () => {
    for (const finding of findings) {
      expect(finding.evidence?.length, finding.id).toBeGreaterThan(0);
      if (finding.severity !== 'good') expect(finding.fix, finding.id).toBeDefined();
      expect(finding.docsUrl, finding.id).toMatch(/^https:\/\/docs\.aws\.amazon\.com\//);
    }
  });
});

describe('connectivity findings', () => {
  it('flags public subnets that point at an internet gateway the VPC does not have', () => {
    const base = createState();
    const finding = byId({ ...base, internetGateways: [] }, 'public-subnet-without-igw');
    expect(finding?.severity).toBe('critical');
    expect(finding?.fix).toContain('internet gateway');
  });

  it('flags a NAT gateway created in a private subnet', () => {
    const base = createState();
    const state: VpcState = {
      ...base,
      natGateways: base.natGateways.map((entry) => ({ ...entry, subnetId: 'subnet-private-a' })),
    };
    const finding = byId(state, 'nat-gateway-in-private-subnet');
    expect(finding?.severity).toBe('critical');
    expect(finding?.detail).toContain('private');
  });

  it('flags a private subnet with instances and no default route', () => {
    const base = createState();
    const state: VpcState = {
      ...base,
      routeTables: base.routeTables.map((entry) =>
        entry.id === 'rtb-private-a'
          ? { ...entry, routes: entry.routes.filter((route) => route.destination !== '0.0.0.0/0') }
          : entry,
      ),
    };
    const finding = byId(state, 'private-subnet-without-nat');
    expect(finding?.severity).toBe('high');
    expect(finding?.detail).toContain('app-1a');
  });

  it('flags a route to a gateway that has been deleted', () => {
    const base = createState();
    const state: VpcState = { ...base, natGateways: [] };
    const finding = byId(state, 'route-to-missing-target');
    expect(finding?.severity).toBe('high');
    expect(finding?.detail).toContain('blackhole');
  });

  it('flags an instance in a public subnet with no public IPv4 address', () => {
    const base = createState();
    const state: VpcState = {
      ...base,
      instances: base.instances.map((entry) =>
        entry.id === 'i-web-a' ? { ...entry, publicIp: null } : entry,
      ),
    };
    expect(byId(state, 'instance-without-public-ip')?.severity).toBe('medium');
  });

  it('flags SSH open to the whole internet', () => {
    const base = createState();
    const state: VpcState = {
      ...base,
      instances: base.instances.map((entry) =>
        entry.id === 'i-web-a'
          ? {
              ...entry,
              inbound: [
                ...entry.inbound,
                {
                  id: 'in-web-ssh-world',
                  protocol: 'tcp' as const,
                  fromPort: 22,
                  toPort: 22,
                  cidr: '0.0.0.0/0',
                },
              ],
            }
          : entry,
      ),
    };
    const finding = byId(state, 'vpc:security:admin-port-open');
    expect(finding?.severity).toBe('critical');
    expect(finding?.title).toContain('SSH');
    expect(finding?.id).toContain(':22');
  });
});

describe('configuration findings', () => {
  it('flags overlapping subnets', () => {
    const base = createState();
    const state: VpcState = {
      ...base,
      subnets: base.subnets.map((entry) =>
        entry.id === 'subnet-public-b' ? { ...entry, cidr: '10.0.0.0/24' } : entry,
      ),
    };
    const finding = byId(state, 'overlapping-subnets');
    expect(finding?.severity).toBe('critical');
    expect(finding?.detail).toContain('public-1a');
  });

  it('flags a subnet outside the VPC block', () => {
    const base = createState();
    const state: VpcState = {
      ...base,
      subnets: base.subnets.map((entry) =>
        entry.id === 'subnet-public-b' ? { ...entry, cidr: '172.16.0.0/24' } : entry,
      ),
    };
    expect(byId(state, 'subnet-outside-vpc')?.severity).toBe('critical');
  });

  it('flags two VPCs with overlapping blocks', () => {
    const base = createState();
    const state: VpcState = {
      ...base,
      vpcs: [
        ...base.vpcs,
        {
          id: 'vpc-other',
          name: 'staging-vpc',
          cidr: '10.0.0.0/16',
          region: 'us-east-1',
          enableDnsHostnames: true,
          enableDnsSupport: true,
        },
      ],
    };
    const finding = byId(state, 'overlapping-vpcs');
    expect(finding?.severity).toBe('critical');
    expect(finding?.detail).toContain('staging-vpc');
  });

  it('flags a subnet left on the main route table', () => {
    const base = createState();
    const state: VpcState = {
      ...base,
      subnets: base.subnets.map((entry) =>
        entry.id === 'subnet-private-b' ? { ...entry, routeTableId: null } : entry,
      ),
    };
    const finding = byId(state, 'subnet-uses-main-route-table');
    expect(finding?.severity).toBe('high');
    expect(finding?.title).toContain('private-1b');
  });

  it('flags an unassociated route table', () => {
    const base = createState();
    const state: VpcState = {
      ...base,
      routeTables: [
        ...base.routeTables,
        { id: 'rtb-orphan', name: 'orphan-rtb', vpcId: 'vpc-main', isMain: false, routes: [] },
      ],
    };
    const finding = byId(state, 'unused-route-table');
    expect(finding?.severity).toBe('info');
    expect(finding?.title).toContain('orphan-rtb');
  });

  it('flags a /16 VPC whose subnets have consumed the block', () => {
    const base = createState();
    const state: VpcState = {
      ...base,
      subnets: [
        { ...base.subnets[0], cidr: '10.0.0.0/17' },
        { ...base.subnets[1], cidr: '10.0.128.0/17' },
      ],
    };
    const finding = byId(state, 'vpc-address-exhausted');
    expect(finding?.severity).toBe('high');
    expect(finding?.detail).toContain('65,536');
  });

  it('flags a subnet that claims a quarter of the VPC', () => {
    const base = createState();
    const state: VpcState = {
      ...base,
      subnets: base.subnets.map((entry) =>
        entry.id === 'subnet-public-a' ? { ...entry, cidr: '10.0.0.0/18' } : entry,
      ),
    };
    expect(byId(state, 'oversized-subnet')?.severity).toBe('low');
  });

  it('flags a subnet with no route table at all', () => {
    const base = createState();
    const state: VpcState = {
      ...base,
      routeTables: base.routeTables.filter((entry) => !entry.isMain),
      subnets: base.subnets.map((entry) => ({ ...entry, routeTableId: null })),
    };
    expect(subnetAccess(state.subnets[0], state)).toBe('unknown');
  });
});

describe('evaluate', () => {
  it('is pure: two calls on the same state produce identical reports', () => {
    expect(evaluate(createState())).toEqual(evaluate(createState()));
  });

  it('stamps the sentinel time so the caller owns the clock', () => {
    expect(evaluate(createState()).evaluatedAt).toBe('1970-01-01T00:00:00.000Z');
  });

  it('sorts the most severe finding first', () => {
    const base = createState();
    const report = evaluate({ ...base, internetGateways: [] });
    const rank: Readonly<Record<string, number>> = {
      critical: 0,
      high: 1,
      medium: 2,
      low: 3,
      info: 4,
      good: 5,
    };
    const ranks = report.findings.map((entry) => rank[entry.severity] ?? 9);
    expect(report.findings[0]?.severity).toBe('critical');
    expect(ranks).toEqual([...ranks].sort((a, b) => a - b));
  });

  it('writes a headline that counts the critical problems', () => {
    const base = createState();
    expect(evaluate({ ...base, internetGateways: [] }).headline).toContain('critical');
    expect(evaluate(base).headline).toContain('finding');
  });

  it('handles an empty design without throwing', () => {
    const report = evaluate({
      vpcs: [],
      subnets: [],
      routeTables: [],
      internetGateways: [],
      natGateways: [],
      instances: [],
      test: createState().test,
      selectedResourceId: null,
    });
    expect(report.findings).toHaveLength(0);
    expect(report.headline).toContain('No VPC');
    expect(report.metrics.length).toBeGreaterThan(0);
  });

  it('changes the report when a rule changes, never only the visuals', () => {
    const base = createState();
    const before = ids(collectFindings(base)).length;
    const stricter = { ...base, internetGateways: [] };
    expect(ids(collectFindings(stricter)).length).not.toBe(before);
  });
});
