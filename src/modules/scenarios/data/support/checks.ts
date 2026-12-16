/**
 * Check and guardrail builders.
 *
 * A check is a small object with a label, a weight and a predicate. Writing the
 * predicate by hand every time made the authored scenarios read like code; these
 * builders name the three things a scenario author actually does — assert a
 * value in state, assert the simulator's own report, assert a published metric —
 * so the scenario files say what they verify and leave the plumbing here.
 */
import type { ScenarioCheck, ScenarioGuardrail } from '../../engine';
import type { Metric, SimulatorId } from '@simulation/types';
import { hasFinding, metricFor, type FindingSelector } from './report';

export interface CheckText {
  /** What the check verifies, in the learner's language. */
  readonly label: string;
  /** The mechanism, when it fails. */
  readonly explanation: string;
  /** What is now correct, when it passes. */
  readonly affirmation: string;
}

interface BaseCheckSpec extends CheckText {
  readonly id: string;
  readonly weight: number;
  readonly relatedFindingIds?: readonly string[];
}

export interface StateCheckSpec extends BaseCheckSpec {
  evaluate(state: unknown): boolean;
}

/** A check that reads the state directly. */
export function stateCheck(spec: StateCheckSpec): ScenarioCheck {
  return {
    id: spec.id,
    label: spec.label,
    weight: spec.weight,
    explanation: spec.explanation,
    affirmation: spec.affirmation,
    evaluate: (state: unknown) => spec.evaluate(state),
    ...(spec.relatedFindingIds === undefined ? {} : { relatedFindingIds: spec.relatedFindingIds }),
  };
}

export interface ReportCheckSpec extends BaseCheckSpec {
  readonly simulatorId: SimulatorId;
  readonly selector: FindingSelector;
}

/** A check that the simulator's own report contains a matching finding. */
export function findingCheck(spec: ReportCheckSpec): ScenarioCheck {
  return stateCheck({
    ...spec,
    evaluate: (state) => hasFinding(spec.simulatorId, state, spec.selector),
  });
}

/** A check that the simulator's own report contains no matching finding. */
export function noFindingCheck(spec: ReportCheckSpec): ScenarioCheck {
  return stateCheck({
    ...spec,
    evaluate: (state) => !hasFinding(spec.simulatorId, state, spec.selector),
  });
}

export interface MetricCheckSpec extends BaseCheckSpec {
  readonly simulatorId: SimulatorId;
  readonly metricId: string;
  /** Reads the published metric value — already formatted by the simulator. */
  expect(metric: Metric): boolean;
}

/** A check on a metric the simulator publishes. */
export function metricCheck(spec: MetricCheckSpec): ScenarioCheck {
  return stateCheck({
    ...spec,
    evaluate: (state) => {
      const metric = metricFor(spec.simulatorId, state, spec.metricId);
      return metric === null ? false : spec.expect(metric);
    },
  });
}

export interface GuardrailSpec {
  readonly id: string;
  readonly label: string;
  violated(state: unknown): boolean;
  readonly explanation: string;
}

/** A line the learner must not cross. */
export function guardrail(spec: GuardrailSpec): ScenarioGuardrail {
  return {
    id: spec.id,
    label: spec.label,
    explanation: spec.explanation,
    violated: (state: unknown) => spec.violated(state),
  };
}
