import { describe, expect, it } from 'vitest';
import {
  evaluateInbound,
  evaluateNacl,
  evaluateOutbound,
  evaluateSgPath,
  type NetworkAcl,
  type SecurityGroup,
  type SecurityGroupRule,
} from '@simulation/net/rules';

const web: SecurityGroup = {
  id: 'sg-web',
  name: 'web-tier',
  inbound: [
    {
      id: 'r443',
      direction: 'inbound',
      protocol: 'tcp',
      fromPort: 443,
      toPort: 443,
      peer: { kind: 'cidr', value: '0.0.0.0/0' },
    },
    {
      id: 'r8080',
      direction: 'inbound',
      protocol: 'tcp',
      fromPort: 8080,
      toPort: 8090,
      peer: { kind: 'cidr', value: '10.0.0.0/16' },
    },
  ],
  outbound: [
    {
      id: 'all-egress',
      direction: 'outbound',
      protocol: 'all',
      peer: { kind: 'cidr', value: '0.0.0.0/0' },
    },
  ],
};

const db: SecurityGroup = {
  id: 'sg-db',
  name: 'db-tier',
  inbound: [
    {
      id: 'db3306',
      direction: 'inbound',
      protocol: 'tcp',
      fromPort: 3306,
      toPort: 3306,
      peer: { kind: 'security-group', value: 'sg-web' },
    },
  ],
  outbound: [],
};

const request = {
  protocol: 'tcp' as const,
  port: 443,
  sourceIp: '203.0.113.5',
  destinationIp: '10.0.1.10',
};

describe('evaluateInbound', () => {
  it('allows a packet a rule covers and names the rule', () => {
    const result = evaluateInbound(web, request);
    expect(result.outcome).toBe('allow');
    expect(result.matchedRule?.id).toBe('r443');
    expect(result.reason).toContain('TCP 443');
    expect(result.reason).toContain('0.0.0.0/0');
  });

  it('falls back to a deny-by-omission verdict with a readable reason', () => {
    const result = evaluateInbound(web, { ...request, port: 22 });
    expect(result.outcome).toBe('deny');
    expect(result.matchedRule).toBeNull();
    expect(result.reason).toBe('No inbound rule matches TCP 22 from 203.0.113.5');
  });

  it('records a skip verdict for rules that do not apply', () => {
    const result = evaluateInbound(web, request);
    expect(result.evaluations).toHaveLength(2);
    expect(result.evaluations[0]?.verdict).toBe('allow');
    expect(result.evaluations[1]?.verdict).toBe('skip');
  });

  it('matches a port inside a range', () => {
    expect(evaluateInbound(web, { ...request, port: 8085, sourceIp: '10.0.4.4' }).outcome).toBe(
      'allow',
    );
  });

  it('rejects a range packet outside the allowed CIDR', () => {
    expect(evaluateInbound(web, { ...request, port: 8085, sourceIp: '192.168.1.1' }).outcome).toBe(
      'deny',
    );
  });

  it('matches an inbound rule that references another security group', () => {
    const allowed = evaluateInbound(db, {
      protocol: 'tcp',
      port: 3306,
      sourceIp: '10.0.1.10',
      destinationIp: '10.0.2.10',
      sourceSecurityGroupIds: ['sg-web'],
    });
    expect(allowed.outcome).toBe('allow');

    const denied = evaluateInbound(db, {
      protocol: 'tcp',
      port: 3306,
      sourceIp: '10.0.1.10',
      destinationIp: '10.0.2.10',
      sourceSecurityGroupIds: ['sg-other'],
    });
    expect(denied.outcome).toBe('deny');
  });

  it('matches an all-traffic inbound rule', () => {
    const openGroup: SecurityGroup = {
      id: 'sg-open',
      name: 'open',
      inbound: [
        {
          id: 'all',
          direction: 'inbound',
          protocol: 'all',
          peer: { kind: 'cidr', value: '0.0.0.0/0' },
        },
      ],
      outbound: [],
    };
    expect(evaluateInbound(openGroup, { ...request, protocol: 'icmp' }).outcome).toBe('allow');
  });

  it('never silently passes a prefix-list reference it cannot evaluate', () => {
    const group: SecurityGroup = {
      id: 'sg-pl',
      name: 'pl',
      inbound: [
        {
          id: 'pl',
          direction: 'inbound',
          protocol: 'tcp',
          fromPort: 443,
          toPort: 443,
          peer: { kind: 'prefix-list', value: 'pl-1234' },
        },
      ],
      outbound: [],
    };
    const result = evaluateInbound(group, request);
    expect(result.outcome).toBe('deny');
    expect(result.evaluations[0]?.verdict).toBe('skip');
    expect(result.reason).toContain('prefix list');
  });
});

describe('evaluateOutbound', () => {
  it('allows egress through an all-traffic rule', () => {
    const result = evaluateOutbound(web, {
      protocol: 'tcp',
      port: 443,
      sourceIp: '10.0.1.10',
      destinationIp: '93.184.216.34',
    });
    expect(result.outcome).toBe('allow');
    expect(result.reason).toContain('0.0.0.0/0');
  });

  it('denies egress when the group has no outbound rules', () => {
    const result = evaluateOutbound(db, {
      protocol: 'tcp',
      port: 443,
      sourceIp: '10.0.2.10',
      destinationIp: '93.184.216.34',
    });
    expect(result.outcome).toBe('deny');
    expect(result.reason).toBe('No outbound rule matches TCP 443 to 93.184.216.34');
  });

  it('matches an outbound rule by port range', () => {
    const group: SecurityGroup = {
      id: 'sg-egress',
      name: 'egress',
      inbound: [],
      outbound: [
        {
          id: 'egress-https',
          direction: 'outbound',
          protocol: 'tcp',
          fromPort: 443,
          toPort: 443,
          peer: { kind: 'cidr', value: '10.0.0.0/8' },
        },
      ],
    };
    const packet = { protocol: 'tcp' as const, port: 443, sourceIp: '10.0.1.10', destinationIp: '10.9.9.9' };
    expect(evaluateOutbound(group, packet).outcome).toBe('allow');
    expect(evaluateOutbound(group, { ...packet, destinationIp: '8.8.8.8' }).outcome).toBe('deny');
  });
});

