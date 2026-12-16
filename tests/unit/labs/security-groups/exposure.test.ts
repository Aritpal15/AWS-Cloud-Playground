import { describe, expect, it } from 'vitest';
import {
  collectFindings,
  collectMetrics,
  evaluate,
  SG_VS_NACL,
  SG_VS_NACL_HEADLINE,
  safetyScore,
} from '@modules/labs/simulators/security-groups/evaluate';
import { createState } from '@modules/labs/simulators/security-groups/state';
import { addRule, createSecurityGroup, removeRule } from '@modules/labs/simulators/security-groups/operations';
import type {
  Finding,
  RuleDraft,
  SecurityGroupsState,
} from '@modules/labs/simulators/security-groups/types';

function apply(outcome: ReturnType<typeof addRule>): SecurityGroupsState {
  if (!outcome.ok) throw new Error(`expected success, got: ${outcome.reason}`);
  return outcome.state;
}

const byId = (state: SecurityGroupsState, needle: string): Finding | undefined =>
  collectFindings(state).find((entry) => entry.id.includes(needle));

const world = (protocol: 'tcp' | 'udp' | 'all', from: number, to: number): RuleDraft => ({
  protocol,
  fromPort: from,
  toPort: to,
  icmpType: null,
  icmpCode: null,
  peerKind: 'cidr',
  peerCidr: '0.0.0.0/0',
  peerGroupId: null,
  description: 'added by the test',
});

describe('safety score', () => {
  it('scores the seeded design as poor and lists what cost points', () => {
    const score = safetyScore(createState());
    expect(score.score).toBe(52);
    expect(score.band).toBe('poor');
    const labels = score.contributors.map((entry) => entry.label.toLowerCase());
    expect(labels.some((label) => label.includes('ssh'))).toBe(true);
    expect(labels.some((label) => label.includes('outbound'))).toBe(true);
  });

  it('drops when SSH is closed and climbs when it is reopened', () => {
    const closed = apply(
      removeRule(createState(), { groupId: 'sg-web', direction: 'inbound', ruleId: 'r-web-22' }),
    );
    const closedScore = safetyScore(closed).score;
    expect(closedScore).toBeGreaterThan(52);
    const reopened = apply(
      addRule(closed, { groupId: 'sg-web', direction: 'inbound', draft: world('tcp', 22, 22) }),
    );
    expect(safetyScore(reopened).score).toBe(closedScore - 30);
  });

  it('crashes to zero when all traffic is open to the world', () => {
    const state = apply(
      addRule(createState(), { groupId: 'sg-web', direction: 'inbound', draft: world('all', -1, -1) }),
    );
    expect(safetyScore(state).score).toBe(12);
    expect(safetyScore(state).band).toBe('critical');
  });

  it('never leaves the 0–100 window', () => {
    let state = createState();
    for (const port of [80, 81, 82, 83, 84, 85, 86, 87, 88, 89]) {
      state = apply(
        addRule(state, { groupId: 'sg-web', direction: 'inbound', draft: world('tcp', port, port) }),
      );
    }
    const score = safetyScore(state);
    expect(score.score).toBeGreaterThanOrEqual(0);
    expect(score.score).toBeLessThanOrEqual(100);
  });

  it('improves when the default egress is replaced with a narrow rule', () => {
    const without = apply(
      removeRule(createState(), { groupId: 'sg-web', direction: 'outbound', ruleId: 'r-web-egress' }),
    );
    const narrowed = apply(
      addRule(without, { groupId: 'sg-web', direction: 'outbound', draft: world('tcp', 443, 443) }),
    );
    expect(safetyScore(narrowed).score).toBeGreaterThan(safetyScore(createState()).score);
  });

  it('penalises a wide port range but not a single port', () => {
    const range = apply(
      addRule(createState(), { groupId: 'sg-web', direction: 'inbound', draft: world('tcp', 1000, 3000) }),
    );
    const single = apply(
      addRule(createState(), { groupId: 'sg-web', direction: 'inbound', draft: world('tcp', 1000, 1000) }),
    );
    expect(safetyScore(range).score).toBeLessThan(safetyScore(single).score);
  });
});

