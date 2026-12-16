/**
 * Every operation the EC2 workspace can perform, as pure functions.
 *
 * Lifecycle is modelled as a small state machine with real AWS rules: a
 * terminated instance can never start again, stopping releases the public IPv4
 * address and discards instance-store data while keeping EBS, and terminating
 * deletes only the volumes marked delete-on-termination.
 */
import { createId, validateResourceName } from '@lib/ids';
import { SIMULATED_ACCOUNT } from '@lib/constants';
import { formatCount } from '@lib/format';
import type {
  EbsVolume,
  EbsVolumeType,
  Ec2Instance,
  Ec2State,
  OperationOutcome,
  WorkloadHint,
} from './types';
import { AMIS, EBS_PRICES, findAmi, INSTANCE_TYPES } from './cost';
import { instanceVolumes, subnetFor } from './domain';
import { SIMULATION_EPOCH } from './state';

const ROOT_DEVICE = '/dev/xvda';

const MAX_SIZE_BY_TYPE: Readonly<Record<EbsVolumeType, number>> = {
  gp2: 16_384,
  gp3: 16_384,
  io2: 65_536,
  st1: 16_384,
};

function rejected(state: Ec2State, label: string, detail: string): OperationOutcome {
  return { status: 'rejected', state, label, detail };
}

function applied(state: Ec2State, label: string, detail: string): OperationOutcome {
  return { status: 'applied', state, label, detail };
}

function findInstance(state: Ec2State, instanceId: string): Ec2Instance | undefined {
  return state.instances.find((instance) => instance.id === instanceId);
}

function replaceInstance(state: Ec2State, instance: Ec2Instance): Ec2State {
  return {
    ...state,
    instances: state.instances.map((existing) =>
      existing.id === instance.id ? instance : existing,
    ),
  };
}

function hashString(value: string): number {
  let hash = 0;
  for (let index = 0; index < value.length; index += 1) {
    hash = (Math.imul(hash, 31) + value.charCodeAt(index)) % 1_000_003;
  }
  return hash;
}

/**
 * A new public IPv4 address for each start, derived from the instance id and the
 * launch count. Simulated, but deterministic: the same state always produces the
 * same address, so the report and the tests stay stable.
 */
export function derivePublicIp(instanceId: string, launchCount: number): string {
  const hash = hashString(instanceId);
  const second = 80 + ((hash + launchCount * 37) % 100);
  const third = ((hash * 7 + launchCount * 13) % 250) + 1;
  const fourth = ((hash * 11 + launchCount * 17) % 254) + 1;
  return `54.${second}.${third}.${fourth}`;
}

function nextPrivateIp(state: Ec2State, subnetId: string): string {
  const subnet = subnetFor(state, subnetId);
  const prefix = subnet ? subnet.cidr.split('/')[0].split('.').slice(0, 3).join('.') : '10.0.1';
  const used = state.instances.filter(
    (instance) => instance.subnetId === subnetId && instance.state !== 'terminated',
  ).length;
  return `${prefix}.${10 + used}`;
}

export interface NewVolumeInput {
  readonly deviceName: string;
  readonly sizeGb: number;
  readonly type: EbsVolumeType;
  readonly encrypted: boolean;
  readonly deleteOnTermination: boolean;
}

export interface LaunchInstanceInput {
  readonly name: string;
  readonly amiId: string;
  readonly instanceType: string;
  readonly availabilityZone: string;
  readonly subnetId: string;
  readonly keyPairName: string | null;
  readonly securityGroupIds: readonly string[];
  readonly iamInstanceProfile: string | null;
  readonly userData: boolean;
  readonly detailedMonitoring: boolean;
  readonly workload: WorkloadHint;
  readonly volumes: readonly NewVolumeInput[];
  readonly tags?: readonly { readonly key: string; readonly value: string }[];
  /** The simulator clock, injectable so tests never depend on wall time. */
  readonly launchedOn?: string;
}

