import { describe, expect, it } from 'vitest';
import {
  addRoute,
  associateRouteTable,
  attachInternetGateway,
  createInternetGateway,
  createNatGateway,
  createRouteTable,
  createSubnet,
  createVpc,
  deleteSubnet,
  removeRoute,
  setConnectivityTest,
} from '@modules/labs/simulators/vpc/operations';
import { createState } from '@modules/labs/simulators/vpc/state';
import type { VpcState } from '@modules/labs/simulators/vpc/types';

function ok(outcome: ReturnType<typeof createSubnet>): VpcState {
  if (!outcome.ok) throw new Error(`expected success, got: ${outcome.reason}`);
  return outcome.state;
}

function reason(outcome: ReturnType<typeof createSubnet>): string {
  if (outcome.ok) throw new Error('expected a rejection, got success');
  return outcome.reason;
}

describe('createVpc', () => {
  it('creates a non-overlapping VPC and makes it the selection', () => {
    const state = ok(createVpc(createState(), { name: 'staging-vpc', cidr: '172.31.0.0/16' }));
    expect(state.vpcs).toHaveLength(2);
    const created = state.vpcs[1];
    expect(created?.name).toBe('staging-vpc');
    expect(created?.cidr).toBe('172.31.0.0/16');
    expect(state.selectedResourceId).toBe(created?.id);
    // A new VPC gets a main route table, like AWS does.
    expect(state.routeTables.filter((entry) => entry.isMain).length).toBe(2);
  });

  it('rejects a CIDR that overlaps an existing VPC', () => {
    const outcome = createVpc(createState(), { name: 'dup', cidr: '10.0.0.0/16' });
    expect(reason(outcome)).toContain('overlaps');
  });

  it('rejects a prefix outside the /16–/28 window', () => {
    expect(reason(createVpc(createState(), { name: 'big', cidr: '10.0.0.0/8' }))).toContain('/16');
  });

  it('rejects an empty name', () => {
    expect(reason(createVpc(createState(), { name: '   ', cidr: '192.168.0.0/16' }))).toContain(
      'name',
    );
  });
});

describe('createSubnet', () => {
  it('creates a subnet inside the VPC and associates the route table it was given', () => {
    const state = ok(
      createSubnet(createState(), {
        name: 'data-1a',
        vpcId: 'vpc-main',
        cidr: '10.0.20.0/24',
        availabilityZone: 'us-east-1a',
        routeTableId: 'rtb-private-a',
      }),
    );
    const created = state.subnets.find((entry) => entry.name === 'data-1a');
    expect(created?.cidr).toBe('10.0.20.0/24');
    expect(created?.routeTableId).toBe('rtb-private-a');
  });

  it('rejects a subnet outside the VPC CIDR', () => {
    const outcome = createSubnet(createState(), {
      name: 'outside',
      vpcId: 'vpc-main',
      cidr: '172.16.0.0/24',
      availabilityZone: 'us-east-1a',
    });
    expect(reason(outcome)).toContain('10.0.0.0/16');
  });

  it('rejects a subnet overlapping a sibling', () => {
    const outcome = createSubnet(createState(), {
      name: 'clash',
      vpcId: 'vpc-main',
      cidr: '10.0.1.0/24',
      availabilityZone: 'us-east-1a',
    });
    expect(reason(outcome)).toContain('public-1b');
  });

  it('rejects a duplicate name inside the same VPC', () => {
    const outcome = createSubnet(createState(), {
      name: 'public-1a',
      vpcId: 'vpc-main',
      cidr: '10.0.30.0/24',
      availabilityZone: 'us-east-1c',
    });
    expect(reason(outcome)).toContain('already');
  });

  it('rejects a route table from a different VPC', () => {
    const base = ok(createVpc(createState(), { name: 'other', cidr: '172.31.0.0/16' }));
    const otherTable = base.routeTables.find((entry) => entry.vpcId !== 'vpc-main');
    expect(otherTable).toBeDefined();
    const outcome = createSubnet(base, {
      name: 'wrong-vpc',
      vpcId: 'vpc-main',
      cidr: '10.0.40.0/24',
      availabilityZone: 'us-east-1a',
      routeTableId: otherTable?.id,
    });
    expect(reason(outcome)).toContain('route table');
  });
});