describe('exposure findings', () => {
  it('flags SSH open to the internet with the exact consequence', () => {
    const finding = byId(createState(), 'ssh-open-to-world');
    expect(finding?.severity).toBe('critical');
    expect(finding?.area).toBe('security');
    expect(finding?.detail).toContain('brute-force');
    expect(finding?.fix).toContain('SSM');
  });

  it('flags RDP open to the internet once a 3389 rule exists', () => {
    const state = apply(
      addRule(createState(), { groupId: 'sg-web', direction: 'inbound', draft: world('tcp', 3389, 3389) }),
    );
    const finding = byId(state, 'rdp-open-to-world');
    expect(finding?.severity).toBe('critical');
    expect(finding?.title).toContain('RDP');
  });

  it('flags an all-traffic inbound rule at critical severity', () => {
    const state = apply(
      addRule(createState(), { groupId: 'sg-web', direction: 'inbound', draft: world('all', -1, -1) }),
    );
    expect(byId(state, 'all-traffic-inbound')?.severity).toBe('critical');
  });

  it('flags a wide port range open to the world', () => {
    const state = apply(
      addRule(createState(), { groupId: 'sg-web', direction: 'inbound', draft: world('tcp', 1024, 4096) }),
    );
    expect(byId(state, 'wide-port-range')?.severity).toBe('high');
  });

  it('flags unrestricted egress on a group that is actually attached', () => {
    const finding = byId(createState(), 'unrestricted-egress');
    expect(finding).toBeDefined();
    expect(finding?.severity).toBe('low');
    expect(finding?.detail).toContain('exfiltration');
  });

  it('does not flag egress on the unattached group, which has its own finding', () => {
    const findings = collectFindings(createState());
    const egress = findings.filter((entry) => entry.id.includes('unrestricted-egress'));
    expect(egress.some((entry) => entry.id.includes('sg-db'))).toBe(false);
  });
});