function volumeProblem(volumes: readonly NewVolumeInput[]): string | null {
  if (volumes.length === 0) {
    return 'A launch needs at least one volume, with the root volume on /dev/xvda';
  }
  if (!volumes.some((volume) => volume.deviceName === ROOT_DEVICE)) {
    return 'A launch needs a root volume on /dev/xvda';
  }

  const devices = new Set<string>();
  for (const volume of volumes) {
    if (devices.has(volume.deviceName)) {
      return `Device ${volume.deviceName} is used by more than one volume`;
    }
    devices.add(volume.deviceName);
    if (!(volume.type in EBS_PRICES)) return `Unknown volume type ${volume.type}`;
    if (!Number.isInteger(volume.sizeGb) || volume.sizeGb < 1) {
      return 'Volume size must be at least 1 GB';
    }
    if (volume.sizeGb > MAX_SIZE_BY_TYPE[volume.type]) {
      return `A ${volume.type} volume is limited to ${formatCount(MAX_SIZE_BY_TYPE[volume.type])} GB`;
    }
  }
  return null;
}

export function launchInstance(state: Ec2State, input: LaunchInstanceInput): OperationOutcome {
  const label = 'Launch instance';
  const name = input.name.trim();

  const nameCheck = validateResourceName(name);
  if (!nameCheck.ok) return rejected(state, label, nameCheck.reason);

  const duplicate = state.instances.some(
    (instance) => instance.state !== 'terminated' && instance.name.toLowerCase() === name.toLowerCase(),
  );
  if (duplicate) {
    return rejected(state, label, `The name "${name}" is already in use by a live instance`);
  }

  const instanceType = INSTANCE_TYPES[input.instanceType];
  if (!instanceType) {
    return rejected(
      state,
      label,
      `Unknown instance type ${input.instanceType}. Pick one of the curated types in the catalogue.`,
    );
  }

  const ami = findAmi(input.amiId);
  if (!ami) {
    return rejected(state, label, `Unknown AMI ${input.amiId}. Pick one of the curated images.`);
  }
  if (ami.architecture !== instanceType.architecture) {
    return rejected(
      state,
      label,
      `${ami.label} is an ${ami.architecture} image and ${instanceType.id} is an ${instanceType.architecture} instance type; the architectures must match.`,
    );
  }

  if (!(SIMULATED_ACCOUNT.availabilityZones as readonly string[]).includes(input.availabilityZone)) {
    return rejected(
      state,
      label,
      `Availability zone ${input.availabilityZone} is not part of this simulated account. Choose ${SIMULATED_ACCOUNT.availabilityZones.join(', ')}.`,
    );
  }

  const subnet = subnetFor(state, input.subnetId);
  if (!subnet) return rejected(state, label, `Subnet ${input.subnetId} was not found`);
  if (subnet.az !== input.availabilityZone) {
    return rejected(
      state,
      label,
      `Subnet ${subnet.id} lives in ${subnet.az}, which is not ${input.availabilityZone}. An instance can only launch into a subnet in its own availability zone.`,
    );
  }

  if (input.securityGroupIds.length === 0) {
    return rejected(state, label, 'Attach at least one security group: an instance with none receives no traffic');
  }
  const unknownGroup = input.securityGroupIds.find(
    (groupId) => !state.securityGroups.some((group) => group.id === groupId),
  );
  if (unknownGroup) return rejected(state, label, `Security group ${unknownGroup} was not found`);

  if (input.iamInstanceProfile !== null && !state.instanceProfiles.includes(input.iamInstanceProfile)) {
    return rejected(state, label, `Instance profile ${input.iamInstanceProfile} was not found`);
  }

  const volumesProblem = volumeProblem(input.volumes);
  if (volumesProblem) return rejected(state, label, volumesProblem);

  const instance: Ec2Instance = {
    id: createId('i'),
    name,
    amiId: input.amiId,
    instanceType: input.instanceType,
    availabilityZone: input.availabilityZone,
    subnetId: input.subnetId,
    keyPairName: input.keyPairName,
    securityGroupIds: input.securityGroupIds,
    iamInstanceProfile: input.iamInstanceProfile,
    userData: input.userData,
    detailedMonitoring: input.detailedMonitoring,
    state: 'pending',
    publicIp: null,
    privateIp: nextPrivateIp(state, input.subnetId),
    workload: input.workload,
    tags: input.tags ?? [],
    launchedOn: input.launchedOn ?? SIMULATION_EPOCH,
    launchCount: 1,
  };

  const volumes: EbsVolume[] = input.volumes.map((volume) => ({
    id: createId('vol'),
    name: volume.deviceName === ROOT_DEVICE ? `${name}-root` : `${name}-${volume.deviceName.replace('/dev/', '')}`,
    deviceName: volume.deviceName,
    sizeGb: volume.sizeGb,
    type: volume.type,
    encrypted: volume.encrypted,
    deleteOnTermination: volume.deleteOnTermination,
    instanceId: instance.id,
    orphaned: false,
  }));

  return applied(
    { ...state, instances: [...state.instances, instance], volumes: [...state.volumes, ...volumes] },
    'Launched instance',
    `Launched ${name} as ${input.instanceType} in ${input.availabilityZone}. The instance is pending and becomes running when the boot completes; compute billing starts now.`,
  );
}

