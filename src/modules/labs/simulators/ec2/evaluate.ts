/**
 * The EC2 report. Pure, deterministic, and independent of any clock.
 *
 * Every finding is checked against live state only: a terminated instance stops
 * producing configuration findings and starts producing history, but its
 * orphaned volumes keep producing cost findings because they keep billing.
 */
import type { Finding, Metric, SimulationResult } from '@simulation/types';
import { createResult } from '@simulation/evaluate';
import { formatCount, formatUsd } from '@lib/format';
import { SIMULATED_ACCOUNT } from '@lib/constants';
import type { Ec2Instance, Ec2State, EbsVolume } from './types';
import {
  azSpread,
  instanceVolumes,
  liveInstances,
  openToWorldSummary,
  productionTagged,
  reachableFromInternet,
} from './domain';
import {
  computeCost,
  gp2ToGp3SavingUsd,
  INSTANCE_TYPES,
  PRICE_TABLE,
  volumeMonthlyUsd,
} from './cost';

const DOCS = {
  az: 'https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/using-regions-availability-zones.html',
  ebsEncryption: 'https://docs.aws.amazon.com/ebs/latest/userguide/encryption-ebs.html',
  ebsDeleteOnTermination:
    'https://docs.aws.amazon.com/ebs/latest/userguide/preserving-volumes-on-termination.html',
  instanceProfiles: 'https://docs.aws.amazon.com/IAM/latest/UserGuide/id_roles_use_switch-role-ec2.html',
  monitoring: 'https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/using-cloudwatch-new.html',
  instanceTypes: 'https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/instance-types.html',
  stopStart: 'https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/Stop_Start.html',
  securityGroupRules: 'https://docs.aws.amazon.com/vpc/latest/userguide/security-group-rules.html',
} as const;

function instanceOf(state: Ec2State, instanceId: string | null): Ec2Instance | undefined {
  return state.instances.find((instance) => instance.id === instanceId);
}

function liveInstanceOf(state: Ec2State, volume: EbsVolume): Ec2Instance | undefined {
  const instance = instanceOf(state, volume.instanceId);
  return instance && instance.state !== 'terminated' ? instance : undefined;
}

function availabilityFindings(state: Ec2State): Finding[] {
  const live = liveInstances(state);
  if (live.length === 0) return [];

  const zones = azSpread(state);
  if (zones.length > 1) {
    return [
      {
        id: 'ec2:multi-az:account',
        area: 'availability',
        severity: 'good',
        title: 'Instances are spread across availability zones',
        detail: `Live instances run in ${zones.join(' and ')}, so the failure of a single availability zone does not take the whole deployment offline.`,
        resourceName: 'account',
        evidence: zones.map((zone) => ({
          label: zone,
          value: `${formatCount(live.filter((instance) => instance.availabilityZone === zone).length)} instances`,
        })),
        docsUrl: DOCS.az,
      },
    ];
  }

  const onlyZone = zones[0] ?? live[0].availabilityZone;
  const unusedZone =
    SIMULATED_ACCOUNT.availabilityZones.find((zone) => zone !== onlyZone) ??
    SIMULATED_ACCOUNT.defaultAz;

  return [
    {
      id: 'ec2:single-az:account',
      area: 'availability',
      severity: 'high',
      title: 'Every live instance runs in the same availability zone',
      detail: `All ${formatCount(live.length)} live instances run in ${onlyZone}. A single availability-zone failure takes the whole deployment offline, which is a single point of failure the architecture was meant to avoid.`,
      fix: `Launch at least one instance in another availability zone such as ${unusedZone}, and put both behind a load balancer.`,
      resourceName: 'account',
      evidence: [
        { label: 'Availability zones in use', value: formatCount(zones.length) },
        { label: 'Zone', value: onlyZone },
      ],
      docsUrl: DOCS.az,
    },
  ];
}

function encryptionFinding(volume: EbsVolume): Finding | null {
  if (volume.encrypted) return null;
  return {
    id: `ec2:unencrypted-volume:${volume.name}`,
    area: 'security',
    severity: 'high',
    title: 'An EBS volume is not encrypted at rest',
    detail: `${volume.name} stores its data unencrypted. Encryption cannot be turned on for an existing volume: it has to be copied into a new encrypted volume or snapshot, so leaving it now means either an outage later or plaintext on disk indefinitely.`,
    fix: 'Snapshot the volume, copy the snapshot with encryption turned on, attach the encrypted replacement, and delete the unencrypted volume.',
    resourceName: volume.name,
    evidence: [
      { label: 'Volume', value: `${formatCount(volume.sizeGb)} GB ${volume.type}` },
      { label: 'Encrypted', value: 'No' },
    ],
    docsUrl: DOCS.ebsEncryption,
  };
}

