import { describe, expect, it } from 'vitest';
import {
  checkRouteDestination,
  evaluateInboundFromInternet,
  evaluateOutboundToInternet,
  findRouteConflict,
  isPublicSubnet,
  resolveRoute,
  resolveRouteInTable,
  routeTargetLabel,
  subnetEgressKind,
  type RouteEntry,
  type RouteTable,
  type SubnetRef,
} from '@simulation/net/routes';
import type { NetworkAcl, SecurityGroup } from '@simulation/net/rules';

const local: RouteEntry = { destination: '10.0.0.0/16', target: { kind: 'local' } };
const internet: RouteEntry = { destination: '0.0.0.0/0', target: { kind: 'igw', id: 'igw-0a1b' } };
const nat: RouteEntry = { destination: '0.0.0.0/0', target: { kind: 'nat', id: 'nat-0c3d' } };
const peer: RouteEntry = {
  destination: '10.1.0.0/16',
  target: { kind: 'peering', id: 'pcx-9999' },
};
const subnetRoute: RouteEntry = {
  destination: '10.0.1.0/24',
  target: { kind: 'network-interface', id: 'eni-1' },
};

const publicTable: RouteTable = {
  id: 'rtb-public',
  name: 'public',
  vpcCidr: '10.0.0.0/16',
  routes: [local, internet],
  associatedSubnetIds: ['subnet-public'],
};

const privateTable: RouteTable = {
  id: 'rtb-private',
  name: 'private',
  vpcCidr: '10.0.0.0/16',
  routes: [local, nat],
  associatedSubnetIds: ['subnet-private'],
};

const publicSubnet: SubnetRef = { id: 'subnet-public', name: 'public-a', cidr: '10.0.1.0/24' };
const privateSubnet: SubnetRef = { id: 'subnet-private', name: 'private-a', cidr: '10.0.2.0/24' };

const webGroup: SecurityGroup = {
  id: 'sg-web',
  name: 'web-tier',
  inbound: [
    {
      direction: 'inbound',
      protocol: 'tcp',
      fromPort: 443,
      toPort: 443,
      peer: { kind: 'cidr', value: '0.0.0.0/0' },
    },
  ],
  outbound: [{ direction: 'outbound', protocol: 'all', peer: { kind: 'cidr', value: '0.0.0.0/0' } }],
};

const openAcl: NetworkAcl = {
  id: 'acl-main',
  name: 'main',
  inbound: [{ ruleNumber: 100, action: 'allow', protocol: 'all', cidr: '0.0.0.0/0' }],
  outbound: [{ ruleNumber: 100, action: 'allow', protocol: 'all', cidr: '0.0.0.0/0' }],
};

describe('resolveRoute', () => {
  it('picks the longest matching prefix', () => {
    const routes = [internet, local, subnetRoute];
    expect(resolveRoute(routes, '10.0.1.5').entry?.target.id).toBe('eni-1');
    expect(resolveRoute(routes, '10.0.2.5').entry?.target.kind).toBe('local');
    expect(resolveRoute(routes, '8.8.8.8').entry?.target.kind).toBe('igw');
  });

  it('prefers the local route when two routes share a prefix length', () => {
    const clash: RouteEntry = { destination: '10.0.0.0/16', target: { kind: 'peering', id: 'pcx-1' } };
    const match = resolveRoute([clash, local], '10.0.0.7');
    expect(match.entry?.target.kind).toBe('local');
    expect(match.matchType).toBe('local');
    expect(match.reason).toContain('local');
  });

  it('reports no match with a readable reason', () => {
    const match = resolveRoute([peer], '8.8.8.8');
    expect(match.entry).toBeNull();
    expect(match.matchType).toBe('none');
    expect(match.prefix).toBeNull();
    expect(match.reason).toBe('No route matches 8.8.8.8, so the packet is dropped');
  });

  it('explains which routes lost', () => {
    const match = resolveRoute([internet, local], '10.0.0.1');
    expect(match.matchType).toBe('local');
    expect(match.considered).toHaveLength(2);
    expect(match.considered.filter((candidate) => candidate.matched)).toHaveLength(2);
    expect(match.entry?.target.kind).toBe('local');
  });

  it('ignores blackholed routes as the winner', () => {
    const blackhole: RouteEntry = {
      destination: '0.0.0.0/0',
      target: { kind: 'igw', id: 'igw-dead' },
      status: 'blackhole',
    };
    const match = resolveRoute([blackhole], '8.8.8.8');
    expect(match.entry).toBeNull();
    expect(match.reason).toContain('blackhole');
  });

  it('rejects an invalid destination address without throwing', () => {
    const match = resolveRoute([internet], 'not-an-ip');
    expect(match.entry).toBeNull();
    expect(match.matchType).toBe('none');
  });

  it('works from a table directly', () => {
    expect(resolveRouteInTable(publicTable, '8.8.8.8').entry?.target.kind).toBe('igw');
  });
});

