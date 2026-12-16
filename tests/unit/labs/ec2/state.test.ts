import { describe, expect, it } from 'vitest';
import { createState, migrate, EC2_SCHEMA_VERSION } from '@modules/labs/simulators/ec2/state';
import { ec2Simulator } from '@modules/labs/simulators/ec2';

describe('createState', () => {
  it('seeds four instances: two web servers, a stopped batch worker and a terminated legacy host', () => {
    const state = createState();

    expect(state.instances.map((instance) => instance.name)).toEqual([
      'web-1',
      'web-2',
      'batch-worker',
      'db-legacy',
    ]);
    expect(state.instances.map((instance) => instance.state)).toEqual([
      'running',
      'running',
      'stopped',
      'terminated',
    ]);
  });

  it('spreads the live instances across two availability zones', () => {
    const live = createState().instances.filter((instance) => instance.state !== 'terminated');

    expect(new Set(live.map((instance) => instance.availabilityZone)).size).toBe(2);
  });

  it('seeds one unencrypted volume and one orphaned volume so the first paint teaches something', () => {
    const state = createState();

    const unencrypted = state.volumes.find((volume) => !volume.encrypted);
    expect(unencrypted?.name).toBe('web-2-root');

    const orphaned = state.volumes.find((volume) => volume.orphaned);
    expect(orphaned?.name).toBe('db-legacy-data');
    expect(orphaned?.instanceId).toBeNull();
  });

  it('returns a fresh graph so a mutation cannot leak between calls', () => {
    const first = createState();
    const second = createState();

    expect(first).not.toBe(second);
    expect(first.instances[0]).not.toBe(second.instances[0]);
    expect(first).toEqual(second);
  });

  it('is described as a simulator the registry can load lazily', () => {
    expect(ec2Simulator.id).toBe('ec2');
    expect(ec2Simulator.schemaVersion).toBe(EC2_SCHEMA_VERSION);
    expect(ec2Simulator.capabilities.length).toBeGreaterThan(3);
  });
});

describe('migrate', () => {
  it('round-trips the seeded state, including through JSON', () => {
    const state = createState();

    expect(migrate(state, EC2_SCHEMA_VERSION)).toEqual(state);
    expect(migrate(JSON.parse(JSON.stringify(state)) as unknown, EC2_SCHEMA_VERSION)).toEqual(
      state,
    );
  });

  it.each([
    ['null', null],
    ['a string', 'instances'],
    ['an empty object', {}],
    ['instances of the wrong type', { instances: 'nope' }],
    ['an instance with no name', { instances: [{ id: 'i-1' }] }],
    [
      'an unknown instance state',
      {
        instances: [
          {
            id: 'i-1',
            name: 'api-1',
            amiId: 'ami-0a1b2c3d4e5f60001',
            instanceType: 't3.small',
            availabilityZone: 'us-east-1a',
            subnetId: 'subnet-0a1',
            keyPairName: null,
            securityGroupIds: [],
            iamInstanceProfile: null,
            userData: false,
            detailedMonitoring: false,
            state: 'hibernating',
            publicIp: null,
            privateIp: '10.0.1.10',
            workload: 'web',
            tags: [],
            launchedOn: '2026-11-02T09:12:00Z',
            launchCount: 1,
          },
        ],
        volumes: [],
        securityGroups: [],
        subnets: [],
        keyPairs: [],
        instanceProfiles: [],
      },
    ],
  ])('returns null for %s', (_label, raw) => {
    expect(migrate(raw, EC2_SCHEMA_VERSION)).toBeNull();
  });

  it('returns null for a version this build cannot understand', () => {
    expect(migrate(createState(), EC2_SCHEMA_VERSION + 1)).toBeNull();
    expect(migrate(createState(), 0)).toBeNull();
  });
});