function profileFinding(instance: Ec2Instance): Finding | null {
  if (instance.state !== 'running' || instance.iamInstanceProfile !== null) return null;
  return {
    id: `ec2:no-iam-profile:${instance.name}`,
    area: 'permission',
    severity: 'medium',
    title: 'A running instance has no IAM instance profile',
    detail: `${instance.name} has no instance profile, so software on it cannot call AWS APIs with a role. The usual workaround — an access key written into a config file — is long-lived, unrotated and readable by anyone who reaches the instance.`,
    fix: 'Create an IAM role for EC2, attach the profile at launch or while running, and remove any stored access keys.',
    resourceName: instance.name,
    evidence: [
      { label: 'Instance profile', value: 'None' },
      { label: 'State', value: instance.state },
    ],
    docsUrl: DOCS.instanceProfiles,
  };
}

function internetExposureFinding(state: Ec2State, instance: Ec2Instance): Finding | null {
  if (!reachableFromInternet(state, instance)) return null;
  const summary = openToWorldSummary(state, instance);
  return {
    id: `ec2:public-open-sg:${instance.name}`,
    area: 'security',
    severity: 'high',
    title: 'A public instance accepts admin traffic from the whole internet',
    detail: `${instance.name} has public address ${instance.publicIp} and a security group that admits administrative traffic from every address. Internet-wide scanning finds an open SSH or RDP port in minutes, and the only thing left protecting it is the password.`,
    fix: 'Narrow the rule to a bastion or VPN range, or remove the inbound rule and use AWS Systems Manager Session Manager instead of SSH.',
    resourceName: instance.name,
    evidence: [
      { label: 'Public address', value: instance.publicIp ?? 'None' },
      ...summary.slice(0, 2).map((line) => ({ label: 'Open rule', value: line })),
    ],
    docsUrl: DOCS.securityGroupRules,
  };
}

function monitoringFinding(instance: Ec2Instance): Finding | null {
  if (instance.state !== 'running' || instance.detailedMonitoring || !productionTagged(instance)) {
    return null;
  }
  return {
    id: `ec2:monitoring-off:${instance.name}`,
    area: 'configuration',
    severity: 'medium',
    title: 'Detailed monitoring is off on a production instance',
    detail: `${instance.name} carries an env=production tag but reports basic monitoring only, one data point every five minutes. A spike shorter than five minutes between samples never appears, and an Auto Scaling group cannot react to it.`,
    fix: 'Turn on detailed monitoring for one-minute metrics, or use a CloudWatch agent for memory and disk, which the hypervisor cannot see.',
    resourceName: instance.name,
    evidence: [
      { label: 'Detailed monitoring', value: 'Off' },
      { label: 'Tag', value: 'env=production' },
    ],
    docsUrl: DOCS.monitoring,
  };
}

function typeMismatchFinding(instance: Ec2Instance): Finding | null {
  if (instance.state === 'terminated') return null;
  const spec = INSTANCE_TYPES[instance.instanceType];
  if (!spec) return null;

  if (
    instance.workload === 'database' &&
    (spec.family.startsWith('t') || spec.family.startsWith('c'))
  ) {
    return {
      id: `ec2:type-mismatch:${instance.name}`,
      area: 'configuration',
      severity: 'medium',
      title: 'A database workload runs on the wrong instance family',
      detail: `${instance.name} is described as a database workload but runs ${spec.id}, which has ${formatCount(spec.memoryGiB)} GiB of memory per ${formatCount(spec.vcpu)} vCPU. Databases are memory-bound first, so a memory-optimised type keeps the working set in RAM instead of paging to disk.`,
      fix: 'Move a database workload to a memory-optimised family such as r7i, and size it by working-set memory rather than by vCPU.',
      resourceName: instance.name,
      evidence: [
        { label: 'Instance type', value: spec.id },
        { label: 'Memory', value: `${formatCount(spec.memoryGiB)} GiB` },
      ],
      docsUrl: DOCS.instanceTypes,
    };
  }

  if (instance.workload === 'batch' && spec.burstable && spec.memoryGiB <= 2) {
    return {
      id: `ec2:type-mismatch:${instance.name}`,
      area: 'configuration',
      severity: 'low',
      title: 'A batch workload runs on a tiny burstable type',
      detail: `${instance.name} is a batch worker on ${spec.id}. Batch work runs at full CPU for minutes at a time, exhausts the CPU credit balance and then throttles, so the job takes longer and costs more than a fixed-performance type.`,
      fix: 'Use a compute-optimised fixed-performance type such as c5.large or c7g.large for batch work.',
      resourceName: instance.name,
      evidence: [
        { label: 'Instance type', value: spec.id },
        { label: 'Burstable', value: 'Yes' },
      ],
      docsUrl: DOCS.instanceTypes,
    };
  }

  return null;
}