export function startInstance(state: Ec2State, instanceId: string): OperationOutcome {
  const label = 'Start instance';
  const instance = findInstance(state, instanceId);
  if (!instance) return rejected(state, label, `Instance ${instanceId} was not found`);

  switch (instance.state) {
    case 'terminated':
      return rejected(
        state,
        label,
        'A terminated instance cannot be started: its root volume and instance store are gone. Launch a new instance instead.',
      );
    case 'running':
      return rejected(state, label, `${instance.name} is already running`);
    case 'pending':
      return rejected(state, label, `${instance.name} is still pending; wait for it to reach running`);
    case 'stopping':
      return rejected(state, label, `${instance.name} is stopping; wait for it to reach stopped`);
    case 'stopped':
      break;
  }

  return applied(
    replaceInstance(state, {
      ...instance,
      state: 'pending',
      publicIp: null,
      launchCount: instance.launchCount + 1,
    }),
    'Started instance',
    `Starting ${instance.name}. It boots into a pending state and gets a new public IPv4 address when it reaches running.`,
  );
}

export function stopInstance(state: Ec2State, instanceId: string): OperationOutcome {
  const label = 'Stop instance';
  const instance = findInstance(state, instanceId);
  if (!instance) return rejected(state, label, `Instance ${instanceId} was not found`);

  if (instance.state === 'terminated') return rejected(state, label, 'A terminated instance cannot be stopped');
  if (instance.state === 'stopped') return rejected(state, label, `${instance.name} is already stopped`);
  if (instance.state !== 'running') {
    return rejected(state, label, `${instance.name} is ${instance.state}; only a running instance can stop`);
  }

  return applied(
    replaceInstance(state, { ...instance, state: 'stopping', publicIp: null }),
    'Stopped instance',
    `Stopping ${instance.name}: the public IPv4 address is released and instance-store data is discarded. EBS volumes are kept and keep billing.`,
  );
}

export function rebootInstance(state: Ec2State, instanceId: string): OperationOutcome {
  const label = 'Reboot instance';
  const instance = findInstance(state, instanceId);
  if (!instance) return rejected(state, label, `Instance ${instanceId} was not found`);
  if (instance.state !== 'running') {
    return rejected(
      state,
      label,
      `Only a running instance can reboot; ${instance.name} is ${instance.state}`,
    );
  }

  return applied(
    replaceInstance(state, instance),
    'Rebooted instance',
    `Rebooted ${instance.name}. The public IPv4 address and EBS volumes survive; anything written to instance-store is lost.`,
  );
}

/**
 * Finish an in-flight lifecycle transition. The workspace calls this after a
 * short delay so the UI can show pending and stopping, but nothing here reads a
 * clock and `evaluate` never sees an intermediate state it cannot reason about.
 */
export function settleInstanceState(state: Ec2State, instanceId: string): OperationOutcome {
  const label = 'Settle instance state';
  const instance = findInstance(state, instanceId);
  if (!instance) return rejected(state, label, `Instance ${instanceId} was not found`);

  if (instance.state === 'pending') {
    const running: Ec2Instance = {
      ...instance,
      state: 'running',
      publicIp: derivePublicIp(instance.id, instance.launchCount),
    };
    return applied(
      replaceInstance(state, running),
      'Instance running',
      `${instance.name} is running with public address ${running.publicIp} and private address ${instance.privateIp}.`,
    );
  }

  if (instance.state === 'stopping') {
    return applied(
      replaceInstance(state, { ...instance, state: 'stopped' }),
      'Instance stopped',
      `${instance.name} is stopped. Compute billing has ended; its EBS volumes are still billed.`,
    );
  }

  return applied(state, label, `${instance.name} has no lifecycle transition to settle`);
}