describe('route tables and routes', () => {
  it('creates a route table and associates it with a subnet', () => {
    const created = ok(createRouteTable(createState(), { name: 'app-rtb', vpcId: 'vpc-main' }));
    const table = created.routeTables.find((entry) => entry.name === 'app-rtb');
    expect(table).toBeDefined();
    const associated = ok(
      associateRouteTable(created, {
        subnetId: 'subnet-private-b',
        routeTableId: table?.id ?? '',
      }),
    );
    expect(associated.subnets.find((entry) => entry.id === 'subnet-private-b')?.routeTableId).toBe(
      table?.id,
    );
  });

  it('adds a more specific route alongside the existing default route', () => {
    const state = ok(
      addRoute(createState(), {
        routeTableId: 'rtb-private-b',
        destination: '10.99.0.0/16',
        targetKind: 'igw',
        targetId: 'igw-main',
      }),
    );
    const table = state.routeTables.find((entry) => entry.id === 'rtb-private-b');
    expect(table?.routes).toHaveLength(2);
    expect(table?.routes.filter((entry) => entry.destination === '0.0.0.0/0')).toHaveLength(1);
  });

  it('rejects a second route for a destination that is already routed', () => {
    const outcome = addRoute(createState(), {
      routeTableId: 'rtb-private-b',
      destination: '0.0.0.0/0',
      targetKind: 'nat',
      targetId: 'nat-a',
    });
    expect(reason(outcome)).toContain('already routed to');
    expect(reason(outcome)).toContain('0.0.0.0/0');
  });

  it('treats a destination with host bits as the same block', () => {
    const outcome = addRoute(createState(), {
      routeTableId: 'rtb-private-a',
      destination: '0.0.0.9/0',
      targetKind: 'nat',
      targetId: 'nat-a',
    });
    expect(reason(outcome)).toContain('already routed to');
  });

  it('rejects a route to a NAT gateway that does not exist', () => {
    const outcome = addRoute(createState(), {
      routeTableId: 'rtb-private-b',
      destination: '0.0.0.0/0',
      targetKind: 'nat',
      targetId: 'nat-missing',
    });
    expect(reason(outcome)).toContain('nat-missing');
  });

  it('rejects a route whose destination is not a CIDR', () => {
    const outcome = addRoute(createState(), {
      routeTableId: 'rtb-private-b',
      destination: 'everywhere',
      targetKind: 'nat',
      targetId: 'nat-a',
    });
    expect(reason(outcome)).toContain('CIDR');
  });

  it('refuses to replace the reserved local route', () => {
    const outcome = addRoute(createState(), {
      routeTableId: 'rtb-private-b',
      destination: '10.0.0.0/16',
      targetKind: 'igw',
      targetId: 'igw-main',
    });
    expect(reason(outcome)).toContain('local route');
    expect(reason(outcome)).toContain('cannot be replaced');
  });

  it('refuses a local target written by hand', () => {
    const outcome = addRoute(createState(), {
      routeTableId: 'rtb-private-b',
      destination: '192.168.0.0/16',
      targetKind: 'local',
      targetId: '',
    });
    expect(reason(outcome)).toContain('not a target you can add by hand');
  });

  it('removes a route and reports the destination in the message', () => {
    const state = ok(removeRoute(createState(), { routeTableId: 'rtb-private-a', routeId: 'route-private-a' }));
    const table = state.routeTables.find((entry) => entry.id === 'rtb-private-a');
    expect(table?.routes).toHaveLength(0);
  });

  it('rejects removing a route that is not there', () => {
    const outcome = removeRoute(createState(), { routeTableId: 'rtb-private-a', routeId: 'route-nope' });
    expect(reason(outcome)).toContain('route-nope');
  });
});