function gp2Finding(volume: EbsVolume): Finding | null {
  if (volume.type !== 'gp2') return null;
  const saving = gp2ToGp3SavingUsd(volume.sizeGb);
  return {
    id: `ec2:gp2-volume:${volume.name}`,
    area: 'cost',
    severity: 'medium',
    title: 'A gp2 volume should be gp3',
    detail: `${volume.name} is ${formatCount(volume.sizeGb)} GB of gp2 at $0.10 per GB-month. gp3 is $0.08 per GB-month with a higher baseline of 3,000 IOPS, so the same data costs ${formatUsd(saving)} less every month.`,
    fix: 'Modify the volume type to gp3. The change applies without downtime and the price drops immediately.',
    resourceName: volume.name,
    evidence: [
      { label: 'Size', value: `${formatCount(volume.sizeGb)} GB` },
      { label: 'Monthly saving', value: formatUsd(saving) },
    ],
    docsUrl: 'https://docs.aws.amazon.com/ebs/latest/userguide/general-purpose.html',
  };
}

function orphanedVolumeFinding(volume: EbsVolume): Finding | null {
  if (!volume.orphaned) return null;
  const monthly = volumeMonthlyUsd(volume);
  return {
    id: `ec2:orphaned-volume:${volume.name}`,
    area: 'cost',
    severity: 'high',
    title: 'An orphaned volume is still being billed',
    detail: `${volume.name} outlived the instance it was attached to because delete-on-termination was off, and nothing has reattached or removed it since. The instance is terminated, but the ${formatCount(volume.sizeGb)} GB ${volume.type} volume still costs ${formatUsd(monthly)} every month.`,
    fix: 'Snapshot the volume if the data matters, then delete it, or attach it to a live instance.',
    resourceName: volume.name,
    evidence: [
      { label: 'Volume', value: `${formatCount(volume.sizeGb)} GB ${volume.type}` },
      { label: 'Monthly cost', value: formatUsd(monthly) },
    ],
    docsUrl: DOCS.ebsDeleteOnTermination,
  };
}

function stoppedStorageFinding(state: Ec2State, instance: Ec2Instance): Finding | null {
  if (instance.state !== 'stopped') return null;
  const volumes = instanceVolumes(state, instance.id);
  if (volumes.length === 0) return null;

  const monthly = volumes.reduce((total, volume) => total + volumeMonthlyUsd(volume), 0);

  return {
    id: `ec2:stopped-ebs:${instance.name}`,
    area: 'cost',
    severity: 'low',
    title: 'A stopped instance still bills its EBS volumes',
    detail: `${instance.name} is stopped, so compute billing has ended, but its ${formatCount(volumes.length)} EBS volume${volumes.length === 1 ? '' : 's'} keep costing ${formatUsd(monthly)} a month. Stopping is not the same as terminating: the disks are preserved on purpose.`,
    fix: 'If the instance is kept only for its data, snapshot the volumes, delete them, and terminate the instance.',
    resourceName: instance.name,
    evidence: [
      { label: 'Monthly storage', value: formatUsd(monthly) },
      { label: 'Volumes', value: formatCount(volumes.length) },
    ],
    docsUrl: DOCS.stopStart,
  };
}

function deleteOnTerminationFinding(
  instance: Ec2Instance,
  volume: EbsVolume,
): Finding | null {
  if (instance.workload !== 'temporary' || volume.deleteOnTermination) return null;
  if (instance.state === 'terminated') return null;
  return {
    id: `ec2:delete-on-termination:${volume.name}`,
    area: 'cost',
    severity: 'medium',
    title: 'A temporary instance keeps a volume after termination',
    detail: `${instance.name} is a temporary workload, but ${volume.name} has delete-on-termination off. When the instance is terminated the volume survives detached and keeps billing ${formatUsd(volumeMonthlyUsd(volume))} a month with nothing using it.`,
    fix: 'Turn on delete-on-termination for volumes that hold nothing worth keeping, or snapshot the data first.',
    resourceName: volume.name,
    evidence: [
      { label: 'Workload', value: 'temporary' },
      { label: 'Delete on termination', value: 'Off' },
    ],
    docsUrl: DOCS.ebsDeleteOnTermination,
  };
}

