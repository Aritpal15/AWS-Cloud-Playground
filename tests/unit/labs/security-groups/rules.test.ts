import { describe, expect, it } from 'vitest';
import {
  addRule,
  attachSecurityGroup,
  createSecurityGroup,
  deleteSecurityGroup,
  detachSecurityGroup,
  removeRule,
  setConnectivityTest,
  updateRule,
} from '@modules/labs/simulators/security-groups/operations';
import { createState, validateRule } from '@modules/labs/simulators/security-groups/state';
import type {
  RuleDraft,
  SecurityGroupsState,
} from '@modules/labs/simulators/security-groups/types';

function ok(outcome: ReturnType<typeof addRule>): SecurityGroupsState {
  if (!outcome.ok) throw new Error(`expected success, got: ${outcome.reason}`);
  return outcome.state;
}

function reason(outcome: ReturnType<typeof addRule>): string {
  if (outcome.ok) throw new Error('expected a rejection, got success');
  return outcome.reason;
}

const tcp = (fromPort: number, toPort: number, value = '10.0.0.0/16'): RuleDraft => ({
  protocol: 'tcp',
  fromPort,
  toPort,
  icmpType: null,
  icmpCode: null,
  peerKind: 'cidr',
  peerCidr: value,
  peerGroupId: null,
  description: 'test rule',
});

describe('validateRule — protocol and port constraints', () => {
  const state = createState();

  it('accepts a TCP port range', () => {
    const result = validateRule(state, 'sg-app', 'inbound', tcp(8080, 8090));
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.value.protocol).toBe('tcp');
  });

  it('rejects an inverted TCP range', () => {
    const result = validateRule(state, 'sg-app', 'inbound', tcp(8090, 8080));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.issue.message).toContain('start');
  });

  it('rejects a port above 65535', () => {
    expect(validateRule(state, 'sg-app', 'inbound', tcp(80_000, 80_000)).ok).toBe(false);
  });

  it('rejects a negative port', () => {
    expect(validateRule(state, 'sg-app', 'inbound', tcp(-1, -1)).ok).toBe(false);
  });

  it('requires an ICMP type rather than a port', () => {
    const noType: RuleDraft = {
      ...tcp(0, 0),
      protocol: 'icmp',
      fromPort: -1,
      toPort: -1,
      icmpType: null,
    };
    const result = validateRule(state, 'sg-app', 'inbound', noType);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.issue.message).toContain('type');
  });

  it('accepts an ICMP type and code', () => {
    const icmp: RuleDraft = {
      ...tcp(0, 0),
      protocol: 'icmp',
      fromPort: -1,
      toPort: -1,
      icmpType: 8,
      icmpCode: 0,
      description: 'ping',
    };
    const result = validateRule(state, 'sg-app', 'inbound', icmp);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.icmpType).toBe(8);
      expect(result.value.icmpCode).toBe(0);
      expect(result.value.fromPort).toBeUndefined();
    }
  });

  it('accepts an all-traffic rule only with the -1 sentinel', () => {
    const all: RuleDraft = { ...tcp(-1, -1), protocol: 'all', description: 'all traffic' };
    const result = validateRule(state, 'sg-app', 'inbound', all);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.protocol).toBe('all');
      expect(result.value.fromPort).toBeUndefined();
    }
    expect(validateRule(state, 'sg-app', 'inbound', { ...all, fromPort: 80, toPort: 80 }).ok).toBe(
      false,
    );
  });
});

