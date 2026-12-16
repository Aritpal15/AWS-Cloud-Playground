/**
 * The bridge between a scenario check and the simulator that owns the rule.
 *
 * A scenario never restates an AWS rule. When a check needs a derived verdict —
 * "is this bucket publicly readable", "is any target unhealthy" — it asks the
 * simulator for its own report and reads the findings, exactly the way the lab
 * shell does. The report is pure and deterministic, so it is cached per state
 * object: the runner re-evaluates a handful of checks against one state on every
 * debounce, and evaluating the same simulator five times would be waste.
 */
import { getSimulator } from '@modules/labs/simulators/registry';
import type {
  Finding,
  FindingArea,
  Metric,
  Severity,
  SimulationResult,
  SimulatorId,
} from '@simulation/types';
import { isRecord } from './records';

const cache = new WeakMap<object, Map<string, SimulationResult>>();

/**
 * The simulator's report for this state, or `null` when the simulator is not
 * registered. `null` makes a check fail rather than throw, which is the honest
 * outcome: nothing was verified.
 */
export function reportFor(simulatorId: SimulatorId, state: unknown): SimulationResult | null {
  if (!isRecord(state)) return null;
  let perSimulator = cache.get(state);
  if (!perSimulator) {
    perSimulator = new Map<string, SimulationResult>();
    cache.set(state, perSimulator);
  }
  const cached = perSimulator.get(simulatorId);
  if (cached) return cached;

  const simulator = getSimulator(simulatorId);
  if (!simulator) return null;

  const report = simulator.evaluate(state);
  perSimulator.set(simulatorId, report);
  return report;
}

export interface FindingSelector {
  /** Matches every finding whose id starts with this prefix. */
  readonly idPrefix?: string;
  readonly idSuffix?: string;
  readonly severity?: Severity;
  readonly area?: FindingArea;
}

export function findingsFor(
  simulatorId: SimulatorId,
  state: unknown,
  selector: FindingSelector = {},
): readonly Finding[] {
  const report = reportFor(simulatorId, state);
  if (!report) return [];
  return report.findings.filter((finding) => {
    if (selector.idPrefix !== undefined && !finding.id.startsWith(selector.idPrefix)) return false;
    if (selector.idSuffix !== undefined && !finding.id.endsWith(selector.idSuffix)) return false;
    if (selector.severity !== undefined && finding.severity !== selector.severity) return false;
    if (selector.area !== undefined && finding.area !== selector.area) return false;
    return true;
  });
}

/** True when the simulator's own report contains a matching finding. */
export function hasFinding(
  simulatorId: SimulatorId,
  state: unknown,
  selector: FindingSelector,
): boolean {
  return findingsFor(simulatorId, state, selector).length > 0;
}

/** The ids a selector currently matches, usable as `relatedFindingIds`. */
export function findingIds(
  simulatorId: SimulatorId,
  state: unknown,
  selector: FindingSelector = {},
): readonly string[] {
  return findingsFor(simulatorId, state, selector).map((finding) => finding.id);
}

/** A metric the simulator publishes, by id. */
export function metricFor(
  simulatorId: SimulatorId,
  state: unknown,
  metricId: string,
): Metric | null {
  const report = reportFor(simulatorId, state);
  if (!report) return null;
  return report.metrics.find((metric) => metric.id === metricId) ?? null;
}
