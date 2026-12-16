import { describe, expect, it } from 'vitest';
import {
  addVolume,
  attachInstanceProfile,
  attachSecurityGroup,
  detachSecurityGroup,
  detachVolume,
  launchInstance,
  modifyVolume,
  rebootInstance,
  setInstanceTags,
  settleInstanceState,
  startInstance,
  stopInstance,
  terminateInstance,
} from '@modules/labs/simulators/ec2/operations';
import { makeInstance, makeState, makeVolume, stateWith, findingById } from './fixtures';
import { evaluate } from '@modules/labs/simulators/ec2/evaluate';

const LAUNCH = {
  name: 'api-1',
  amiId: 'ami-0a1b2c3d4e5f60001',
  instanceType: 't3.small',
  availabilityZone: 'us-east-1a',
  subnetId: 'subnet-0a1',
  keyPairName: 'playground-key',
  securityGroupIds: ['sg-web'],
  iamInstanceProfile: 'web-instance-role',
  userData: true,
  detailedMonitoring: true,
  workload: 'web',
  volumes: [
    {
      deviceName: '/dev/xvda',
      sizeGb: 8,
      type: 'gp3',
      encrypted: true,
      deleteOnTermination: true,
    },
  ],
} as const;

describe('launchInstance', () => {
  it('creates a pending instance with its root volume attached', () => {
    const outcome = launchInstance(makeState(), LAUNCH);

    expect(outcome.status).toBe('applied');
    expect(outcome.label).toBe('Launched instance');

    const instance = outcome.state.instances[0];
    expect(instance.name).toBe('api-1');
    expect(instance.state).toBe('pending');
    expect(instance.publicIp).toBeNull();
    expect(instance.privateIp).toBe('10.0.1.10');

    const volume = outcome.state.volumes[0];
    expect(volume.instanceId).toBe(instance.id);
    expect(volume.sizeGb).toBe(8);
    expect(volume.deleteOnTermination).toBe(true);
    expect(outcome.detail).toContain('pending');
  });

  it('gives a second instance in the same subnet the next private address', () => {
    const first = launchInstance(makeState(), LAUNCH);
    const second = launchInstance(first.state, { ...LAUNCH, name: 'api-2' });

    expect(second.state.instances[1].privateIp).toBe('10.0.1.11');
  });

  it.each([
    ['an empty name', { name: '   ' }, 'A name is required'],
    ['an unknown instance type', { instanceType: 'm9.enormous' }, 'Unknown instance type'],
    ['an unknown AMI', { amiId: 'ami-nope' }, 'Unknown AMI'],
    ['an unknown availability zone', { availabilityZone: 'us-east-1z' }, 'Availability zone'],
  ])('rejects %s', (_label, patch, reason) => {
    const state = makeState();
    const outcome = launchInstance(state, { ...LAUNCH, ...patch });

    expect(outcome.status).toBe('rejected');
    expect(outcome.detail).toContain(reason);
    expect(outcome.state).toBe(state);
  });

  it('rejects a subnet that lives in a different availability zone', () => {
    const outcome = launchInstance(makeState(), {
      ...LAUNCH,
      availabilityZone: 'us-east-1b',
      subnetId: 'subnet-0a1',
    });

    expect(outcome.status).toBe('rejected');
    expect(outcome.detail).toContain('us-east-1a');
  });

  it('rejects an ARM AMI on an x86 instance type', () => {
    const outcome = launchInstance(makeState(), { ...LAUNCH, amiId: 'ami-0a1b2c3d4e5f60002' });

    expect(outcome.status).toBe('rejected');
    expect(outcome.detail).toContain('arm64');
  });

  it('rejects a launch with no security group and a launch with no root volume', () => {
    const noGroup = launchInstance(makeState(), { ...LAUNCH, securityGroupIds: [] });
    expect(noGroup.status).toBe('rejected');
    expect(noGroup.detail).toContain('at least one security group');

    const noRoot = launchInstance(makeState(), { ...LAUNCH, volumes: [] });
    expect(noRoot.status).toBe('rejected');
    expect(noRoot.detail).toContain('/dev/xvda');
  });

  it('rejects a duplicate name among live instances but allows it after termination', () => {
    const first = launchInstance(makeState(), LAUNCH);
    const duplicate = launchInstance(first.state, LAUNCH);
    expect(duplicate.status).toBe('rejected');
    expect(duplicate.detail).toContain('already in use');

    const terminated = terminateInstance(first.state, first.state.instances[0].id);
    const again = launchInstance(terminated.state, LAUNCH);
    expect(again.status).toBe('applied');
  });
});