export function terminateInstance(state: Ec2State, instanceId: string): OperationOutcome {
  const label = 'Terminate instance';
  const instance = findInstance(state, instanceId);
  if (!instance) return rejected(state, label, `Instance ${instanceId} was not found`);
  if (instance.state === 'terminated') {
    return rejected(state, label, `${instance.name} is already terminated`);
  }

  const volumes = instanceVolumes(state, instanceId);
  const removed = volumes.filter((volume) => volume.deleteOnTermination);
  const retained = volumes.filter((volume) => !volume.deleteOnTermination);
  const retainedNames = retained.map((volume) => volume.name).join(', ');

  const nextVolumes = state.volumes
    .filter((volume) => !removed.some((candidate) => candidate.id === volume.id))
    .map((volume) =>
      volume.instanceId === instanceId ? { ...volume, instanceId: null, orphaned: true } : volume,
    );

  return applied(
    {
      ...state,
      instances: state.instances.map((candidate) =>
        candidate.id === instanceId
          ? { ...candidate, state: 'terminated', publicIp: null }
          : candidate,
      ),
      volumes: nextVolumes,
    },
    'Terminated instance',
    retained.length > 0
      ? `Terminated ${instance.name}. ${formatCount(removed.length)} volume${removed.length === 1 ? '' : 's'} deleted with the instance; ${retainedNames} was kept because delete-on-termination is off and is still billed as an orphaned volume. The instance remains in history for audit.`
      : `Terminated ${instance.name}. Every volume was deleted with it, compute and storage billing stopped, and the instance remains in history for audit.`,
  );
}

export function setDetailedMonitoring(
  state: Ec2State,
  instanceId: string,
  enabled: boolean,
): OperationOutcome {
  const label = enabled ? 'Enable detailed monitoring' : 'Disable detailed monitoring';
  const instance = findInstance(state, instanceId);
  if (!instance) return rejected(state, label, `Instance ${instanceId} was not found`);
  if (instance.state === 'terminated') {
    return rejected(state, label, 'A terminated instance cannot change its monitoring settings');
  }

  return applied(
    replaceInstance(state, { ...instance, detailedMonitoring: enabled }),
    enabled ? 'Enabled detailed monitoring' : 'Disabled detailed monitoring',
    enabled
      ? `Detailed monitoring is on for ${instance.name}: CloudWatch receives metrics every minute instead of every five, billed per metric.`
      : `Detailed monitoring is off for ${instance.name}: metrics arrive every five minutes, which hides short spikes.`,
  );
}

export function attachInstanceProfile(
  state: Ec2State,
  instanceId: string,
  profileName: string | null,
): OperationOutcome {
  const label = profileName === null ? 'Detach IAM instance profile' : 'Attach IAM instance profile';
  const instance = findInstance(state, instanceId);
  if (!instance) return rejected(state, label, `Instance ${instanceId} was not found`);
  if (instance.state === 'terminated') {
    return rejected(state, label, 'A terminated instance has no profile to change');
  }
  if (profileName !== null && !state.instanceProfiles.includes(profileName)) {
    return rejected(state, label, `Instance profile ${profileName} was not found in this account`);
  }

  return applied(
    replaceInstance(state, { ...instance, iamInstanceProfile: profileName }),
    profileName === null ? 'Detached IAM instance profile' : 'Attached IAM instance profile',
    profileName === null
      ? `${instance.name} now has no instance profile: software on it cannot call AWS APIs with a role.`
      : `${instance.name} uses ${profileName}. Credentials are delivered through instance metadata and rotate automatically, so no access key is stored on disk.`,
  );
}

export function setInstanceWorkload(
  state: Ec2State,
  instanceId: string,
  workload: WorkloadHint,
): OperationOutcome {  const label = 'Set workload';
  const instance = findInstance(state, instanceId);
  if (!instance) return rejected(state, label, `Instance ${instanceId} was not found`);

  return applied(
    replaceInstance(state, { ...instance, workload }),
    'Updated workload',
    `${instance.name} is described as a ${workload} workload, which changes how its instance type and volumes are judged.`,
  );
}

