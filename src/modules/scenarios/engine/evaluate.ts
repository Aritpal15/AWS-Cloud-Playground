/**
 * Scenario scoring.
 *
 * One pure function. No clocks, no randomness, no I/O, no React: the same
 * definition and state always produce the same evaluation, which is what lets
 * the runner re-evaluate on a debounce and the tests assert exact numbers.
 *
 * ## The formula
 *
 * ```
 * totalWeight = Σ max(0, finite(weight))        over every check
 * earnedWeight = Σ weight of the checks that passed
 * raw          = totalWeight > 0 ? earnedWeight / totalWeight : 0
 * score        = round(raw × 100)               → 0–100, integer
 *
 * guardrail violated
 *   → cap   = min(GUARDRAIL_SCORE_CAP, passMark − 1)
 *   → score = min(score, cap)                   → cannot pass, whatever the checks say
 *
 * passed = score ≥ passMark and no guardrail was violated
 * ```
 *
 * `passMark` defaults to 70 so a learner has to get most of the mechanism right,
 * not one lucky toggle. Weights are normalised at scoring time, so a scenario
 * author writes "this matters twice as much" rather than "these add up to one".
 */
import type {
  ScenarioCheckResult,
  ScenarioDefinition,
  ScenarioEvaluation,
} from './types';

export const DEFAULT_PASS_MARK = 70;

/**
 * Ceiling applied when a guardrail is violated. Forty is below every pass mark
 * this studio ships, so breaking a guardrail is never survivable, and because
 * the cap is also clamped below `passMark − 1`, a scenario that sets a lower
 * mark still cannot be passed by violating a guardrail.
 */
export const GUARDRAIL_SCORE_CAP = 40;

function usableWeight(weight: number): number {
  return Number.isFinite(weight) && weight > 0 ? weight : 0;
}

function messageOf(error: unknown): string {
  if (error instanceof Error && error.message.trim().length > 0) return error.message;
  return 'the check threw without a message';
}

/**
 * Score one scenario against one state.
 *
 * A check that throws is reported as failed with its error message attached, so
 * a mismatched state shape produces a visible failed check instead of a blank
 * screen. A guardrail that throws is treated as violated: an unverifiable
 * promise about safety is not a pass.
 */
export function evaluateScenario<T>(
  definition: ScenarioDefinition<T>,
  state: T,
): ScenarioEvaluation {
  const passMark =
    definition.passMark !== undefined && Number.isFinite(definition.passMark)
      ? definition.passMark
      : DEFAULT_PASS_MARK;

  const weights = definition.checks.map((check) => usableWeight(check.weight));
  const totalWeight = weights.reduce((total, weight) => total + weight, 0);

  let earnedWeight = 0;
  let unreadable = 0;

  const checks: ScenarioCheckResult[] = definition.checks.map((check, index) => {
    const weight = weights[index] ?? 0;
    const share = totalWeight > 0 ? weight / totalWeight : 0;

    let passed = false;
    let error: string | undefined;
    try {
      passed = check.evaluate(state) === true;
    } catch (thrown) {
      passed = false;
      error = messageOf(thrown);
      unreadable += 1;
    }

    if (passed) earnedWeight += weight;

    return {
      id: check.id,
      label: check.label,
      passed,
      weight: share,
      explanation: check.explanation,
      affirmation: check.affirmation,
      relatedFindingIds: check.relatedFindingIds ?? [],
      ...(error === undefined ? {} : { error }),
    };
  });

  const raw = totalWeight > 0 ? earnedWeight / totalWeight : 0;
  let score = Math.round(raw * 100);

  const guardrailViolations: string[] = [];
  for (const guardrail of definition.guardrails ?? []) {
    let violated = false;
    try {
      violated = guardrail.violated(state) === true;
    } catch {
      // Fail closed: a guardrail nobody can verify does not count as honoured.
      violated = true;
    }
    if (violated) guardrailViolations.push(`${guardrail.label}: ${guardrail.explanation}`);
  }

  if (guardrailViolations.length > 0) {
    score = Math.min(score, Math.min(GUARDRAIL_SCORE_CAP, passMark - 1));
  }
  score = Math.max(0, Math.min(100, score));

  const passed = totalWeight > 0 && guardrailViolations.length === 0 && score >= passMark;

  return {
    score,
    passed,
    passMark,
    checks,
    guardrailViolations,
    summary: summarise({ checks, score, passMark, passed, guardrailViolations, unreadable }),
  };
}

interface SummaryInput {
  readonly checks: readonly ScenarioCheckResult[];
  readonly score: number;
  readonly passMark: number;
  readonly passed: boolean;
  readonly guardrailViolations: readonly string[];
  readonly unreadable: number;
}

/**
 * One sentence saying what state the design is in, and what is left to do.
 *
 * It names counts and mechanisms, never encouragement: "Three of five checks
 * pass and two guardrails hold, which is 60 against a pass mark of 70."
 */
function summarise(input: SummaryInput): string {
  const { checks, score, passMark, passed, guardrailViolations, unreadable } = input;

  if (checks.length === 0) {
    return 'This scenario has no checks, so there is nothing to score and it cannot be passed.';
  }

  const passedCount = checks.filter((check) => check.passed).length;
  const parts: string[] = [];

  if (guardrailViolations.length === 1) {
    parts.push('One guardrail is broken, which fails the run regardless of the score');
  } else if (guardrailViolations.length > 1) {
    parts.push(
      `${guardrailViolations.length} guardrails are broken, which fails the run regardless of the score`,
    );
  }

  parts.push(
    `${passedCount} of ${checks.length} checks pass, for ${score} against a pass mark of ${passMark}`,
  );

  if (unreadable > 0) {
    parts.push(
      `${unreadable} check${unreadable === 1 ? ' could' : 's could'} not be evaluated against this state`,
    );
  }

  if (passed) {
    parts.push('the configuration meets every check the scenario asks for');
  }

  return `${parts.join('; ')}.`;
}
