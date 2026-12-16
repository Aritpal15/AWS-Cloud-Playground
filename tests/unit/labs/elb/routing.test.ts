import { describe, expect, it } from 'vitest';
import { createState, migrate } from '@modules/labs/simulators/elb/state';
import { evaluateListenerRouting, matchHost, matchPath } from '@modules/labs/simulators/elb/routing';
import { distributeTraffic } from '@modules/labs/simulators/elb/traffic';
import { evaluate } from '@modules/labs/simulators/elb/evaluate';
import {
  addListener,
  createLoadBalancer,
  registerTarget,
  updateHealthCheck,
  updateLoadBalancer,
  updateTargetGroup,
} from '@modules/labs/simulators/elb/operations';
import type { ElbState } from '@modules/labs/simulators/elb/types';

const ALB = 'lb-app';

function groupOf(state: ElbState, name: string) {
  const found = state.targetGroups.find((entry) => entry.name === name);
  if (!found) throw new Error(`missing target group ${name}`);
  return found;
}

describe('listener rules', () => {
  it('matches path patterns with a trailing wildcard', () => {
    expect(matchPath('/api/*', '/api/users')).toBe(true);
    expect(matchPath('/api/*', '/api/')).toBe(true);
    expect(matchPath('/api/*', '/apix/users')).toBe(false);
    expect(matchPath('/*', '/anything')).toBe(true);
    expect(matchPath('/api/us?r', '/api/user')).toBe(true);
    expect(matchPath('/api/us?r', '/api/uscr')).toBe(true);
    expect(matchPath('/api/us?r', '/api/usr')).toBe(false);
  });

  it('matches hosts exactly and with wildcards', () => {
    expect(matchHost('app.example.com', 'app.example.com')).toBe(true);
    expect(matchHost('app.example.com', 'api.example.com')).toBe(false);
    expect(matchHost('*.example.com', 'app.example.com')).toBe(true);
    expect(matchHost('*.example.com', 'example.com')).toBe(false);
  });

  it('routes a sample request by path to the api target group', () => {
    const state = createState();
    const result = evaluateListenerRouting(state, ALB, { host: 'app.example.com', path: '/api/users', port: 80 });
    expect(result).not.toBeNull();
    expect(result?.targetGroupName).toBe('api');
    expect(result?.matchedRuleId).not.toBeNull();
    expect(result?.trace.outcome).toBe('allow');
    expect(result?.trace.steps.some((step) => step.detail.includes('/api/*'))).toBe(true);
  });

  it('falls back to the default action when no rule matches', () => {
    const state = createState();
    const result = evaluateListenerRouting(state, ALB, { host: 'app.example.com', path: '/cart', port: 80 });
    expect(result?.targetGroupName).toBe('web');
    expect(result?.matchedRuleId).toBeNull();
    expect(result?.trace.summary).toMatch(/default action/i);
  });

  it('routes by host pattern on the HTTPS listener', () => {
    const state = createState();
    const result = evaluateListenerRouting(state, ALB, { host: 'api.example.com', path: '/v1/orders', port: 443 });
    expect(result?.targetGroupName).toBe('api');
    expect(result?.trace.summary).toMatch(/api\.example\.com/);
  });

  it('reports an error when no listener listens on the request port', () => {
    const state = createState();
    const result = evaluateListenerRouting(state, ALB, { host: 'app.example.com', path: '/', port: 8080 });
    expect(result).toBeNull();
  });
});

describe('traffic distribution', () => {
  it('splits only across healthy targets and never sends traffic to an unhealthy one', () => {
    const state = createState();
    const web = groupOf(state, 'web');
    const split = distributeTraffic(state, web, 100);
    const healthy = split.perTarget.filter((entry) => entry.healthy);
    const unhealthy = split.perTarget.filter((entry) => !entry.healthy);
    expect(healthy.length).toBe(1);
    expect(healthy[0]?.requests).toBe(100);
    expect(unhealthy.every((entry) => entry.requests === 0)).toBe(true);
  });

  it('divides evenly with the remainder going to the first targets round robin', () => {
    const state = createState();
    const web = groupOf(state, 'web');
    // Make all three targets healthy by relaxing the health check and adding the SG rule.
    const relaxed: ElbState = {
      ...state,
      targetGroups: state.targetGroups.map((entry) =>
        entry.id === web.id
          ? {
              ...entry,
              healthCheck: { ...entry.healthCheck, successCodes: '200-599' },
              targets: entry.targets.map((target) => ({ ...target, respondsWith: 200 })),
            }
          : entry,
      ),
      securityGroups: state.securityGroups.map((sg) => ({
        ...sg,
        inbound:
          sg.name === 'web-broken'
            ? [...sg.inbound, { id: 'r-hc', protocol: 'tcp', fromPort: 80, toPort: 80, sourceKind: 'security-group', source: 'sg-alb' }]
            : sg.inbound,
      })),
    };
    const split = distributeTraffic(relaxed, groupOf(relaxed, 'web'), 100);
    expect(split.healthyTargets).toBe(3);
    expect(split.perTarget.map((entry) => entry.requests)).toEqual([34, 33, 33]);
    expect(split.perTarget.reduce((total, entry) => total + entry.requests, 0)).toBe(100);
  });

  it('splits per AZ when cross-zone load balancing is off', () => {
    const state = createState();
    const web = groupOf(state, 'web');
    const relaxed: ElbState = {
      ...state,
      loadBalancers: state.loadBalancers.map((lb) => ({ ...lb, crossZoneEnabled: false })),
      targetGroups: state.targetGroups.map((entry) =>
        entry.id === web.id
          ? {
              ...entry,
              healthCheck: { ...entry.healthCheck, successCodes: '200-599' },
              targets: entry.targets.map((target) => ({ ...target, respondsWith: 200 })),
            }
          : entry,
      ),
      securityGroups: state.securityGroups.map((sg) => ({
        ...sg,
        inbound:
          sg.name === 'web-broken'
            ? [...sg.inbound, { id: 'r-hc', protocol: 'tcp', fromPort: 80, toPort: 80, sourceKind: 'security-group', source: 'sg-alb' }]
            : sg.inbound,
      })),
    };
    const split = distributeTraffic(relaxed, groupOf(relaxed, 'web'), 100);
    // Target group spans us-east-1a (1 target) and us-east-1b (2 targets).
    expect(split.perTarget.map((entry) => entry.requests)).toEqual([50, 25, 25]);
  });
});