export function setInstanceTags(
  state: Ec2State,
  instanceId: string,
  tags: readonly { readonly key: string; readonly value: string }[],
): OperationOutcome {
  const label = 'Set tags';
  const instance = findInstance(state, instanceId);
  if (!instance) return rejected(state, label, `Instance ${instanceId} was not found`);

  const cleaned = tags
    .map((tag) => ({ key: tag.key.trim(), value: tag.value.trim() }))
    .filter((tag) => tag.key.length > 0);
  const keys = new Set<string>();
  for (const tag of cleaned) {
    const normalised = tag.key.toLowerCase();
    if (keys.has(normalised)) {
      return rejected(state, label, `Tags need unique keys; "${tag.key}" is used twice`);
    }
    keys.add(normalised);
  }

  return applied(
    replaceInstance(state, { ...instance, tags: cleaned }),
    'Updated tags',
    cleaned.length === 0
      ? `${instance.name} has no tags, so no tag-based policy, cost allocation or monitoring rule can see it.`
      : `${instance.name} carries ${formatCount(cleaned.length)} tag${cleaned.length === 1 ? '' : 's'}: ${cleaned
          .map((tag) => `${tag.key}=${tag.value}`)
          .join(', ')}. Tag-based findings and cost allocation use these immediately.`,
  );
}

export function attachSecurityGroup(
  state: Ec2State,
  instanceId: string,
  groupId: string,
): OperationOutcome {  const label = 'Attach security group';
  const instance = findInstance(state, instanceId);
  if (!instance) return rejected(state, label, `Instance ${instanceId} was not found`);
  if (instance.state === 'terminated') {
    return rejected(state, label, 'A terminated instance cannot take another security group');
  }
  if (!state.securityGroups.some((group) => group.id === groupId)) {
    return rejected(state, label, `Security group ${groupId} was not found`);
  }
  if (instance.securityGroupIds.includes(groupId)) {
    return rejected(state, label, `${groupId} is already attached to ${instance.name}`);
  }

  return applied(
    replaceInstance(state, { ...instance, securityGroupIds: [...instance.securityGroupIds, groupId] }),
    'Attached security group',
    `Attached ${groupId} to ${instance.name}. All attached groups are evaluated together, and any one of them can allow traffic.`,
  );
}

export function detachSecurityGroup(
  state: Ec2State,
  instanceId: string,
  groupId: string,
): OperationOutcome {
  const label = 'Detach security group';
  const instance = findInstance(state, instanceId);
  if (!instance) return rejected(state, label, `Instance ${instanceId} was not found`);
  if (!instance.securityGroupIds.includes(groupId)) {
    return rejected(state, label, `${groupId} is not attached to ${instance.name}`);
  }
  if (instance.securityGroupIds.length === 1) {
    return rejected(
      state,
      label,
      `${groupId} is the last security group on ${instance.name}; an instance needs at least one`,
    );
  }

  return applied(
    replaceInstance(state, {
      ...instance,
      securityGroupIds: instance.securityGroupIds.filter((candidate) => candidate !== groupId),
    }),
    'Detached security group',
    `Detached ${groupId} from ${instance.name}.`,
  );
}

export type AddVolumeInput = NewVolumeInput;