describe('evaluateSgPath', () => {
  const inboundPath = {
    packet: {
      protocol: 'tcp' as const,
      port: 3306,
      sourceIp: '203.0.113.5',
      destinationIp: '10.0.2.10',
      sourceSecurityGroupIds: ['sg-web'],
    },
    sourceGroup: web,
    destinationGroup: db,
  };

  it('walks source outbound, destination inbound and the stateful return traffic', () => {
    const trace = evaluateSgPath(inboundPath);
    expect(trace.outcome).toBe('allow');
    expect(trace.steps.length).toBe(3);
    expect(trace.steps.map((step) => step.step)).toEqual([1, 2, 3]);
    expect(trace.steps[0]?.source).toContain('web-tier');
    expect(trace.steps[1]?.source).toContain('db-tier');
    expect(trace.steps[0]?.verdict).toBe('allow');
    expect(trace.steps[1]?.verdict).toBe('allow');
    expect(trace.steps[2]?.detail).toContain('stateful');
  });

  it('stops at the destination when inbound is denied', () => {
    const trace = evaluateSgPath({
      ...inboundPath,
      packet: { ...inboundPath.packet, port: 3307 },
    });
    expect(trace.outcome).toBe('deny');
    expect(trace.steps).toHaveLength(2);
    expect(trace.steps[1]?.verdict).toBe('deny');
    expect(trace.summary).toContain('3307');
  });

  it('fails at the source when its egress denies the request', () => {
    const trace = evaluateSgPath({
      ...inboundPath,
      sourceGroup: db,
    });
    expect(trace.outcome).toBe('deny');
    expect(trace.steps).toHaveLength(1);
    expect(trace.steps[0]?.source).toContain('db-tier');
    expect(trace.steps[0]?.verdict).toBe('deny');
  });

  it('works without a source security group (traffic from the internet)', () => {
    const trace = evaluateSgPath({
      packet: { protocol: 'tcp', port: 443, sourceIp: '198.51.100.9', destinationIp: '10.0.1.10' },
      destinationGroup: web,
    });
    expect(trace.outcome).toBe('allow');
    expect(trace.steps.map((step) => step.step)).toEqual([1, 2]);
    expect(trace.steps[0]?.source).toContain('web-tier');
  });

  it('allows the response through an empty outbound list because groups are stateful', () => {
    const trace = evaluateSgPath(inboundPath);
    expect(db.outbound).toHaveLength(0);
    expect(trace.outcome).toBe('allow');
    expect(trace.steps[2]?.verdict).toBe('allow');
  });
});

describe('evaluateNacl', () => {
  const acl: NetworkAcl = {
    id: 'acl-main',
    name: 'main',
    inbound: [
      { ruleNumber: 90, action: 'deny', protocol: 'tcp', fromPort: 22, toPort: 22, cidr: '0.0.0.0/0' },
      { ruleNumber: 100, action: 'allow', protocol: 'all', cidr: '0.0.0.0/0' },
    ],
    outbound: [{ ruleNumber: 100, action: 'allow', protocol: 'all', cidr: '0.0.0.0/0' }],
  };

  it('lets the lowest matching rule number decide', () => {
    const denied = evaluateNacl(acl, 'inbound', {
      protocol: 'tcp',
      port: 22,
      sourceIp: '203.0.113.5',
      destinationIp: '10.0.1.10',
    });
    expect(denied.outcome).toBe('deny');
    expect(denied.matchedRule?.ruleNumber).toBe(90);

    const allowed = evaluateNacl(acl, 'inbound', {
      protocol: 'tcp',
      port: 443,
      sourceIp: '203.0.113.5',
      destinationIp: '10.0.1.10',
    });
    expect(allowed.outcome).toBe('allow');
    expect(allowed.matchedRule?.ruleNumber).toBe(100);
  });

  it('denies by default when nothing matches', () => {
    const empty: NetworkAcl = { id: 'acl-empty', name: 'empty', inbound: [], outbound: [] };
    const result = evaluateNacl(empty, 'inbound', {
      protocol: 'tcp',
      port: 443,
      sourceIp: '203.0.113.5',
      destinationIp: '10.0.1.10',
    });
    expect(result.outcome).toBe('deny');
    // Names the mechanism without claiming every ACL denies by default: the
    // VPC's default ACL ships allow-all, so the reason is about this ACL.
    expect(result.reason).toContain('catch-all');
    expect(result.reason).toContain('*');
  });

  it('explains that a NACL is stateless', () => {
    const result = evaluateNacl(acl, 'outbound', {
      protocol: 'tcp',
      port: 40_000,
      sourceIp: '10.0.1.10',
      destinationIp: '203.0.113.5',
    });
    expect(result.outcome).toBe('allow');
    expect(result.stateless).toBe(true);
  });
});

describe('rule shape', () => {
  it('accepts rules without an id', () => {
    const rule: SecurityGroupRule = {
      direction: 'inbound',
      protocol: 'tcp',
      fromPort: 80,
      toPort: 80,
      peer: { kind: 'cidr', value: '0.0.0.0/0' },
    };
    const group: SecurityGroup = { id: 'sg-x', name: 'x', inbound: [rule], outbound: [] };
    expect(evaluateInbound(group, { ...request, port: 80 }).outcome).toBe('allow');
  });
});
