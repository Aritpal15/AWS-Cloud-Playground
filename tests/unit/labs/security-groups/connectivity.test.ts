import { describe, expect, it } from 'vitest';
import { simulateSgConnection } from '@modules/labs/simulators/security-groups/evaluate';
import { createState } from '@modules/labs/simulators/security-groups/state';
import { addRule, removeRule, setConnectivityTest, detachSecurityGroup } from '@modules/labs/simulators/security-groups/operations';
import type {
  RuleDraft,
  SecurityGroupsState,
} from '@modules/labs/simulators/security-groups/types';

function apply(outcome: ReturnType<typeof addRule>): SecurityGroupsState {
  if (!outcome.ok) throw new Error(`expected success, got: ${outcome.reason}`);
  return outcome.state;
}

const fromInternet = (port: number): SecurityGroupsState =>
  apply(
    setConnectivityTest(createState(), {
      sourceKind: 'cidr',
      sourceCidr: '203.0.113.0/24',
      sourceInstanceId: null,
      destinationInstanceId: 'i-web',
      protocol: 'tcp',
      port,
    }),
  );

describe('statefulness', () => {
  it('allows the seeded request across the group reference and numbers every step', () => {
    const trace = simulateSgConnection(createState());
    expect(trace.outcome).toBe('allow');
    expect(trace.steps.map((entry) => entry.step)).toEqual([1, 2, 3, 4]);
    expect(trace.summary).toContain('web-1a');
    expect(trace.summary).toContain('8080');
  });

  it('allows the reply without any outbound rule on the server group', () => {
    // Delete every egress rule from the app group: the request still works and
    // the reply is still allowed, because security groups are stateful.
    const state = apply(
      removeRule(createState(), {
        groupId: 'sg-app',
        direction: 'outbound',
        ruleId: 'r-app-egress',
      }),
    );
    const trace = simulateSgConnection(state);
    expect(trace.outcome).toBe('allow');
    const reply = trace.steps.find((entry) => entry.source.includes('Return traffic'));
    expect(reply?.verdict).toBe('allow');
    expect(reply?.source).toContain('stateful');
    expect(reply?.detail).toContain('without');
  });

  it('names every group it evaluated in the steps', () => {
    const trace = simulateSgConnection(createState());
    expect(trace.steps[1]?.source).toContain('web-sg');
    expect(trace.steps[2]?.source).toContain('app-sg');
  });
});

describe('security-group reference', () => {
  it('allows because the source instance is a member of the referenced group', () => {
    const trace = simulateSgConnection(createState());
    const inbound = trace.steps.find((entry) => entry.source.includes('Inbound rules'));
    expect(inbound?.verdict).toBe('allow');
    expect(inbound?.detail).toContain('sg-web');
  });

  it('denies once the source instance no longer belongs to the referenced group', () => {
    const detached = apply(
      detachSecurityGroup(createState(), { instanceId: 'i-web', groupId: 'sg-web' }),
    );
    // With no group the source egress is skipped, so the walk reaches ingress.
    const trace = simulateSgConnection(detached);
    expect(trace.outcome).toBe('deny');
    expect(trace.summary).toContain('app-sg');
  });

  it('cannot match a group reference when the source is a CIDR', () => {
    const state = apply(
      setConnectivityTest(createState(), {
        sourceKind: 'cidr',
        sourceCidr: '10.0.0.0/16',
        sourceInstanceId: null,
        destinationInstanceId: 'i-app',
        protocol: 'tcp',
        port: 8080,
      }),
    );
    const trace = simulateSgConnection(state);
    expect(trace.outcome).toBe('deny');
    expect(trace.summary).toContain('app-sg');
  });
});

describe('deny by omission', () => {
  it('denies a port with no matching inbound rule', () => {
    const state = apply(
      setConnectivityTest(createState(), { port: 9999, destinationInstanceId: 'i-app' }),
    );
    const trace = simulateSgConnection(state);
    expect(trace.outcome).toBe('deny');
    const inbound = trace.steps.find((entry) => entry.source.includes('Inbound rules'));
    expect(inbound?.verdict).toBe('deny');
    expect(inbound?.detail).toContain('deny by default');
  });

  it('denies an instance with no security group attached, and says why', () => {
    const state = apply(detachSecurityGroup(createState(), { instanceId: 'i-app', groupId: 'sg-app' }));
    const trace = simulateSgConnection(state);
    expect(trace.outcome).toBe('deny');
    expect(trace.summary).toContain('no security group');
  });

  it('denies ICMP when the group has no ICMP rule', () => {
    const state = apply(
      setConnectivityTest(createState(), { protocol: 'icmp', port: 0, destinationInstanceId: 'i-app' }),
    );
    expect(simulateSgConnection(state).outcome).toBe('deny');
  });
});