export function addVolume(
  state: Ec2State,
  instanceId: string,
  input: AddVolumeInput,
): OperationOutcome {
  const label = 'Attach volume';
  const instance = findInstance(state, instanceId);
  if (!instance) return rejected(state, label, `Instance ${instanceId} was not found`);
  if (instance.state === 'terminated') {
    return rejected(state, label, 'A terminated instance cannot take another volume');
  }
  if (!(input.type in EBS_PRICES)) return rejected(state, label, `Unknown volume type ${input.type}`);
  if (!Number.isInteger(input.sizeGb) || input.sizeGb < 1) {
    return rejected(state, label, 'Volume size must be at least 1 GB');
  }
  if (input.sizeGb > MAX_SIZE_BY_TYPE[input.type]) {
    return rejected(
      state,
      label,
      `A ${input.type} volume is limited to ${formatCount(MAX_SIZE_BY_TYPE[input.type])} GB`,
    );
  }
  if (instanceVolumes(state, instanceId).some((volume) => volume.deviceName === input.deviceName)) {
    return rejected(state, label, `Device ${input.deviceName} is already in use on ${instance.name}`);
  }

  const volume: EbsVolume = {
    id: createId('vol'),
    name: `${instance.name}-${input.deviceName.replace('/dev/', '')}`,
    deviceName: input.deviceName,
    sizeGb: input.sizeGb,
    type: input.type,
    encrypted: input.encrypted,
    deleteOnTermination: input.deleteOnTermination,
    instanceId,
    orphaned: false,
  };

  return applied(
    { ...state, volumes: [...state.volumes, volume] },
    'Attached volume',
    `Attached ${formatCount(input.sizeGb)} GB ${input.type} at ${input.deviceName} on ${instance.name}. ${
      input.encrypted ? 'The volume is encrypted at rest' : 'The volume is unencrypted; encryption cannot be added later'
    }, and delete-on-termination is ${input.deleteOnTermination ? 'on' : 'off'}.`,
  );
}

export interface ModifyVolumeInput {
  readonly sizeGb?: number;
  readonly type?: EbsVolumeType;
  readonly encrypted?: boolean;
  readonly deleteOnTermination?: boolean;
}

export function modifyVolume(
  state: Ec2State,
  volumeId: string,
  patch: ModifyVolumeInput,
): OperationOutcome {
  const label = 'Modify volume';
  const volume = state.volumes.find((candidate) => candidate.id === volumeId);
  if (!volume) return rejected(state, label, `Volume ${volumeId} was not found`);
  if (volume.orphaned) {
    return rejected(state, label, `Volume ${volume.name} is not attached to an instance`);
  }
  if (patch.encrypted !== undefined && patch.encrypted !== volume.encrypted) {
    return rejected(
      state,
      label,
      'Encryption cannot be changed on an existing volume. Snapshot it, copy the snapshot with encryption, and attach the restored volume.',
    );
  }
  const type = patch.type ?? volume.type;
  const sizeGb = patch.sizeGb ?? volume.sizeGb;
  if (!Number.isInteger(sizeGb) || sizeGb < 1) {
    return rejected(state, label, 'Volume size must be at least 1 GB');
  }
  if (sizeGb < volume.sizeGb) {
    return rejected(state, label, 'EBS volumes can only grow: shrinking is not possible');
  }
  if (sizeGb > MAX_SIZE_BY_TYPE[type]) {
    return rejected(
      state,
      label,
      `A ${type} volume is limited to ${formatCount(MAX_SIZE_BY_TYPE[type])} GB`,
    );
  }

  const next: EbsVolume = {
    ...volume,
    sizeGb,
    type,
    deleteOnTermination: patch.deleteOnTermination ?? volume.deleteOnTermination,
  };

  return applied(
    { ...state, volumes: state.volumes.map((candidate) => (candidate.id === volumeId ? next : candidate)) },
    'Modified volume',
    `Volume ${volume.name} is now ${formatCount(sizeGb)} GB ${type}${
      patch.deleteOnTermination !== undefined
        ? ` with delete-on-termination ${patch.deleteOnTermination ? 'on' : 'off'}`
        : ''
    }. Type and size changes apply without downtime: the modification runs in the background.`,
  );
}

export function detachVolume(state: Ec2State, volumeId: string): OperationOutcome {
  const label = 'Detach volume';
  const volume = state.volumes.find((candidate) => candidate.id === volumeId);
  if (!volume) return rejected(state, label, `Volume ${volumeId} was not found`);
  if (volume.orphaned) return rejected(state, label, `Volume ${volume.name} is already detached`);

  return applied(
    {
      ...state,
      volumes: state.volumes.map((candidate) =>
        candidate.id === volumeId ? { ...candidate, instanceId: null, orphaned: true } : candidate,
      ),
    },
    'Detached volume',
    `Detached ${volume.name}. The data survives, but the volume keeps billing ${formatCount(
      volume.sizeGb,
    )} GB every month until it is deleted or reattached.`,
  );
}

/** Every AMI id the launch form offers. Exported for the workspace. */
export const AMI_IDS: readonly string[] = AMIS.map((ami) => ami.id);