describe('routeTargetLabel', () => {
  it('names the target the way the console does', () => {
    expect(routeTargetLabel({ kind: 'igw', id: 'igw-0a1b' })).toBe('internet gateway igw-0a1b');
    expect(routeTargetLabel({ kind: 'nat', id: 'nat-1' })).toBe('NAT gateway nat-1');
    expect(routeTargetLabel({ kind: 'local' })).toBe('local');
    expect(routeTargetLabel({ kind: 'peering', id: 'pcx-1' })).toBe('VPC peering pcx-1');
    expect(routeTargetLabel({ kind: 'vpc-endpoint', id: 'vpce-1' })).toBe('VPC endpoint vpce-1');
    expect(routeTargetLabel({ kind: 'transit-gateway', id: 'tgw-1' })).toBe(
      'transit gateway tgw-1',
    );
    expect(routeTargetLabel({ kind: 'egress-only-igw', id: 'eigw-1' })).toBe(
      'egress-only internet gateway eigw-1',
    );
    expect(routeTargetLabel({ kind: 'blackhole' })).toBe('blackhole');
  });
});

describe('isPublicSubnet / subnetEgressKind', () => {
  it('calls a subnet public only when the default route is an IGW', () => {
    expect(isPublicSubnet(publicTable)).toBe(true);
    expect(isPublicSubnet(privateTable)).toBe(false);
    expect(isPublicSubnet([local])).toBe(false);
  });

  it('does not treat a blackholed IGW route as public', () => {
    const broken: RouteTable = {
      ...publicTable,
      routes: [local, { ...internet, status: 'blackhole' }],
    };
    expect(isPublicSubnet(broken)).toBe(false);
    expect(subnetEgressKind(broken)).toBe('none');
  });

  it('reports the egress kind', () => {
    expect(subnetEgressKind(publicTable)).toBe('igw');
    expect(subnetEgressKind(privateTable)).toBe('nat');
    expect(subnetEgressKind([local, peer])).toBe('none');
    expect(subnetEgressKind([local, { ...peer, destination: '0.0.0.0/0' }])).toBe('peering');
  });
});

