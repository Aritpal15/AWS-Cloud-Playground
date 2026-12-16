import { describe, expect, it } from 'vitest';
import { INTERNET_TEST_PEER, simulateConnection } from '@modules/labs/simulators/vpc/evaluate';
import { createState } from '@modules/labs/simulators/vpc/state';
import type { VpcState } from '@modules/labs/simulators/vpc/types';

const sources = (state: VpcState): string[] =>
  simulateConnection(state).steps.map((entry) => entry.source);

function withoutRoute(state: VpcState, tableId: string): VpcState {
  return {
    ...state,
    routeTables: state.routeTables.map((entry) =>
      entry.id === tableId
        ? { ...entry, routes: entry.routes.filter((route) => route.destination !== '0.0.0.0/0') }
        : entry,
    ),
  };
}

describe('internet → instance', () => {
  it('allows HTTPS to the seeded web instance and numbers every hop', () => {
    const trace = simulateConnection(createState());
    expect(trace.outcome).toBe('allow');
    expect(trace.summary).toContain('web-1a');
    expect(trace.steps.map((entry) => entry.step)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(trace.steps.every((entry) => entry.detail.length > 20)).toBe(true);
  });

  it('walks source → gateway → association → route → exposure → address → group → response', () => {
    const order = sources(createState());
    expect(order[0]).toContain('Source');
    expect(order[1]).toContain('Internet gateway');
    expect(order[2]).toContain('Subnet association');
    expect(order[3]).toContain('Route lookup');
    expect(order[4]).toContain('Subnet exposure');
    expect(order[5]).toContain('Public IPv4');
    expect(order[6]).toContain('Security group inbound');
    expect(order[7]).toContain('Response path');
  });

  it('explains the stateful return path instead of requiring an inbound rule for it', () => {
    const trace = simulateConnection(createState());
    const response = trace.steps.find((entry) => entry.source.includes('Response path'));
    expect(response?.verdict).toBe('allow');
    expect(response?.detail).toContain('stateful');
    expect(response?.detail).toContain(INTERNET_TEST_PEER);
  });

  it('denies at the internet gateway when the VPC has none', () => {
    const state = { ...createState(), internetGateways: [] };
    const trace = simulateConnection(state);
    expect(trace.outcome).toBe('deny');
    const gateway = trace.steps.find((entry) => entry.source.includes('Internet gateway'));
    expect(gateway?.verdict).toBe('deny');
    expect(gateway?.detail).toContain('No internet gateway');
    expect(trace.steps).toHaveLength(2);
  });

  it('denies a destination in a private subnet at the subnet exposure step', () => {
    const base = createState();
    const state: VpcState = {
      ...base,
      test: { ...base.test, destinationInstanceId: 'i-app-a', port: 8080 },
    };
    const trace = simulateConnection(state);
    expect(trace.outcome).toBe('deny');
    const exposure = trace.steps.find((entry) => entry.source.includes('Subnet exposure'));
    expect(exposure?.verdict).toBe('deny');
    expect(exposure?.detail).toContain('private');
    expect(sources(state).some((entry) => entry.includes('Security group'))).toBe(false);
  });

  it('denies a port no inbound rule admits, naming the security group', () => {
    const base = createState();
    const state: VpcState = { ...base, test: { ...base.test, port: 80 } };
    const trace = simulateConnection(state);
    expect(trace.outcome).toBe('deny');
    const group = trace.steps.find((entry) => entry.source.includes('Security group inbound'));
    expect(group?.verdict).toBe('deny');
    expect(group?.detail).toContain('web-sg');
    expect(trace.summary).toContain('web-sg');
  });

  it('denies ICMP because the seeded rules are TCP only', () => {
    const base = createState();
    const state: VpcState = { ...base, test: { ...base.test, protocol: 'icmp', port: 0 } };
    const trace = simulateConnection(state);
    expect(trace.outcome).toBe('deny');
    expect(trace.summary).toContain('web-sg');
  });

  it('denies when the instance has no public IPv4 address even in a public subnet', () => {
    const base = createState();
    const state: VpcState = {
      ...base,
      instances: base.instances.map((entry) =>
        entry.id === 'i-web-a' ? { ...entry, publicIp: null } : entry,
      ),
    };
    const trace = simulateConnection(state);
    expect(trace.outcome).toBe('deny');
    const address = trace.steps.find((entry) => entry.source.includes('Public IPv4'));
    expect(address?.verdict).toBe('deny');
    expect(address?.detail).toContain('no public IPv4');
  });
});

describe('instance → internet', () => {
  const egressTest = (state: VpcState): VpcState => ({
    ...state,
    test: {
      ...state.test,
      sourceKind: 'instance',
      sourceInstanceId: 'i-app-a',
      destinationKind: 'internet',
      destinationInstanceId: null,
    },
  });

  it('allows egress from a private subnet through the NAT gateway', () => {
    const trace = simulateConnection(egressTest(createState()));
    expect(trace.outcome).toBe('allow');
    const order = trace.steps.map((entry) => entry.source);
    expect(order[1]).toContain('Subnet association');
    expect(order[2]).toContain('Route lookup');
    expect(order[3]).toContain('NAT gateway');
    expect(order[4]).toContain('Security group outbound');
    expect(order[5]).toContain('Response path');
    expect(trace.summary).toContain('app-1a');
  });

  it('explains that a NAT gateway translates the private address', () => {
    const trace = simulateConnection(egressTest(createState()));
    const nat = trace.steps.find((entry) => entry.source.includes('NAT gateway'));
    expect(nat?.verdict).toBe('allow');
    expect(nat?.detail).toContain('203.0.113.10');
    expect(nat?.detail).toContain('internet gateway');
  });

  it('denies when the private subnet has no default route at all', () => {
    const trace = simulateConnection(egressTest(withoutRoute(createState(), 'rtb-private-a')));
    expect(trace.outcome).toBe('deny');
    const lookup = trace.steps.find((entry) => entry.source.includes('Route lookup'));
    expect(lookup?.verdict).toBe('deny');
    expect(lookup?.detail).toContain('0.0.0.0/0');
    expect(trace.summary).toContain('NAT gateway');
  });

  it('denies a NAT gateway that lives in a private subnet', () => {
    const base = createState();
    const state: VpcState = {
      ...base,
      natGateways: base.natGateways.map((entry) => ({ ...entry, subnetId: 'subnet-private-a' })),
    };
    const trace = simulateConnection(egressTest(state));
    expect(trace.outcome).toBe('deny');
    const nat = trace.steps.find((entry) => entry.source.includes('NAT gateway'));
    expect(nat?.verdict).toBe('deny');
    expect(nat?.detail).toContain('public');
    expect(trace.summary).toContain('NAT gateway');
  });

  it('denies when the default route points at an internet gateway but the instance has no public address', () => {
    const base = createState();
    const state: VpcState = {
      ...base,
      routeTables: base.routeTables.map((entry) =>
        entry.id === 'rtb-private-a'
          ? {
              ...entry,
              routes: entry.routes.map((route) => ({
                ...route,
                target: { kind: 'igw' as const, id: 'igw-main' },
              })),
            }
          : entry,
      ),
    };
    const trace = simulateConnection(egressTest(state));
    expect(trace.outcome).toBe('deny');
    const gateway = trace.steps.find((entry) => entry.source.includes('Internet gateway'));
    expect(gateway?.verdict).toBe('deny');
    expect(gateway?.detail).toContain('public IPv4');
  });

  it('allows egress from the public subnet instance straight through the internet gateway', () => {
    const state = egressTest(createState());
    const trace = simulateConnection({
      ...state,
      test: { ...state.test, sourceInstanceId: 'i-web-a' },
    });
    expect(trace.outcome).toBe('allow');
    const gateway = trace.steps.find((entry) => entry.source.includes('Internet gateway'));
    expect(gateway?.verdict).toBe('allow');
    expect(gateway?.detail).toContain('203.0.113.24');
  });
});

describe('instance → instance', () => {
  const internal = (): VpcState => {
    const base = createState();
    return {
      ...base,
      test: {
        sourceKind: 'instance',
        sourceInstanceId: 'i-web-a',
        destinationKind: 'instance',
        destinationInstanceId: 'i-app-a',
        protocol: 'tcp',
        port: 8080,
      },
    };
  };

  it('allows traffic between subnets over the local route with no gateway hop', () => {
    const trace = simulateConnection(internal());
    expect(trace.outcome).toBe('allow');
    const hop = trace.steps.find((entry) => entry.source.includes('Gateway hop'));
    expect(hop?.verdict).toBe('skip');
    expect(hop?.detail).toContain('no gateway');
    const route = trace.steps.find((entry) => entry.source.includes('Route lookup'));
    expect(route?.source).toContain('local');
  });

  it('checks the destination group inbound rules and denies a port it does not admit', () => {
    const state = internal();
    const trace = simulateConnection({ ...state, test: { ...state.test, port: 9090 } });
    expect(trace.outcome).toBe('deny');
    const group = trace.steps.find((entry) => entry.source.includes('Security group inbound'));
    expect(group?.verdict).toBe('deny');
    expect(group?.detail).toContain('app-sg');
  });
});

describe('invalid tests', () => {
  it('returns a readable error when the destination instance is gone', () => {
    const base = createState();
    const trace = simulateConnection({
      ...base,
      test: { ...base.test, destinationInstanceId: 'i-gone' },
    });
    expect(trace.outcome).toBe('deny');
    expect(trace.steps[0]?.verdict).toBe('error');
  });

  it('rejects internet → internet as meaningless', () => {
    const base = createState();
    const trace = simulateConnection({
      ...base,
      test: { ...base.test, destinationKind: 'internet', destinationInstanceId: null },
    });
    expect(trace.outcome).toBe('deny');
    expect(trace.steps[0]?.verdict).toBe('error');
  });

  it('never throws for a malformed but migrated state', () => {
    const empty: VpcState = {
      vpcs: [],
      subnets: [],
      routeTables: [],
      internetGateways: [],
      natGateways: [],
      instances: [],
      test: createState().test,
      selectedResourceId: null,
    };
    expect(() => simulateConnection(empty)).not.toThrow();
    expect(simulateConnection(empty).outcome).toBe('deny');
  });
});
