/**
 * Amazon EC2 simulator state.
 *
 * Instances, volumes and security groups are plain records so the whole graph
 * can be persisted and evaluated without a DOM. Lifecycle state is an explicit
 * finite string rather than a boolean, because the interesting rules live in the
 * transitions: stop clears the public address, terminate can never start again.
 */
import type { TraceResult } from '@simulation/types';
import type { Tag } from '@lib/validation';

export type InstanceStateName = 'pending' | 'running' | 'stopping' | 'stopped' | 'terminated';

export type EbsVolumeType = 'gp2' | 'gp3' | 'io2' | 'st1';

export type InstanceArchitecture = 'x86_64' | 'arm64';

/** What the instance is for; the evaluation compares the type against this. */
export type WorkloadHint = 'web' | 'batch' | 'database' | 'temporary';

export interface EbsVolume {
  readonly id: string;
  /** Display name, e.g. `web-2-root`. */
  readonly name: string;
  readonly deviceName: string;
  readonly sizeGb: number;
  readonly type: EbsVolumeType;
  readonly encrypted: boolean;
  readonly deleteOnTermination: boolean;
  /** `null` once the volume is detached or its instance was terminated. */
  readonly instanceId: string | null;
  /** True when this volume outlived its instance and is still billed. */
  readonly orphaned: boolean;
}

export interface Ec2Instance {
  readonly id: string;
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
  readonly state: InstanceStateName;
  /** Released on stop and on terminate; reassigned when the instance starts again. */
  readonly publicIp: string | null;
  readonly privateIp: string;
  readonly workload: WorkloadHint;
  readonly tags: readonly Tag[];
  /** ISO date, fixed at launch: history rows must not depend on a clock. */
  readonly launchedOn: string;
  /** How many times the instance has been started; seeds the simulated public IP. */
  readonly launchCount: number;
}

export interface SecurityGroupRule {
  readonly id: string;
  readonly protocol: 'tcp' | 'udp' | 'icmp' | '-1';
  readonly fromPort: number;
  readonly toPort: number;
  /** Source CIDR; `0.0.0.0/0` is the whole internet. */
  readonly cidr: string;
}

export interface SecurityGroup {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly ingress: readonly SecurityGroupRule[];
}

export interface Subnet {
  readonly id: string;
  readonly az: string;
  readonly cidr: string;
}

export interface Ec2State {
  readonly instances: readonly Ec2Instance[];
  readonly volumes: readonly EbsVolume[];
  readonly securityGroups: readonly SecurityGroup[];
  readonly subnets: readonly Subnet[];
  readonly keyPairs: readonly string[];
  readonly instanceProfiles: readonly string[];
}

/** What every operation returns: a verdict, the next state and the audit label. */
export interface OperationOutcome {
  readonly status: 'applied' | 'rejected' | 'denied';
  readonly state: Ec2State;
  readonly label: string;
  readonly detail: string;
  readonly trace?: TraceResult;
}