describe('validateRule — peers', () => {
  const state = createState();

  it('accepts a valid CIDR peer', () => {
    expect(validateRule(state, 'sg-app', 'inbound', tcp(9000, 9000, '10.0.0.0/8')).ok).toBe(true);
  });

  it('rejects a malformed CIDR peer', () => {
    const result = validateRule(state, 'sg-app', 'inbound', tcp(9000, 9000, '10.0.0.5'));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.issue.message).toContain('CIDR');
  });

  it('normalises host bits on the peer', () => {
    const result = validateRule(state, 'sg-app', 'inbound', tcp(9000, 9000, '10.0.0.77/24'));
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.value.peer).toEqual({ kind: 'cidr', value: '10.0.0.0/24' });
  });

  it('accepts an existing security group reference', () => {
    const draft: RuleDraft = {
      ...tcp(0, 0),
      fromPort: 5432,
      toPort: 5432,
      peerKind: 'security-group',
      peerCidr: null,
      peerGroupId: 'sg-db',
      description: 'postgres from db group',
    };
    const result = validateRule(state, 'sg-app', 'inbound', draft);
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.value.peer).toEqual({ kind: 'security-group', value: 'sg-db' });
  });

  it('rejects a reference to a security group that does not exist', () => {
    const draft: RuleDraft = {
      ...tcp(0, 0),
      peerKind: 'security-group',
      peerCidr: null,
      peerGroupId: 'sg-ghost',
      description: 'ghost',
    };
    const result = validateRule(state, 'sg-app', 'inbound', draft);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.issue.message).toContain('sg-ghost');
  });

  it('requires a description, the way the console does', () => {
    const result = validateRule(state, 'sg-app', 'inbound', { ...tcp(7000, 7000), description: '  ' });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.issue.message).toContain('description');
  });
});

describe('addRule', () => {
  it('adds an inbound rule and reports its wording', () => {
    const state = ok(addRule(createState(), { groupId: 'sg-app', direction: 'inbound', draft: tcp(9090, 9090) }));
    const app = state.groups.find((entry) => entry.id === 'sg-app');
    expect(app?.inbound.some((rule) => rule.fromPort === 9090)).toBe(true);
  });

  it('rejects an exact duplicate rule', () => {
    const outcome = addRule(createState(), {
      groupId: 'sg-web',
      direction: 'inbound',
      draft: { ...tcp(443, 443, '0.0.0.0/0'), description: 'duplicate of the HTTPS rule' },
    });
    expect(reason(outcome)).toContain('already');
    expect(reason(outcome)).toContain('443');
  });

  it('rejects a duplicate that differs only in the description', () => {
    const outcome = addRule(createState(), {
      groupId: 'sg-web',
      direction: 'inbound',
      draft: { ...tcp(22, 22, '0.0.0.0/0'), description: 'another SSH rule' },
    });
    expect(reason(outcome)).toContain('already');
  });

  it('allows the same ports on a different peer', () => {
    const state = ok(
      addRule(createState(), {
        groupId: 'sg-web',
        direction: 'inbound',
        draft: tcp(22, 22, '10.0.0.0/16'),
      }),
    );
    const web = state.groups.find((entry) => entry.id === 'sg-web');
    expect(web?.inbound.filter((rule) => rule.fromPort === 22)).toHaveLength(2);
  });

  it('rejects an unknown group', () => {
    const outcome = addRule(createState(), {
      groupId: 'sg-nope',
      direction: 'inbound',
      draft: tcp(80, 80),
    });
    expect(reason(outcome)).toContain('sg-nope');
  });

  it('can remove the default egress rule and add a narrow one instead', () => {
    const base = createState();
    const withoutDefault = ok(
      removeRule(base, { groupId: 'sg-web', direction: 'outbound', ruleId: 'r-web-egress' }),
    );
    const web = withoutDefault.groups.find((entry) => entry.id === 'sg-web');
    expect(web?.outbound).toHaveLength(0);
    const narrowed = ok(
      addRule(withoutDefault, {
        groupId: 'sg-web',
        direction: 'outbound',
        draft: { ...tcp(443, 443), description: 'HTTPS to the app tier only' },
      }),
    );
    expect(
      narrowed.groups.find((entry) => entry.id === 'sg-web')?.outbound[0]?.protocol,
    ).toBe('tcp');
  });
});

describe('updateRule and removeRule', () => {
  it('updates the description of an existing rule', () => {
    const state = ok(
      updateRule(createState(), {
        groupId: 'sg-web',
        direction: 'inbound',
        ruleId: 'r-web-22',
        patch: { description: 'SSH from the office range only' },
      }),
    );
    const rule = state.groups
      .find((entry) => entry.id === 'sg-web')
      ?.inbound.find((entry) => entry.id === 'r-web-22');
    expect(rule?.description).toBe('SSH from the office range only');
  });

  it('rejects an update that would duplicate another rule', () => {
    const outcome = updateRule(createState(), {
      groupId: 'sg-web',
      direction: 'inbound',
      ruleId: 'r-web-22',
      patch: { fromPort: 443, toPort: 443 },
    });
    expect(reason(outcome)).toContain('already');
  });

  it('removes a rule', () => {
    const state = ok(removeRule(createState(), { groupId: 'sg-web', direction: 'inbound', ruleId: 'r-web-22' }));
    expect(
      state.groups.find((entry) => entry.id === 'sg-web')?.inbound.some((rule) => rule.id === 'r-web-22'),
    ).toBe(false);
  });

  it('rejects removing a rule that is not there', () => {
    expect(
      reason(removeRule(createState(), { groupId: 'sg-web', direction: 'inbound', ruleId: 'r-none' })),
    ).toContain('r-none');
  });
});

