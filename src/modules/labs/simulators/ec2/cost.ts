/**
 * Curated EC2 catalogue and the monthly cost model.
 *
 * PRICING SOURCE: On-Demand Linux prices for us-east-1, published list prices
 * from https://aws.amazon.com/ec2/pricing/on-demand/ and
 * https://aws.amazon.com/ebs/pricing/ (retrieved 2026-12). Hourly compute is
 * multiplied by 730 hours per month, EBS is billed per GB-month, and a public
 * IPv4 address costs $0.005 per hour — every figure below is a flat rate, the
 * free tier is ignored, and this is an approximation of a bill, not a bill.
 *
 *   t3.micro    2 vCPU /  1 GiB  $0.0104/h  burstable
 *   t3.small    2 vCPU /  2 GiB  $0.0208/h  burstable
 *   t3.medium   2 vCPU /  4 GiB  $0.0416/h  burstable
 *   c5.large    2 vCPU /  4 GiB  $0.0850/h
 *   c7g.large   2 vCPU /  4 GiB  $0.0725/h  arm64
 *   m7i.large   2 vCPU /  8 GiB  $0.1008/h
 *   m7i.xlarge  4 vCPU / 16 GiB  $0.2016/h
 *   r7i.large   2 vCPU / 16 GiB  $0.1260/h  memory optimised
 *
 *   EBS: gp2 $0.10/GB-month, gp3 $0.08, io2 $0.125, st1 $0.045.
 *   Public IPv4: $0.005/hour ($3.65/month).
 */
import type { Ec2State, EbsVolume, EbsVolumeType, InstanceArchitecture } from './types';

export const PRICE_TABLE = {
  hoursPerMonth: 730,
  publicIpv4PerHour: 0.005,
  statement: '730 hours per month, us-east-1 On-Demand list prices',
} as const;

export interface InstanceTypeSpec {
  readonly id: string;
  readonly family: string;
  readonly vcpu: number;
  readonly memoryGiB: number;
  readonly networkGbps: string;
  readonly architecture: InstanceArchitecture;
  readonly hourlyUsd: number;
  /** Burstable types earn CPU credits and throttle when they run out. */
  readonly burstable: boolean;
  readonly note: string;
}

export const INSTANCE_TYPES: Readonly<Record<string, InstanceTypeSpec>> = {
  't3.micro': {
    id: 't3.micro',
    family: 't3',
    vcpu: 2,
    memoryGiB: 1,
    networkGbps: 'Up to 5',
    architecture: 'x86_64',
    hourlyUsd: 0.0104,
    burstable: true,
    note: 'Cheapest burstable type; fine for a spike, wrong for steady CPU',
  },
  't3.small': {
    id: 't3.small',
    family: 't3',
    vcpu: 2,
    memoryGiB: 2,
    networkGbps: 'Up to 5',
    architecture: 'x86_64',
    hourlyUsd: 0.0208,
    burstable: true,
    note: 'Small burstable type for a low-traffic web tier',
  },
  't3.medium': {
    id: 't3.medium',
    family: 't3',
    vcpu: 2,
    memoryGiB: 4,
    networkGbps: 'Up to 5',
    architecture: 'x86_64',
    hourlyUsd: 0.0416,
    burstable: true,
    note: 'Burstable general purpose; CPU credits, not reserved cores',
  },
  'c5.large': {
    id: 'c5.large',
    family: 'c5',
    vcpu: 2,
    memoryGiB: 4,
    networkGbps: 'Up to 10',
    architecture: 'x86_64',
    hourlyUsd: 0.085,
    burstable: false,
    note: 'Compute optimised; batch and encoding work',
  },
  'c7g.large': {
    id: 'c7g.large',
    family: 'c7g',
    vcpu: 2,
    memoryGiB: 4,
    networkGbps: 'Up to 12.5',
    architecture: 'arm64',
    hourlyUsd: 0.0725,
    burstable: false,
    note: 'Graviton compute, cheaper per hour but needs an arm64 AMI',
  },
  'm7i.large': {
    id: 'm7i.large',
    family: 'm7i',
    vcpu: 2,
    memoryGiB: 8,
    networkGbps: 'Up to 12.5',
    architecture: 'x86_64',
    hourlyUsd: 0.1008,
    burstable: false,
    note: 'General purpose balance of compute and memory',
  },
  'm7i.xlarge': {
    id: 'm7i.xlarge',
    family: 'm7i',
    vcpu: 4,
    memoryGiB: 16,
    networkGbps: 'Up to 12.5',
    architecture: 'x86_64',
    hourlyUsd: 0.2016,
    burstable: false,
    note: 'Twice the vCPU and memory of the large',
  },
  'r7i.large': {
    id: 'r7i.large',
    family: 'r7i',
    vcpu: 2,
    memoryGiB: 16,
    networkGbps: 'Up to 12.5',
    architecture: 'x86_64',
    hourlyUsd: 0.126,
    burstable: false,
    note: 'Memory optimised; the honest home for a database',
  },
};

export const INSTANCE_TYPE_IDS: readonly string[] = Object.keys(INSTANCE_TYPES);

export interface AmiSpec {
  readonly id: string;
  readonly label: string;
  readonly architecture: InstanceArchitecture;
  readonly note: string;
}