describe('evaluateInboundFromInternet', () => {
  const base = {
    routeTable: publicTable,
    subnet: publicSubnet,
    sourceIp: '198.51.100.9',
    destinationIp: '10.0.1.10',
    protocol: 'tcp' as const,
    port: 443,
  };

  it('names every hop in order when the packet gets through', () => {
    const trace = evaluateInboundFromInternet({
      ...base,
      securityGroups: [webGroup],
      networkAcl: openAcl,
    });
    expect(trace.outcome).toBe('allow');
    expect(trace.steps.map((step) => step.step)).toEqual([1, 2, 3, 4]);
    // Subnet boundary before the interface, delivery last.
    expect(trace.steps[0]?.source).toContain('public');
    expect(trace.steps[0]?.source).toContain('return path');
    expect(trace.steps[1]?.source).toContain('Network ACL');
    expect(trace.steps[2]?.source).toContain('web-tier');
    expect(trace.steps[3]?.source).toContain('Delivered');
    // The gateway is the entry hop and is named where its decision lives: the
    // return-path lookup and the delivery confirmation.
    expect(trace.steps[0]?.detail).toContain('igw-0a1b');
    expect(trace.steps[3]?.detail).toContain('igw-0a1b');
    expect(trace.steps.every((step) => step.verdict === 'allow')).toBe(true);
  });

  it('denies a private subnet at the return-path lookup', () => {
    const trace = evaluateInboundFromInternet({
      ...base,
      routeTable: privateTable,
      subnet: privateSubnet,
      securityGroups: [webGroup],
    });
    expect(trace.outcome).toBe('deny');
    expect(trace.steps).toHaveLength(1);
    expect(trace.steps[0]?.verdict).toBe('deny');
    expect(trace.steps[0]?.detail).toContain('private');
    expect(trace.steps[0]?.detail).toContain('return-path check');
    expect(trace.summary).toContain('NAT gateway nat-0c3d');
  });

  it('denies when the subnet uses a different route table', () => {
    const trace = evaluateInboundFromInternet({
      ...base,
      subnet: { id: 'subnet-other', name: 'other', cidr: '10.0.9.0/24' },
      securityGroups: [webGroup],
    });
    expect(trace.outcome).toBe('deny');
    expect(trace.steps[0]?.verdict).toBe('deny');
    expect(trace.steps[0]?.detail).toContain('associated');
  });

  it('stops at the security group that refuses the port', () => {
    const trace = evaluateInboundFromInternet({
      ...base,
      port: 22,
      securityGroups: [webGroup],
      networkAcl: openAcl,
    });
    expect(trace.outcome).toBe('deny');
    expect(trace.steps).toHaveLength(3);
    expect(trace.steps[2]?.verdict).toBe('deny');
    expect(trace.summary).toContain('TCP 22');
  });

  it('stops at the network ACL before the security group is reached', () => {
    const restrictive: NetworkAcl = {
      ...openAcl,
      inbound: [{ ruleNumber: 100, action: 'deny', protocol: 'all', cidr: '0.0.0.0/0' }],
    };
    const trace = evaluateInboundFromInternet({
      ...base,
      securityGroups: [webGroup],
      networkAcl: restrictive,
    });
    expect(trace.outcome).toBe('deny');
    expect(trace.steps).toHaveLength(2);
    expect(trace.steps[1]?.verdict).toBe('deny');
    expect(trace.steps[1]?.detail).toContain('Rule 100');
  });

  it('checks every security group the instance belongs to', () => {
    const closed: SecurityGroup = { ...webGroup, id: 'sg-db', name: 'db-tier', inbound: [] };
    const trace = evaluateInboundFromInternet({
      ...base,
      securityGroups: [webGroup, closed],
    });
    expect(trace.outcome).toBe('deny');
    expect(trace.steps).toHaveLength(3);
    expect(trace.steps[1]?.verdict).toBe('allow');
    expect(trace.steps[2]?.source).toContain('db-tier');
  });

  it('denies when no route table entry reaches the internet', () => {
    const isolated: RouteTable = { ...publicTable, routes: [local] };
    const trace = evaluateInboundFromInternet({
      ...base,
      routeTable: isolated,
      securityGroups: [webGroup],
    });
    expect(trace.outcome).toBe('deny');
    expect(trace.steps).toHaveLength(1);
    expect(trace.steps[0]?.detail).toContain('0.0.0.0/0');
  });
});