describe('lifecycle rules', () => {
  it('cannot start a terminated instance', () => {
    const state = stateWith(makeInstance({ state: 'terminated', publicIp: null }));
    const outcome = startInstance(state, 'i-fixture');

    expect(outcome.status).toBe('rejected');
    expect(outcome.detail).toContain('cannot be started');
    expect(outcome.state).toBe(state);
  });

  it('starts a stopped instance into pending with no public address yet', () => {
    const state = stateWith(makeInstance({ state: 'stopped', publicIp: null }));
    const outcome = startInstance(state, 'i-fixture');

    expect(outcome.status).toBe('applied');
    expect(outcome.state.instances[0].state).toBe('pending');
    expect(outcome.state.instances[0].publicIp).toBeNull();
    expect(outcome.state.instances[0].launchCount).toBe(2);
  });

  it('settles pending into running and assigns a public IPv4 address', () => {
    const state = stateWith(makeInstance({ state: 'pending', publicIp: null }));
    const outcome = settleInstanceState(state, 'i-fixture');

    expect(outcome.status).toBe('applied');
    expect(outcome.state.instances[0].state).toBe('running');
    expect(outcome.state.instances[0].publicIp).not.toBeNull();
  });

  it('stop clears the public IP and keeps every EBS volume', () => {
    const state = stateWith(makeInstance(), makeVolume());
    const outcome = stopInstance(state, 'i-fixture');

    expect(outcome.status).toBe('applied');
    expect(outcome.state.instances[0].state).toBe('stopping');
    expect(outcome.state.instances[0].publicIp).toBeNull();
    expect(outcome.state.volumes).toHaveLength(1);
    expect(outcome.detail).toContain('EBS volumes are kept');

    const stopped = settleInstanceState(outcome.state, 'i-fixture');
    expect(stopped.state.instances[0].state).toBe('stopped');
    expect(stopped.state.volumes).toHaveLength(1);
  });

  it('rejects stopping an instance that is not running', () => {
    const stopped = stopInstance(stateWith(makeInstance({ state: 'stopped', publicIp: null })), 'i-fixture');
    expect(stopped.status).toBe('rejected');
    expect(stopped.detail).toContain('stopped');
  });

  it('reboots a running instance and keeps its address', () => {
    const outcome = rebootInstance(stateWith(makeInstance()), 'i-fixture');

    expect(outcome.status).toBe('applied');
    expect(outcome.state.instances[0].state).toBe('running');
    expect(outcome.state.instances[0].publicIp).toBe('54.86.12.34');
    expect(outcome.detail).toContain('instance-store');
  });

  it('rejects a reboot of a stopped instance', () => {
    const outcome = rebootInstance(
      stateWith(makeInstance({ state: 'stopped', publicIp: null })),
      'i-fixture',
    );
    expect(outcome.status).toBe('rejected');
  });

  it('replaces tags, which changes whether the instance counts as production', () => {
    const state = stateWith(makeInstance({ detailedMonitoring: false }));
    expect(findingById(evaluate(state), 'ec2:monitoring-off:fixture-web')).toBeDefined();

    const retagged = setInstanceTags(state, 'i-fixture', [{ key: 'env', value: 'dev' }]);

    expect(retagged.status).toBe('applied');
    expect(retagged.state.instances[0].tags).toEqual([{ key: 'env', value: 'dev' }]);
    expect(
      findingById(evaluate(retagged.state), 'ec2:monitoring-off:fixture-web'),
    ).toBeUndefined();
  });

  it('rejects duplicate tag keys', () => {
    const outcome = setInstanceTags(stateWith(makeInstance()), 'i-fixture', [
      { key: 'env', value: 'production' },
      { key: 'Env', value: 'dev' },
    ]);

    expect(outcome.status).toBe('rejected');
    expect(outcome.detail).toContain('used twice');
  });

  it('removes a terminated instance from the live list and keeps it as history', () => {
    const state = stateWith(makeInstance(), makeVolume());
    const outcome = terminateInstance(state, 'i-fixture');

    expect(outcome.status).toBe('applied');
    expect(outcome.state.instances).toHaveLength(1);
    expect(outcome.state.instances[0].state).toBe('terminated');
    expect(outcome.state.instances[0].publicIp).toBeNull();
    expect(outcome.state.volumes).toHaveLength(0);
    expect(outcome.detail).toContain('history');
  });

  it('orphans a volume that is not deleted on termination', () => {
    const state = stateWith(makeInstance(), makeVolume({ deleteOnTermination: false }));
    const outcome = terminateInstance(state, 'i-fixture');

    expect(outcome.state.volumes).toHaveLength(1);
    expect(outcome.state.volumes[0].instanceId).toBeNull();
    expect(outcome.state.volumes[0].orphaned).toBe(true);
    expect(outcome.detail).toContain('still billed');
  });

  it('rejects terminating an instance twice', () => {
    const terminated = terminateInstance(stateWith(makeInstance()), 'i-fixture');
    const again = terminateInstance(terminated.state, 'i-fixture');

    expect(again.status).toBe('rejected');
    expect(again.detail).toContain('already terminated');
  });

  it('rejects an unknown instance id', () => {
    const outcome = startInstance(makeState(), 'i-missing');
    expect(outcome.status).toBe('rejected');
    expect(outcome.detail).toContain('not found');
  });
});