export const AMIS: readonly AmiSpec[] = [
  {
    id: 'ami-0a1b2c3d4e5f60001',
    label: 'Amazon Linux 2023 (x86_64)',
    architecture: 'x86_64',
    note: 'Current default for x86 instances',
  },
  {
    id: 'ami-0a1b2c3d4e5f60002',
    label: 'Amazon Linux 2023 (arm64)',
    architecture: 'arm64',
    note: 'Required by Graviton instance types',
  },
  {
    id: 'ami-0b2c3d4e5f6000301',
    label: 'Ubuntu 24.04 LTS (x86_64)',
    architecture: 'x86_64',
    note: 'Community AMI, LTS until 2029',
  },
  {
    id: 'ami-0c3d4e5f6000abcde',
    label: 'Debian 12 (x86_64)',
    architecture: 'x86_64',
    note: 'Minimal community image',
  },
];

export function findAmi(amiId: string): AmiSpec | undefined {
  return AMIS.find((ami) => ami.id === amiId);
}

/** EBS price per GB-month, by volume type. */
export const EBS_PRICES: Readonly<Record<EbsVolumeType, number>> = {
  gp2: 0.1,
  gp3: 0.08,
  io2: 0.125,
  st1: 0.045,
};

export const EBS_TYPE_LABELS: Readonly<Record<EbsVolumeType, string>> = {
  gp2: 'General purpose SSD (gp2)',
  gp3: 'General purpose SSD (gp3)',
  io2: 'Provisioned IOPS SSD (io2)',
  st1: 'Throughput optimised HDD (st1)',
};

export const EBS_TYPE_ORDER: readonly EbsVolumeType[] = ['gp3', 'gp2', 'io2', 'st1'];

export interface InstanceCostRow {
  readonly instanceId: string;
  readonly name: string;
  readonly computeUsd: number;
  readonly storageUsd: number;
  readonly ipv4Usd: number;
  readonly totalUsd: number;
}

export interface Ec2CostBreakdown {
  readonly monthlyUsd: number;
  readonly computeUsd: number;
  readonly storageUsd: number;
  readonly ipv4Usd: number;
  /** Storage billed for volumes whose instance is gone. */
  readonly orphanedVolumeUsd: number;
  readonly runningCount: number;
  readonly stoppedCount: number;
  readonly volumeGb: number;
  readonly byInstance: readonly InstanceCostRow[];
}

/** Hourly compute is charged while the instance exists in a billable state. */
export function isBillableCompute(state: Ec2State['instances'][number]['state']): boolean {
  return state === 'running' || state === 'pending';
}

export function computeCost(state: Ec2State): Ec2CostBreakdown {
  let computeUsd = 0;
  let storageUsd = 0;
  let ipv4Usd = 0;
  let orphanedVolumeUsd = 0;
  let volumeGb = 0;
  let runningCount = 0;
  let stoppedCount = 0;

  const storageByInstance = new Map<string, number>();
  for (const volume of state.volumes) {
    const cost = volume.sizeGb * EBS_PRICES[volume.type];
    volumeGb += volume.sizeGb;
    storageUsd += cost;
    if (volume.instanceId === null) {
      orphanedVolumeUsd += cost;
    } else {
      storageByInstance.set(
        volume.instanceId,
        (storageByInstance.get(volume.instanceId) ?? 0) + cost,
      );
    }
  }

  const byInstance: InstanceCostRow[] = [];
  for (const instance of state.instances) {
    const spec = INSTANCE_TYPES[instance.instanceType];
    const instanceComputeUsd = isBillableCompute(instance.state) && spec
      ? spec.hourlyUsd * PRICE_TABLE.hoursPerMonth
      : 0;
    const instanceIpv4Usd = instance.publicIp === null ? 0 : PRICE_TABLE.publicIpv4PerHour * PRICE_TABLE.hoursPerMonth;
    const instanceStorageUsd = storageByInstance.get(instance.id) ?? 0;

    computeUsd += instanceComputeUsd;
    ipv4Usd += instanceIpv4Usd;
    if (instance.state === 'running') runningCount += 1;
    if (instance.state === 'stopped') stoppedCount += 1;

    if (instance.state !== 'terminated') {
      byInstance.push({
        instanceId: instance.id,
        name: instance.name,
        computeUsd: instanceComputeUsd,
        storageUsd: instanceStorageUsd,
        ipv4Usd: instanceIpv4Usd,
        totalUsd: instanceComputeUsd + instanceStorageUsd + instanceIpv4Usd,
      });
    }
  }

  return {
    monthlyUsd: computeUsd + storageUsd + ipv4Usd,
    computeUsd,
    storageUsd,
    ipv4Usd,
    orphanedVolumeUsd,
    runningCount,
    stoppedCount,
    volumeGb,
    byInstance,
  };
}

/** Monthly saving from moving every gp2 volume to gp3 at the same size. */
export function gp2ToGp3SavingUsd(sizeGb: number): number {
  return sizeGb * (EBS_PRICES.gp2 - EBS_PRICES.gp3);
}

/** The monthly storage cost of one volume at its current size and type. */
export function volumeMonthlyUsd(volume: EbsVolume): number {
  return volume.sizeGb * EBS_PRICES[volume.type];
}

/** The hourly compute price of an instance type, or 0 for an unknown type. */
export function hourlyPrice(instanceType: string): number {
  return INSTANCE_TYPES[instanceType]?.hourlyUsd ?? 0;
}