describe('load balancer rules', () => {
  it('refuses an Application Load Balancer with fewer than two availability zones', () => {
    const state = createState();
    const result = createLoadBalancer(state, {
      name: 'single-az',
      type: 'application',
      scheme: 'internet-facing',
      subnetIds: ['subnet-public-1a'],
    });
    expect(result.ok).toBe(false);
    expect(result.record.status).toBe('rejected');
    expect(result.problems[0]).toMatch(/two availability zones/i);
  });

  it('allows a Network Load Balancer on one subnet', () => {
    const state = createState();
    const result = createLoadBalancer(state, {
      name: 'nlb-one',
      type: 'network',
      scheme: 'internal',
      subnetIds: ['subnet-public-1a'],
    });
    expect(result.ok).toBe(true);
    expect(result.state.loadBalancers.map((lb) => lb.name)).toContain('nlb-one');
  });

  it('refuses a TCP listener on an Application Load Balancer', () => {
    const state = createState();
    const result = addListener(state, ALB, { protocol: 'TCP', port: 9000 });
    expect(result.ok).toBe(false);
    expect(result.problems[0]).toMatch(/HTTP or HTTPS/i);

    const nlb = createLoadBalancer(state, {
      name: 'nlb-tcp',
      type: 'network',
      scheme: 'internal',
      subnetIds: ['subnet-public-1a'],
    });
    const nlbId = nlb.state.loadBalancers.find((lb) => lb.name === 'nlb-tcp')?.id ?? '';
    expect(addListener(nlb.state, nlbId, { protocol: 'TCP', port: 9000 }).ok).toBe(true);
  });

  it('refuses to drop an ALB back to a single subnet', () => {
    const state = createState();
    const result = updateLoadBalancer(state, ALB, { subnetIds: ['subnet-public-1a'] });
    expect(result.ok).toBe(false);
    expect(result.problems[0]).toMatch(/two availability zones/i);
  });

  it('rejects a health check with a threshold of zero', () => {
    const state = createState();
    const web = groupOf(state, 'web');
    const result = updateHealthCheck(state, web.id, { healthyThresholdCount: 0 });
    expect(result.ok).toBe(false);
    expect(result.problems[0]).toMatch(/threshold/i);
  });

  it('rejects registering a duplicate target', () => {
    const state = createState();
    const web = groupOf(state, 'web');
    const existing = web.targets[0];
    const result = registerTarget(state, web.id, {
      instanceId: existing?.instanceId ?? '',
      port: web.port,
      respondsWith: 200,
    });
    expect(result.ok).toBe(false);
    expect(result.problems[0]).toMatch(/already registered/i);
  });

  it('validates the deregistration delay range', () => {
    const state = createState();
    const api = groupOf(state, 'api');
    expect(updateTargetGroup(state, api.id, { deregistrationDelaySeconds: 4000 }).ok).toBe(false);
    expect(updateTargetGroup(state, api.id, { deregistrationDelaySeconds: 60 }).ok).toBe(true);
  });
});

