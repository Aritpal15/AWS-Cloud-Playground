/**
 * Amazon EC2 simulator — the public surface.
 */
import { lazy } from 'react';
import type { SimulatorDefinition } from '@simulation/types';
import type { Ec2State } from './types';
import { createState, EC2_SCHEMA_VERSION, migrate } from './state';
import { evaluate } from './evaluate';

export type {
  EbsVolume,
  EbsVolumeType,
  Ec2Instance,
  Ec2State,
  InstanceArchitecture,
  InstanceStateName,
  OperationOutcome,
  SecurityGroup,
  SecurityGroupRule,
  Subnet,
  WorkloadHint,
} from './types';

export { createState, EC2_SCHEMA_VERSION, migrate, ec2StateSchema, SIMULATION_EPOCH } from './state';
export { evaluate } from './evaluate';
export {
  azSpread,
  hasPublicAddress,
  instanceVolumes,
  liveInstances,
  openToWorldSummary,
  orphanedVolumes,
  productionTagged,
  reachableFromInternet,
  rulesOpenToWorld,
  runningInstances,
  securityGroupsFor,
  subnetFor,
} from './domain';
export {
  AMIS,
  computeCost,
  EBS_PRICES,
  EBS_TYPE_LABELS,
  EBS_TYPE_ORDER,
  findAmi,
  gp2ToGp3SavingUsd,
  hourlyPrice,
  INSTANCE_TYPES,
  INSTANCE_TYPE_IDS,
  PRICE_TABLE,
  volumeMonthlyUsd,
} from './cost';
export type { AmiSpec, Ec2CostBreakdown, InstanceCostRow, InstanceTypeSpec } from './cost';
export {
  addVolume,
  attachInstanceProfile,
  attachSecurityGroup,
  derivePublicIp,
  detachSecurityGroup,
  detachVolume,
  launchInstance,
  modifyVolume,
  rebootInstance,
  setDetailedMonitoring,
  setInstanceTags,
  setInstanceWorkload,
  settleInstanceState,
  startInstance,
  stopInstance,
  terminateInstance,
} from './operations';
export type { AddVolumeInput, LaunchInstanceInput, ModifyVolumeInput, NewVolumeInput } from './operations';

export const ec2Simulator: SimulatorDefinition<Ec2State> = {
  id: 'ec2',
  serviceId: 'ec2',
  schemaVersion: EC2_SCHEMA_VERSION,
  title: 'Amazon Elastic Compute Cloud',
  shortTitle: 'EC2',
  tagline: 'Instance types, lifecycle, storage and exposure',
  description:
    'Launch instances into subnets and availability zones, start and stop them, and watch what each lifecycle transition does to the address, the disks and the bill. The simulator models instance types, EBS volumes, security-group exposure and detailed monitoring; it does not boot a real machine, and its bill is an approximation from published us-east-1 list prices.',
  difficulty: 'intermediate',
  estimatedMinutes: 25,
  capabilities: [
    'Launch instances',
    'Start, stop and terminate',
    'Instance types',
    'EBS volumes',
    'Security groups',
    'IAM instance profiles',
    'Availability zones',
  ],
  libraryServiceId: 'ec2',
  createState,
  migrate,
  evaluate,
  Workspace: lazy(() => import('./Ec2Workspace')),
};

export default ec2Simulator;