function historyFinding(state: Ec2State): Finding | null {
  const terminated = state.instances.filter((instance) => instance.state === 'terminated');
  if (terminated.length === 0) return null;
  return {
    id: 'ec2:terminated-history:account',
    area: 'configuration',
    severity: 'info',
    title: 'Terminated instances stay in history',
    detail: `${formatCount(terminated.length)} terminated instance${terminated.length === 1 ? '' : 's'} remain listed for audit (${terminated.map((instance) => instance.name).join(', ')}). They no longer run or bill compute, but the record of what was launched and when is kept.`,
    resourceName: 'account',
    evidence: terminated.map((instance) => ({
      label: instance.name,
      value: `Launched ${instance.launchedOn.slice(0, 10)}`,
    })),
    docsUrl: DOCS.stopStart,
  };
}

function volumeFindings(state: Ec2State): Finding[] {
  const findings: Finding[] = [];
  for (const volume of state.volumes) {
    for (const candidate of [
      encryptionFinding(volume),
      gp2Finding(volume),
      orphanedVolumeFinding(volume),
    ]) {
      if (candidate) findings.push(candidate);
    }
    const attached = liveInstanceOf(state, volume);
    if (!attached) continue;
    const keep = deleteOnTerminationFinding(attached, volume);
    if (keep) findings.push(keep);
  }
  return findings;
}

function instanceFindings(state: Ec2State): Finding[] {
  const findings: Finding[] = [];
  for (const instance of state.instances) {
    for (const candidate of [
      profileFinding(instance),
      internetExposureFinding(state, instance),
      monitoringFinding(instance),
      typeMismatchFinding(instance),
      stoppedStorageFinding(state, instance),
    ]) {
      if (candidate) findings.push(candidate);
    }
  }
  return findings;
}

export function evaluate(state: Ec2State): SimulationResult {
  const findings: Finding[] = [
    ...availabilityFindings(state),
    ...instanceFindings(state),
    ...volumeFindings(state),
  ];

  const history = historyFinding(state);
  if (history) findings.push(history);

  if (state.instances.length === 0) {
    findings.push({
      id: 'ec2:no-instances:account',
      area: 'configuration',
      severity: 'info',
      title: 'The account has no instances',
      detail: 'Nothing is running and nothing is billed until an instance is launched.',
      fix: 'Launch an instance into a subnet, attach a security group and an instance profile, and choose an instance type that matches the workload.',
      resourceName: 'account',
      docsUrl: DOCS.instanceTypes,
    });
  }

  const cost = computeCost(state);
  const zones = azSpread(state);
  const live = liveInstances(state);
  const terminatedCount = state.instances.filter((instance) => instance.state === 'terminated').length;

  const metrics: Metric[] = [
    {
      id: 'ec2:cost:monthly',
      label: 'Monthly estimate',
      value: formatUsd(cost.monthlyUsd),
      hint: `Compute ${formatUsd(cost.computeUsd)} + EBS ${formatUsd(cost.storageUsd)} + public IPv4 ${formatUsd(cost.ipv4Usd)}, at ${PRICE_TABLE.statement}`,
    },
    {
      id: 'ec2:cost:compute',
      label: 'Compute',
      value: formatUsd(cost.computeUsd),
      hint: 'Running and pending instances only; a stopped instance bills no compute',
    },
    {
      id: 'ec2:instances:running',
      label: 'Running',
      value: formatCount(cost.runningCount),
      hint: `${formatCount(cost.stoppedCount)} stopped and ${formatCount(terminatedCount)} terminated`,
    },
    {
      id: 'ec2:az:spread',
      label: 'Availability zones',
      value: formatCount(zones.length),
      hint: zones.length > 0 ? zones.join(', ') : 'No live instances',
    },
    {
      id: 'ec2:storage:volume-gb',
      label: 'EBS volume size',
      value: `${formatCount(cost.volumeGb)} GB`,
      hint: `Orphaned volumes cost ${formatUsd(cost.orphanedVolumeUsd)} of that storage bill`,
    },
  ];

  const headline =
    state.instances.length === 0
      ? 'No instances: launch one to start the simulation'
      : `${formatCount(live.length)} live instances in ${formatCount(zones.length)} availability zone${zones.length === 1 ? '' : 's'}, ${formatUsd(cost.monthlyUsd)} per month, ${formatCount(findings.length)} findings`;

  return createResult({ headline, findings, metrics });
}
