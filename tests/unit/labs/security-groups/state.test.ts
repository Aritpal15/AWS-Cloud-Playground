import { describe, expect, it } from 'vitest';
import {
  createState,
  migrate,
  rulesOf,
  attachedInstances,
} from '@modules/labs/simulators/security-groups/state';

describe('createState', () => {
  const state = createState();

  it('seeds one VPC with three security groups', () => {
    expect(state.vpcCidr).toBe('10.0.0.0/16');
    expect(state.groups.map((entry) => entry.id)).toEqual(['sg-web', 'sg-app', 'sg-db']);
  });

  it('gives the web group HTTPS open to the world and the accidental SSH exposure', () => {
    const web = state.groups.find((entry) => entry.id === 'sg-web');
    expect(web).toBeDefined();
    const world443 = web?.inbound.find((rule) => rule.fromPort === 443);
    expect(world443?.peer).toEqual({ kind: 'cidr', value: '0.0.0.0/0' });
    const world22 = web?.inbound.find((rule) => rule.fromPort === 22);
    expect(world22?.peer).toEqual({ kind: 'cidr', value: '0.0.0.0/0' });
    expect(world22?.description.length).toBeGreaterThan(0);
  });

  it('models the default allow-all egress on every seeded group', () => {
    for (const group of state.groups) {
      const egress = group.outbound.find((rule) => rule.protocol === 'all');
      expect(egress, group.id).toBeDefined();
      expect(egress?.peer).toEqual({ kind: 'cidr', value: '0.0.0.0/0' });
    }
  });

  it('references the web group from the app group rather than a CIDR', () => {
    const app = state.groups.find((entry) => entry.id === 'sg-app');
    const rule = app?.inbound.find((entry) => entry.fromPort === 8080);
    expect(rule?.peer).toEqual({ kind: 'security-group', value: 'sg-web' });
  });

  it('seeds two instances with the groups an operator would attach', () => {
    expect(state.instances).toHaveLength(2);
    expect(state.instances.find((entry) => entry.id === 'i-web')?.securityGroupIds).toEqual([
      'sg-web',
    ]);
    expect(state.instances.find((entry) => entry.id === 'i-app')?.securityGroupIds).toEqual([
      'sg-app',
    ]);
  });

  it('seeds a connectivity test that exercises the group reference', () => {
    expect(state.test.sourceKind).toBe('instance');
    expect(state.test.sourceInstanceId).toBe('i-web');
    expect(state.test.destinationInstanceId).toBe('i-app');
    expect(state.test.protocol).toBe('tcp');
    expect(state.test.port).toBe(8080);
    // Security groups are stateful: the reply is allowed by the connection tracker.
    expect(state.test.evaluateReplyPath).toBe(false);
  });

  it('leaves the db group unattached so the unused-group finding has something to report', () => {
    expect(state.instances.some((entry) => entry.securityGroupIds.includes('sg-db'))).toBe(false);
  });

  it('is serialisable and deterministic', () => {
    expect(JSON.parse(JSON.stringify(state))).toEqual(state);
    expect(createState()).toEqual(createState());
  });
});

describe('selectors', () => {
  const state = createState();

  it('returns the rules of one direction', () => {
    expect(rulesOf(state, 'sg-web', 'inbound')).toHaveLength(2);
    expect(rulesOf(state, 'sg-web', 'outbound')).toHaveLength(1);
    expect(rulesOf(state, 'sg-missing', 'inbound')).toHaveLength(0);
  });

  it('lists the instances a group is attached to', () => {
    expect(attachedInstances(state, 'sg-web').map((entry) => entry.id)).toEqual(['i-web']);
    expect(attachedInstances(state, 'sg-db')).toHaveLength(0);
  });
});

describe('migrate', () => {
  it('returns null for anything that is not a state object', () => {
    expect(migrate(null, 1)).toBeNull();
    expect(migrate('nope', 1)).toBeNull();
    expect(migrate([], 1)).toBeNull();
    expect(migrate({ groups: 'x' }, 1)).toBeNull();
  });

  it('round-trips the seeded state', () => {
    const state = createState();
    expect(migrate(JSON.parse(JSON.stringify(state)), 1)).toEqual(state);
  });

  it('rejects a rule with an unusable peer instead of trusting it', () => {
    const state = createState();
    const broken = {
      ...state,
      groups: state.groups.map((group) =>
        group.id === 'sg-web'
          ? {
              ...group,
              inbound: [
                { ...group.inbound[0], peer: { kind: 'cidr', value: 'not-a-cidr' } },
                group.inbound[1],
              ],
            }
          : group,
      ),
    };
    const migrated = migrate(JSON.parse(JSON.stringify(broken)), 1);
    expect(migrated).not.toBeNull();
    expect(migrated?.groups[0]?.inbound).toHaveLength(1);
  });

  it('drops an instance reference to a security group that no longer exists', () => {
    const state = createState();
    const broken = {
      ...state,
      instances: state.instances.map((entry) => ({
        ...entry,
        securityGroupIds: [...entry.securityGroupIds, 'sg-deleted'],
      })),
    };
    const migrated = migrate(JSON.parse(JSON.stringify(broken)), 1);
    expect(migrated?.instances[0]?.securityGroupIds).toEqual(['sg-web']);
  });

  it('repairs a destination instance that has been deleted', () => {
    const state = createState();
    const broken = { ...state, test: { ...state.test, destinationInstanceId: 'i-gone' } };
    const migrated = migrate(JSON.parse(JSON.stringify(broken)), 1);
    expect(migrated).not.toBeNull();
    expect(migrated?.test.destinationInstanceId).not.toBe('i-gone');
  });

  it('clamps a nonsense port and repairs an unknown protocol', () => {
    const state = createState();
    const broken = { ...state, test: { ...state.test, port: -5, protocol: 'sctp' } };
    const migrated = migrate(JSON.parse(JSON.stringify(broken)), 1);
    expect(migrated?.test.port).toBe(0);
    expect(migrated?.test.protocol).toBe('tcp');
  });

  it('refuses a schema version from the future', () => {
    expect(migrate(createState(), 99)).toBeNull();
  });

  it('never throws on hostile input', () => {
    const hostile = { groups: [null, 3], instances: [{}], test: 'x' };
    expect(() => migrate(hostile, 1)).not.toThrow();
    expect(migrate(hostile, 1)).toBeNull();
  });
});