describe('report', () => {
  it('reports the seeded partial outage and a zero-healthy target group', () => {
    const report = evaluate(createState());
    const ids = report.findings.map((entry) => entry.id);
    expect(ids.some((id) => id.startsWith('elb:connectivity:security-group-blocks'))).toBe(true);
    expect(ids.some((id) => id.startsWith('elb:configuration:health-check-status-code'))).toBe(true);
    expect(ids.some((id) => id.startsWith('elb:connectivity:no-route'))).toBe(true);
    expect(ids.some((id) => id.startsWith('elb:availability:no-healthy-targets'))).toBe(true);
    expect(ids.some((id) => id.startsWith('elb:availability:partial-outage'))).toBe(true);
  });

  it('reports healthy targets as a count and a percentage', () => {
    const report = evaluate(createState());
    const metrics = new Map(report.metrics.map((metric) => [metric.id, metric.value]));
    expect(metrics.get('healthy-targets')).toContain('/');
    expect(metrics.get('healthy-targets')).toContain('%');
    expect(metrics.get('az-spread')).toMatch(/AZ/);
    expect(metrics.get('tls')).toMatch(/TLS/);
  });

  it('flags an HTTPS listener with no certificate', () => {
    const state = createState();
    const stripped: ElbState = {
      ...state,
      loadBalancers: state.loadBalancers.map((lb) => ({
        ...lb,
        listeners: lb.listeners.map((listener) =>
          listener.protocol === 'HTTPS' ? { ...listener, certificateArn: null } : listener,
        ),
      })),
    };
    const finding = evaluate(stripped).findings.find((entry) =>
      entry.id.startsWith('elb:security:https-without-certificate'),
    );
    expect(finding).toBeDefined();
    expect(finding?.severity).toBe('critical');
  });

  it('flags an outdated TLS policy', () => {
    const finding = evaluate(createState()).findings.find((entry) =>
      entry.id.startsWith('elb:security:outdated-tls-policy'),
    );
    expect(finding).toBeDefined();
    expect(finding?.detail).toMatch(/TLS 1\.0|TLS 1\.1|2015/i);
  });

  it('flags cross-zone load balancing when it is off', () => {
    const state = createState();
    const off: ElbState = {
      ...state,
      loadBalancers: state.loadBalancers.map((lb) => ({ ...lb, crossZoneEnabled: false })),
    };
    const finding = evaluate(off).findings.find((entry) =>
      entry.id.startsWith('elb:availability:cross-zone-disabled'),
    );
    expect(finding).toBeDefined();
    expect(finding?.severity).toBe('high');
  });

  it('flags a target group where every target sits in one availability zone', () => {
    const state = createState();
    const web = groupOf(state, 'web');
    const collapsed: ElbState = {
      ...state,
      targetGroups: state.targetGroups.map((entry) =>
        entry.id === web.id
          ? {
              ...entry,
              targets: entry.targets.map((target) => ({
                ...target,
                instanceId: state.instances.find((instance) => instance.name === 'web-a')?.id ?? '',
              })),
            }
          : entry,
      ),
    };
    const ids = evaluate(collapsed).findings.map((entry) => entry.id);
    expect(ids.some((id) => id.startsWith('elb:availability:single-az-target-group'))).toBe(true);
  });

  it('flags an idle timeout shorter than the application keep-alive', () => {
    const finding = evaluate(createState()).findings.find((entry) =>
      entry.id.startsWith('elb:configuration:idle-timeout'),
    );
    expect(finding).toBeDefined();
    expect(finding?.detail).toMatch(/keep-alive/i);
  });

  it('is deterministic and never throws on a hand-edited state', () => {
    const state = createState();
    const first = evaluate(state);
    const second = evaluate(state);
    expect(first.findings).toEqual(second.findings);
    expect(first.metrics).toEqual(second.metrics);
    expect(first.headline).toBe(second.headline);

    const broken = { ...state, loadBalancers: [] } as ElbState;
    expect(() => evaluate(broken)).not.toThrow();
  });

  it('reports all targets healthy when the outage is fixed', () => {
    const state = createState();
    const web = groupOf(state, 'web');
    const fixed: ElbState = {
      ...state,
      targetGroups: state.targetGroups.map((entry) =>
        entry.id === web.id
          ? {
              ...entry,
              healthCheck: { ...entry.healthCheck, successCodes: '200-599' },
              targets: entry.targets.map((target) => ({ ...target, respondsWith: 200 })),
            }
          : entry,
      ),
      securityGroups: state.securityGroups.map((sg) => ({
        ...sg,
        inbound:
          sg.name === 'web-broken'
            ? [...sg.inbound, { id: 'r-hc', protocol: 'tcp', fromPort: 80, toPort: 80, sourceKind: 'security-group', source: 'sg-alb' }]
            : sg.inbound,
      })),
    };
    const finding = evaluate(fixed).findings.find((entry) =>
      entry.id.startsWith('elb:availability:all-targets-healthy'),
    );
    expect(finding).toBeDefined();
    expect(finding?.severity).toBe('good');
  });
});

describe('migrate', () => {
  it('round-trips the seeded state', () => {
    const seeded = createState();
    expect(migrate(seeded, 1)).toEqual(seeded);
  });

  it('rejects untrusted shapes instead of throwing', () => {
    expect(migrate(null, 1)).toBeNull();
    expect(migrate('nope', 1)).toBeNull();
    expect(migrate([], 1)).toBeNull();
    expect(migrate({ loadBalancers: 'x' }, 1)).toBeNull();
    expect(migrate({ loadBalancers: [], targetGroups: [], sampleRequest: 4 }, 1)).toBeNull();
  });
});