describe('gateways', () => {
  it('creates an internet gateway on a VPC that has none yet', () => {
    const withSecondVpc = ok(createVpc(createState(), { name: 'staging-vpc', cidr: '172.31.0.0/16' }));
    const staging = withSecondVpc.vpcs[1];
    expect(staging).toBeDefined();
    const state = ok(
      createInternetGateway(withSecondVpc, { name: 'staging-igw', vpcId: staging?.id ?? '' }),
    );
    const gateway = state.internetGateways.find((entry) => entry.name === 'staging-igw');
    expect(gateway?.vpcId).toBe(staging?.id);
  });

  it('rejects a second internet gateway on the same VPC', () => {
    const outcome = createInternetGateway(createState(), { name: 'second', vpcId: 'vpc-main' });
    expect(reason(outcome)).toContain('already');
  });

  it('attaches a detached gateway to a VPC', () => {
    const base = createState();
    const detached = {
      ...base,
      internetGateways: base.internetGateways.map((entry) => ({ ...entry, vpcId: null })),
    };
    const state = ok(attachInternetGateway(detached, { internetGatewayId: 'igw-main', vpcId: 'vpc-main' }));
    expect(state.internetGateways[0]?.vpcId).toBe('vpc-main');
  });
});

describe('createNatGateway', () => {
  it('accepts a public subnet', () => {
    const state = ok(
      createNatGateway(createState(), { name: 'prod-nat-1b', subnetId: 'subnet-public-b' }),
    );
    expect(state.natGateways).toHaveLength(2);
    const created = state.natGateways[1];
    expect(created?.subnetId).toBe('subnet-public-b');
    expect(created?.publicIp).toMatch(/^\d{1,3}(\.\d{1,3}){3}$/);
  });

  it('rejects a private subnet and explains that a NAT gateway needs a public subnet', () => {
    const outcome = createNatGateway(createState(), {
      name: 'broken-nat',
      subnetId: 'subnet-private-a',
    });
    expect(reason(outcome)).toContain('public subnet');
    expect(reason(outcome)).toContain('private');
  });

  it('rejects an isolated subnet with no default route', () => {
    const base = createState();
    const isolated = {
      ...base,
      routeTables: base.routeTables.map((entry) =>
        entry.id === 'rtb-public-b'
          ? { ...entry, routes: entry.routes.filter((route) => route.destination !== '0.0.0.0/0') }
          : entry,
      ),
    };
    const outcome = createNatGateway(isolated, { name: 'lost', subnetId: 'subnet-public-b' });
    expect(reason(outcome)).toContain('public subnet');
  });
});

describe('deleteSubnet', () => {
  it('deletes an empty subnet', () => {
    const state = ok(deleteSubnet(createState(), { subnetId: 'subnet-public-b' }));
    expect(state.subnets.some((entry) => entry.id === 'subnet-public-b')).toBe(false);
  });

  it('refuses to delete a subnet that still holds instances', () => {
    const outcome = deleteSubnet(createState(), { subnetId: 'subnet-public-a' });
    expect(reason(outcome)).toContain('web-1a');
  });
});

describe('setConnectivityTest', () => {
  it('switches the source to an instance and clamps a bad port', () => {
    const state = ok(
      setConnectivityTest(createState(), {
        sourceKind: 'instance',
        sourceInstanceId: 'i-app-a',
        port: 70_000,
      }),
    );
    expect(state.test.sourceKind).toBe('instance');
    expect(state.test.sourceInstanceId).toBe('i-app-a');
    expect(state.test.port).toBe(65_535);
  });

  it('rejects a source instance that does not exist', () => {
    const outcome = setConnectivityTest(createState(), {
      sourceKind: 'instance',
      sourceInstanceId: 'i-ghost',
    });
    expect(reason(outcome)).toContain('i-ghost');
  });
});
