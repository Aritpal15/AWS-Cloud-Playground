/**
 * The starting point of every scenario: the simulator's own `createState()`.
 *
 * A scenario never authors a simulator's seed from scratch — it takes the seed
 * the console opens with and biases it into the situation the brief describes.
 * That way a change to a simulator's seed (a new resource, a new field) flows
 * into the scenarios instead of silently diverging from them.
 */
import { getSimulator } from '@modules/labs/simulators/registry';
import type { SimulatorId } from '@simulation/types';
import { isRecord } from './records';

/**
 * The simulator's seed state as a plain record a scenario can patch.
 *
 * Returns an empty object when the simulator is not registered, which makes the
 * scenario's checks fail rather than crash — the honest outcome for a build that
 * is missing a console.
 */
export function simulatorBaseState(simulatorId: SimulatorId): Record<string, unknown> {
  const simulator = getSimulator(simulatorId);
  if (!simulator) return {};
  const seed: unknown = simulator.createState();
  return isRecord(seed) ? { ...seed } : {};
}
