/**
 * The scenario engine's public surface.
 *
 * Pure TypeScript: no React, no DOM, no storage. A consumer imports the types
 * and `evaluateScenario` from here and nothing else.
 */
export { DEFAULT_PASS_MARK, GUARDRAIL_SCORE_CAP, evaluateScenario } from './evaluate';
export type {
  ScenarioArea,
  ScenarioCheck,
  ScenarioCheckResult,
  ScenarioDefinition,
  ScenarioDifficulty,
  ScenarioEvaluation,
  ScenarioGuardrail,
} from './types';
