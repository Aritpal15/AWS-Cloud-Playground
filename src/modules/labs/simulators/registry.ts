/**
 * The simulator registry.
 *
 * This is the ONLY file in the application that knows every simulator exists.
 * Adding a simulator means adding one import and one array entry here; the lab
 * index, the workspace route, persistence and the scenario engine all read from
 * this list, so nothing else needs to change.
 *
 * Metadata (title, tagline, difficulty, capabilities) lives on each definition,
 * not here, so a simulator stays self-describing.
 */
import type { SimulatorDefinition, SimulatorId } from '@simulation/types';
import { s3Simulator } from './s3';
import { ec2Simulator } from './ec2';
import { vpcSimulator } from './vpc';
import { iamSimulator } from './iam';
import { elbSimulator } from './elb';
import { securityGroupsSimulator } from './security-groups';

/* eslint-disable @typescript-eslint/no-explicit-any -- the registry is intentionally
   heterogeneous: each simulator has its own state type. Consumers narrow via `id`. */
export const SIMULATORS: readonly SimulatorDefinition<any>[] = [
  s3Simulator,
  ec2Simulator,
  vpcSimulator,
  iamSimulator,
  elbSimulator,
  securityGroupsSimulator,
];

export const SIMULATOR_IDS = SIMULATORS.map((simulator) => simulator.id) as readonly SimulatorId[];

export function getSimulator(id: string): SimulatorDefinition<any> | null {
  return SIMULATORS.find((simulator) => simulator.id === id) ?? null;
}

export function isSimulatorId(value: string): value is SimulatorId {
  return SIMULATOR_IDS.includes(value as SimulatorId);
}

/** Ordered for display: foundations first, then network, then identity. */
export const SIMULATOR_ORDER: readonly SimulatorId[] = [
  's3',
  'ec2',
  'vpc',
  'security-groups',
  'iam',
  'elb',
];

export function orderedSimulators(): readonly SimulatorDefinition<any>[] {
  return SIMULATOR_ORDER.map((id) => getSimulator(id)).filter(
    (simulator): simulator is SimulatorDefinition<any> => simulator !== null,
  );
}