describe('configuration operations', () => {
  it('attaches an instance profile only when it exists', () => {
    const missing = attachInstanceProfile(makeState({ instances: [makeInstance({ iamInstanceProfile: null })] }), 'i-fixture', 'nope-role');
    expect(missing.status).toBe('rejected');
    expect(missing.detail).toContain('not found');

    const state = stateWith(makeInstance({ iamInstanceProfile: null }));
    const attached = attachInstanceProfile(state, 'i-fixture', 'web-instance-role');
    expect(attached.status).toBe('applied');
    expect(attached.state.instances[0].iamInstanceProfile).toBe('web-instance-role');
  });

  it('rejects configuration changes on a terminated instance', () => {
    const state = stateWith(makeInstance({ state: 'terminated', publicIp: null }));
    const outcome = attachInstanceProfile(state, 'i-fixture', 'web-instance-role');

    expect(outcome.status).toBe('rejected');
    expect(outcome.detail).toContain('terminated');
  });

  it('rejects a duplicate or unknown security group and refuses to detach the last one', () => {
    const duplicate = attachSecurityGroup(stateWith(makeInstance()), 'i-fixture', 'sg-web');
    expect(duplicate.status).toBe('rejected');
    expect(duplicate.detail).toContain('already attached');

    const unknown = attachSecurityGroup(stateWith(makeInstance()), 'i-fixture', 'sg-admin');
    expect(unknown.status).toBe('rejected');
    expect(unknown.detail).toContain('not found');

    const last = detachSecurityGroup(stateWith(makeInstance()), 'i-fixture', 'sg-web');
    expect(last.status).toBe('rejected');
    expect(last.detail).toContain('last security group');
  });

  it('adds an encrypted volume and refuses to change encryption afterwards', () => {
    const state = stateWith(makeInstance(), makeVolume());
    const added = addVolume(state, 'i-fixture', {
      deviceName: '/dev/xvdf',
      sizeGb: 100,
      type: 'gp3',
      encrypted: true,
      deleteOnTermination: false,
    });

    expect(added.status).toBe('applied');
    expect(added.state.volumes).toHaveLength(2);

    const volumeId = added.state.volumes[1].id;
    const reEncrypt = modifyVolume(added.state, volumeId, { encrypted: false });
    expect(reEncrypt.status).toBe('rejected');
    expect(reEncrypt.detail).toContain('Encryption cannot be changed');

    const grown = modifyVolume(added.state, volumeId, { sizeGb: 200, type: 'gp2' });
    expect(grown.status).toBe('applied');
    expect(grown.state.volumes[1].sizeGb).toBe(200);
    expect(grown.state.volumes[1].type).toBe('gp2');
    expect(grown.detail).toContain('without downtime');
  });

  it('refuses to shrink a volume', () => {
    const state = stateWith(makeInstance(), makeVolume({ sizeGb: 100 }));
    const outcome = modifyVolume(state, 'vol-fixture', { sizeGb: 50 });

    expect(outcome.status).toBe('rejected');
    expect(outcome.detail).toContain('only grow');
  });

  it('detaches a volume into the orphaned state', () => {
    const state = stateWith(makeInstance(), makeVolume());
    const outcome = detachVolume(state, 'vol-fixture');

    expect(outcome.status).toBe('applied');
    expect(outcome.state.volumes[0].orphaned).toBe(true);
    expect(outcome.state.volumes[0].instanceId).toBeNull();
    expect(outcome.detail).toContain('billing');
  });
});
