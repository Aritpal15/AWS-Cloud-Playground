/**
 * Scenario engine contracts.
 *
 * A scenario is a simulator in a specific starting state, a set of things a
 * learner has to make true, and a short list of things they must not break on
 * the way. Nothing here knows about React, the DOM, storage or any particular
 * simulator: the engine composes a simulator's own report through
 * `SimulatorDefinition.evaluate`, so a scenario never restates an AWS rule that
 * a simulator already enforces.
 */
import type { SimulatorId } from '@simulation/types';

/** The engineering concern a scenario practises. Mirrors `FindingArea` where it overlaps. */
export type ScenarioArea =
  | 'design'
  | 'troubleshooting'
  | 'security'
  | 'storage'
  | 'availability'
  | 'permissions'
  | 'load-balancing';

export type ScenarioDifficulty = 'foundation' | 'intermediate' | 'advanced';

/**
 * One thing the learner has to make true.
 *
 * `evaluate` receives the simulator state as `unknown` because the engine is
 * deliberately simulator-agnostic; a check narrows the state itself and must
 * return `false`, never throw, when the state it expected is not there. The
 * engine still contains a throw, because a scenario author is not a compiler.
 */
export interface ScenarioCheck {
  /** Unique within the scenario. */
  readonly id: string;
  /** What the check verifies, in the learner's language. Sentence case, no period. */
  readonly label: string;
  /** Relative importance. Must be greater than zero; normalised when scoring. */
  readonly weight: number;
  evaluate(state: unknown): boolean;
  /** When it fails: the mechanism, named. Never "try again". */
  readonly explanation: string;
  /** When it passes: what specifically is now correct. */
  readonly affirmation: string;
  /** Findings from the simulator's own report that this check refers to. */
  readonly relatedFindingIds?: readonly string[];
}

/**
 * A line the learner must not cross while solving the scenario.
 *
 * Guardrails exist because most of these tasks can be "solved" by breaking
 * something else, deleting the bucket, terminating the fleet, detaching every
 * rule. A violated guardrail hard-fails the run and caps the score.
 */
export interface ScenarioGuardrail {
  readonly id: string;
  readonly label: string;
  violated(state: unknown): boolean;
  /** Why the design is unacceptable, naming the consequence. */
  readonly explanation: string;
}

export interface ScenarioDefinition<TState = unknown> {
  readonly id: string;
  readonly simulatorId: SimulatorId;
  readonly title: string;
  readonly area: ScenarioArea;
  readonly difficulty: ScenarioDifficulty;
  readonly estimatedMinutes: number;
  /** The symptom, written the way a colleague would describe it. */
  readonly brief: string;
  readonly objectives: readonly string[];
  readonly guardrails?: readonly ScenarioGuardrail[];
  /** The simulator's own `createState()`, biased into this scenario's situation. */
  createState(): TState;
  readonly checks: readonly ScenarioCheck[];
  readonly hints: readonly string[];
  /** Overrides the default pass mark of 70. */
  readonly passMark?: number;
}

/** The outcome of one check, with its normalised weight. */
export interface ScenarioCheckResult {
  readonly id: string;
  readonly label: string;
  readonly passed: boolean;
  /** Share of the total check weight, 0–1. */
  readonly weight: number;
  readonly explanation: string;
  readonly affirmation: string;
  readonly relatedFindingIds: readonly string[];
  /** Present only when `evaluate` threw; the message is reported, never swallowed. */
  readonly error?: string;
}

export interface ScenarioEvaluation {
  /** 0–100, rounded. Capped when a guardrail is violated. */
  readonly score: number;
  readonly passed: boolean;
  readonly passMark: number;
  readonly checks: readonly ScenarioCheckResult[];
  /** `"<label>: <explanation>"` for every violated guardrail, in declaration order. */
  readonly guardrailViolations: readonly string[];
  readonly summary: string;
}