describe('the client side', () => {
  const narrowEgress: RuleDraft = {
    protocol: 'tcp',
    fromPort: 443,
    toPort: 443,
    icmpType: null,
    icmpCode: null,
    peerKind: 'cidr',
    peerCidr: '0.0.0.0/0',
    peerGroupId: null,
    description: 'HTTPS only',
  };

  const narrowed = (): SecurityGroupsState => {
    const without = apply(
      removeRule(createState(), {
        groupId: 'sg-web',
        direction: 'outbound',
        ruleId: 'r-web-egress',
      }),
    );
    return apply(
      addRule(without, { groupId: 'sg-web', direction: 'outbound', draft: narrowEgress }),
    );
  };

  /** The request is allowed but the reply to the client's ephemeral port is not. */
  const asymmetric = (): SecurityGroupsState => {
    const without = apply(
      removeRule(createState(), {
        groupId: 'sg-web',
        direction: 'outbound',
        ruleId: 'r-web-egress',
      }),
    );
    return apply(
      addRule(without, {
        groupId: 'sg-web',
        direction: 'outbound',
        draft: { ...narrowEgress, fromPort: 8080, toPort: 8080, peerCidr: '10.0.10.0/24' },
      }),
    );
  };

  it('denies at the source when the client has no outbound rule for the request', () => {
    const trace = simulateSgConnection(narrowed());
    expect(trace.outcome).toBe('deny');
    const outbound = trace.steps.find((entry) => entry.source.includes('Outbound rules'));
    expect(outbound?.verdict).toBe('deny');
    expect(outbound?.detail).toContain('never leaves');
    expect(trace.summary).toContain('web-sg');
  });

  it('keeps the stateful reply working even with a narrow client egress', () => {
    // 443 is allowed by the narrow rule, so the request itself is fine.
    const state = apply(setConnectivityTest(narrowed(), { port: 443 }));
    const stillBlocked = simulateSgConnection(state);
    // Port 443 to the app instance has no inbound rule in app-sg, so this denies
    // at the destination — the point is that the client side no longer blocks.
    expect(stillBlocked.steps[1]?.verdict).toBe('allow');
  });

  it('flags the reply in a stateless comparison when the client cannot answer', () => {
    const state = apply(setConnectivityTest(asymmetric(), { evaluateReplyPath: true }));
    const trace = simulateSgConnection(state);
    expect(trace.outcome).toBe('deny');
    const reply = trace.steps.find((entry) => entry.source.includes('Return traffic'));
    expect(reply?.verdict).toBe('deny');
    expect(reply?.source).toContain('stateless');
    expect(reply?.detail).toContain('network ACL');
  });

  it('allows the stateless reply when the client permits all egress', () => {
    const state = apply(setConnectivityTest(createState(), { evaluateReplyPath: true }));
    const trace = simulateSgConnection(state);
    expect(trace.outcome).toBe('allow');
    expect(trace.steps.at(-1)?.source).toContain('stateless');
  });
});

describe('multiple attached groups', () => {
  it('allows when any one attached group admits the packet', () => {
    const open: RuleDraft = {
      protocol: 'all',
      fromPort: -1,
      toPort: -1,
      icmpType: null,
      icmpCode: null,
      peerKind: 'cidr',
      peerCidr: '0.0.0.0/0',
      peerGroupId: null,
      description: 'temporary open group',
    };
    const withRule = apply(
      addRule(createState(), { groupId: 'sg-db', direction: 'inbound', draft: open }),
    );
    const twoGroups: SecurityGroupsState = {
      ...withRule,
      instances: withRule.instances.map((entry) =>
        entry.id === 'i-app' ? { ...entry, securityGroupIds: ['sg-app', 'sg-db'] } : entry,
      ),
    };
    const state = apply(setConnectivityTest(twoGroups, { port: 3306 }));
    const trace = simulateSgConnection(state);
    expect(trace.outcome).toBe('allow');
    const inbound = trace.steps.find((entry) => entry.source.includes('Inbound rules'));
    expect(inbound?.detail).toContain('db-sg');
  });
});

describe('internet-facing tests', () => {
  it('allows HTTPS from the internet to the web instance', () => {
    const trace = simulateSgConnection(fromInternet(443));
    expect(trace.outcome).toBe('allow');
    expect(trace.steps[0]?.source).toContain('Source');
    expect(trace.steps[0]?.detail).toContain('203.0.113.0/24');
  });

  it('allows SSH from the internet, which is exactly the exposure finding', () => {
    expect(simulateSgConnection(fromInternet(22)).outcome).toBe('allow');
  });

  it('denies a port that is not open', () => {
    expect(simulateSgConnection(fromInternet(3306)).outcome).toBe('deny');
  });
});

describe('robustness', () => {
  it('returns a readable error when the destination is gone', () => {
    const base = createState();
    const trace = simulateSgConnection({
      ...base,
      test: { ...base.test, destinationInstanceId: 'i-gone' },
    });
    expect(trace.outcome).toBe('deny');
    expect(trace.steps[0]?.verdict).toBe('error');
  });

  it('never throws on an empty design', () => {
    const empty: SecurityGroupsState = {
      vpcId: 'vpc-1',
      vpcName: 'prod-vpc',
      vpcCidr: '10.0.0.0/16',
      groups: [],
      instances: [],
      test: createState().test,
      selectedGroupId: null,
    };
    expect(() => simulateSgConnection(empty)).not.toThrow();
    expect(simulateSgConnection(empty).outcome).toBe('deny');
  });

  it('matches the engine wording for a denied inbound rule', () => {
    const trace = simulateSgConnection(fromInternet(3306));
    const inbound = trace.steps.find((entry) => entry.source.includes('Inbound rules'));
    expect(inbound?.detail).toContain('TCP 3306');
  });
});