describe('evaluateOutboundToInternet', () => {
  const base = {
    routeTable: publicTable,
    subnet: publicSubnet,
    sourceIp: '10.0.1.10',
    destinationIp: '93.184.216.34',
    protocol: 'tcp' as const,
    port: 443,
  };

  it('walks the route lookup, the interface filter, the subnet filter and the gateway', () => {
    const trace = evaluateOutboundToInternet({
      ...base,
      securityGroups: [webGroup],
      networkAcl: openAcl,
    });
    expect(trace.outcome).toBe('allow');
    expect(trace.steps.map((step) => step.step)).toEqual([1, 2, 3, 4]);
    expect(trace.steps[0]?.detail).toContain('igw-0a1b');
    expect(trace.steps[1]?.source).toContain('web-tier');
    expect(trace.steps[2]?.source).toContain('Network ACL');
    expect(trace.steps[3]?.source).toContain('Internet gateway');
  });

  it('allows egress through a NAT gateway but warns that inbound is impossible', () => {
    const trace = evaluateOutboundToInternet({
      ...base,
      routeTable: privateTable,
      subnet: privateSubnet,
      securityGroups: [webGroup],
    });
    expect(trace.outcome).toBe('allow');
    expect(trace.steps[2]?.detail).toContain('NAT gateway');
    expect(trace.summary).toContain('cannot start a connection');
  });

  it('denies when there is no default route', () => {
    const trace = evaluateOutboundToInternet({
      ...base,
      routeTable: { ...publicTable, routes: [local] },
      securityGroups: [webGroup],
    });
    expect(trace.outcome).toBe('deny');
    expect(trace.steps).toHaveLength(1);
    expect(trace.summary).toContain('no route');
  });

  it('denies when the default route points at something that is not the internet', () => {
    const peeringTable: RouteTable = {
      ...publicTable,
      routes: [local, { ...peer, destination: '0.0.0.0/0' }],
    };
    const trace = evaluateOutboundToInternet({
      ...base,
      routeTable: peeringTable,
      securityGroups: [webGroup],
    });
    expect(trace.outcome).toBe('deny');
    expect(trace.steps).toHaveLength(1);
    expect(trace.steps[0]?.detail).toContain('VPC peering pcx-9999');
  });

  it('stops at a security group with no matching egress rule', () => {
    const noEgress: SecurityGroup = { ...webGroup, outbound: [] };
    const trace = evaluateOutboundToInternet({
      ...base,
      securityGroups: [noEgress],
    });
    expect(trace.outcome).toBe('deny');
    expect(trace.steps).toHaveLength(2);
    expect(trace.steps[1]?.verdict).toBe('deny');
  });

  it('stops at the network ACL', () => {
    const restrictive: NetworkAcl = {
      ...openAcl,
      outbound: [],
    };
    const trace = evaluateOutboundToInternet({
      ...base,
      securityGroups: [webGroup],
      networkAcl: restrictive,
    });
    expect(trace.outcome).toBe('deny');
    expect(trace.steps).toHaveLength(3);
    expect(trace.steps[2]?.detail).toContain('catch-all');
  });
});

describe('checkRouteDestination', () => {
  it('accepts a destination the table does not use', () => {
    expect(checkRouteDestination(publicTable.routes, '192.168.0.0/16')).toEqual({ ok: true });
  });

  it('refuses a second route with the same destination, naming the existing target', () => {
    const result = checkRouteDestination(publicTable.routes, '0.0.0.0/0');
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.reason).toBe(
      '0.0.0.0/0 is already routed to internet gateway igw-0a1b; a route table keeps one static route per destination',
    );
  });

  it('compares destinations as canonical blocks', () => {
    const result = checkRouteDestination(publicTable.routes, '10.0.0.9/16');
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.reason).toContain('10.0.0.0/16 is already routed to');
  });

  it('refuses to replace the local route of the VPC', () => {
    const result = checkRouteDestination([], '10.0.0.0/16', { vpcCidr: '10.0.0.0/16' });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.reason).toContain('local route');
  });

  it('reports an unparseable destination instead of silently accepting it', () => {
    const result = checkRouteDestination([], 'not-a-cidr');
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.reason).toContain('not a valid CIDR');
  });

  it('finds the conflicting entry', () => {
    expect(findRouteConflict(publicTable.routes, '0.0.0.0/0')?.target.id).toBe('igw-0a1b');
    expect(findRouteConflict(publicTable.routes, '172.16.0.0/12')).toBeNull();
  });
});