describe('security group lifecycle', () => {
  it('creates a group with the default allow-all egress, like the console', () => {
    const state = ok(
      createSecurityGroup(createState(), { name: 'worker-sg', description: 'Batch workers' }),
    );
    const created = state.groups.find((entry) => entry.name === 'worker-sg');
    expect(created).toBeDefined();
    expect(created?.inbound).toHaveLength(0);
    expect(created?.outbound).toHaveLength(1);
    expect(created?.outbound[0]?.protocol).toBe('all');
    expect(created?.outbound[0]?.peer).toEqual({ kind: 'cidr', value: '0.0.0.0/0' });
  });

  it('rejects a duplicate group name', () => {
    const outcome = createSecurityGroup(createState(), { name: 'web-sg', description: 'x' });
    expect(reason(outcome)).toContain('already');
  });

  it('rejects an empty name or description', () => {
    expect(reason(createSecurityGroup(createState(), { name: '', description: 'x' }))).toContain(
      'name',
    );
    expect(
      reason(createSecurityGroup(createState(), { name: 'fresh-sg', description: ' ' })),
    ).toContain('description');
  });

  it('attaches and detaches a group from an instance', () => {
    const attached = ok(attachSecurityGroup(createState(), { instanceId: 'i-app', groupId: 'sg-db' }));
    expect(
      attached.instances.find((entry) => entry.id === 'i-app')?.securityGroupIds,
    ).toEqual(['sg-app', 'sg-db']);
    const detached = ok(
      detachSecurityGroup(attached, { instanceId: 'i-app', groupId: 'sg-db' }),
    );
    expect(detached.instances.find((entry) => entry.id === 'i-app')?.securityGroupIds).toEqual([
      'sg-app',
    ]);
  });

  it('rejects attaching the same group twice', () => {
    expect(
      reason(attachSecurityGroup(createState(), { instanceId: 'i-app', groupId: 'sg-app' })),
    ).toContain('already');
  });

  it('refuses to delete a group that is still attached', () => {
    expect(reason(deleteSecurityGroup(createState(), { groupId: 'sg-web' }))).toContain('i-web');
  });

  it('refuses to delete a group another group references', () => {
    // sg-app references sg-web, and sg-db references sg-app.
    expect(reason(deleteSecurityGroup(createState(), { groupId: 'sg-web' }))).toContain('web-sg');
  });

  it('deletes an unreferenced, unattached group', () => {
    const base = ok(createSecurityGroup(createState(), { name: 'temp-sg', description: 'temp' }));
    const temp = base.groups.find((entry) => entry.name === 'temp-sg');
    const state = ok(deleteSecurityGroup(base, { groupId: temp?.id ?? '' }));
    expect(state.groups.some((entry) => entry.name === 'temp-sg')).toBe(false);
  });
});

describe('setConnectivityTest', () => {
  it('switches to a CIDR source and validates it', () => {
    const state = ok(
      setConnectivityTest(createState(), {
        sourceKind: 'cidr',
        sourceCidr: '203.0.113.0/24',
        sourceInstanceId: null,
      }),
    );
    expect(state.test.sourceKind).toBe('cidr');
    expect(state.test.sourceCidr).toBe('203.0.113.0/24');
  });

  it('rejects an invalid CIDR source', () => {
    expect(
      reason(setConnectivityTest(createState(), { sourceKind: 'cidr', sourceCidr: 'nope' })),
    ).toContain('CIDR');
  });

  it('turns on the stateless reply comparison without changing the rules', () => {
    const state = ok(setConnectivityTest(createState(), { evaluateReplyPath: true }));
    expect(state.test.evaluateReplyPath).toBe(true);
    expect(state.groups).toEqual(createState().groups);
  });
});