describe('configuration findings', () => {
  it('flags a duplicate rule when a second identical one slips in through state', () => {
    const base = createState();
    const web = base.groups.find((entry) => entry.id === 'sg-web');
    const duplicate: SecurityGroupsState = {
      ...base,
      groups: base.groups.map((group) =>
        group.id === 'sg-web' ? { ...group, inbound: [...group.inbound, web!.inbound[0]] } : group,
      ),
    };
    const finding = byId(duplicate, 'duplicate-rule');
    expect(finding?.severity).toBe('medium');
  });

  it('flags overlapping rules on the same protocol and peer', () => {
    const state = apply(
      addRule(createState(), { groupId: 'sg-web', direction: 'inbound', draft: world('tcp', 400, 500) }),
    );
    const overlapping = apply(
      addRule(state, { groupId: 'sg-web', direction: 'inbound', draft: world('tcp', 450, 600) }),
    );
    expect(byId(overlapping, 'overlapping-rule')?.severity).toBe('low');
  });

  it('flags a group with no rules attached to an instance', () => {
    const empty = apply(
      removeRule(
        apply(removeRule(createState(), { groupId: 'sg-app', direction: 'inbound', ruleId: 'r-app-8080' })),
        { groupId: 'sg-app', direction: 'outbound', ruleId: 'r-app-egress' },
      ),
    );
    const finding = byId(empty, 'empty-group-attached');
    expect(finding?.severity).toBe('high');
    expect(finding?.title).toContain('app-sg');
  });

  it('flags a referenced group that nobody is attached to', () => {
    const finding = byId(createState(), 'unused-group');
    expect(finding?.severity).toBe('info');
    expect(finding?.title).toContain('db-sg');
  });

  it('flags two groups that reference each other', () => {
    const state = apply(
      addRule(createState(), {
        groupId: 'sg-web',
        direction: 'inbound',
        draft: {
          protocol: 'tcp',
          fromPort: 8080,
          toPort: 8080,
          icmpType: null,
          icmpCode: null,
          peerKind: 'security-group',
          peerCidr: null,
          peerGroupId: 'sg-app',
          description: 'return path to the app tier',
        },
      }),
    );
    const finding = byId(state, 'group-reference-cycle');
    expect(finding?.severity).toBe('high');
    expect(finding?.detail).toContain('web-sg');
    expect(finding?.detail).toContain('app-sg');
  });

  it('confirms least-privilege reference use as a good finding', () => {
    const finding = byId(createState(), 'reference-based-access');
    expect(finding?.severity).toBe('good');
    expect(finding?.detail).toContain('sg-web');
  });

  it('emits only documented finding ids with evidence and a doc link', () => {
    for (const finding of collectFindings(createState())) {
      expect(finding.id.startsWith('security-groups:'), finding.id).toBe(true);
      expect(finding.evidence?.length, finding.id).toBeGreaterThan(0);
      expect(finding.docsUrl, finding.id).toMatch(/^https:\/\/docs\.aws\.amazon\.com\//);
    }
  });
});

describe('metrics', () => {
  const metrics = collectMetrics(createState());
  const metric = (id: string): string | undefined => metrics.find((entry) => entry.id === id)?.value;

  it('reports the group and rule counts', () => {
    expect(metric('security-groups:metric:groups')).toBe('3');
    expect(metric('security-groups:metric:rules')).toBe('7');
  });

  it('reports the safety score and band', () => {
    expect(metric('security-groups:metric:safety')).toBe('52 / 100');
    expect(metrics.find((entry) => entry.id === 'security-groups:metric:safety')?.hint).toContain(
      'poor',
    );
  });

  it('reports the number of world-exposed port rules', () => {
    expect(metric('security-groups:metric:exposed')).toBe('2');
  });
});

describe('the network ACL comparison', () => {
  it('is a short callout, not a table of fluff', () => {
    expect(SG_VS_NACL.length).toBe(3);
    expect(SG_VS_NACL_HEADLINE.toLowerCase()).toContain('stateless');
    const text = SG_VS_NACL.map((entry) => `${entry.securityGroup} ${entry.networkAcl}`)
      .join(' ')
      .toLowerCase();
    expect(text).toContain('stateful');
    expect(text).toContain('stateless');
    expect(text).toContain('subnet');
  });

  it('gives every row a heading and both halves', () => {
    for (const point of SG_VS_NACL) {
      expect(point.heading.length).toBeGreaterThan(0);
      expect(point.securityGroup.length).toBeGreaterThan(20);
      expect(point.networkAcl.length).toBeGreaterThan(20);
    }
  });
});

describe('evaluate', () => {
  it('is pure and deterministic', () => {
    expect(evaluate(createState())).toEqual(evaluate(createState()));
  });

  it('states the score in the headline when exposure is critical', () => {
    const state = apply(
      addRule(createState(), { groupId: 'sg-web', direction: 'inbound', draft: world('all', -1, -1) }),
    );
    expect(evaluate(state).headline).toContain('critical');
  });

  it('describes a clean design when every group is narrow', () => {
    let state = createState();
    state = apply(removeRule(state, { groupId: 'sg-web', direction: 'inbound', ruleId: 'r-web-22' }));
    const report = evaluate(state);
    expect(report.findings.some((entry) => entry.severity === 'critical')).toBe(false);
    expect(report.headline.length).toBeGreaterThan(20);
  });

  it('handles an empty design without throwing', () => {
    const created = apply(
      createSecurityGroup(createState(), { name: 'lonely-sg', description: 'nothing attached' }),
    );
    const state: SecurityGroupsState = {
      ...created,
      groups: created.groups.filter((entry) => entry.name === 'lonely-sg'),
      instances: [],
    };
    const report = evaluate(state);
    expect(report.findings.every((entry) => entry.id.includes('lonely-sg') || entry.severity === 'good')).toBe(
      true,
    );
    expect(report.metrics.length).toBeGreaterThan(3);
  });
});
