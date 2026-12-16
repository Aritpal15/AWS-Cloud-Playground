import { describe, expect, it } from 'vitest';
import { getSimulator } from '@modules/labs/simulators/registry';
import { SIMULATOR_IDS } from '@modules/labs/simulators/registry';
import { evaluateScenario } from '@modules/scenarios/engine';
import {
  AREA_LABEL,
  DIFFICULTY_LABEL,
  SCENARIOS,
  SCENARIO_AREAS,
  SCENARIO_DIFFICULTIES,
  getScenario,
  nextScenario,
  scenariosForSimulator,
} from '@modules/scenarios/data';

/** Marketing words the product's voice rules ban from learner-facing copy. */
const BANNED_WORDS = [
  'supercharge',
  'seamless',
  'seamlessly',
  'unlock',
  'magic',
  'revolutionary',
  'game-changing',
  'effortless',
  'cutting-edge',
  'state-of-the-art',
  'world-class',
  'next-level',
  'elevate',
  'empower',
  'blazing',
] as const;

/** Every string a learner can read in a scenario. */
function learnerFacingText(scenario: (typeof SCENARIOS)[number]): readonly string[] {
  return [
    scenario.title,
    scenario.brief,
    ...scenario.objectives,
    ...scenario.hints,
    ...scenario.checks.flatMap((check) => [
      check.label,
      check.explanation,
      check.affirmation,
    ]),
    ...(scenario.guardrails ?? []).flatMap((entry) => [entry.label, entry.explanation]),
  ];
}

describe('the scenario set', () => {
  it('ships twelve scenarios', () => {
    expect(SCENARIOS).toHaveLength(12);
  });

  it('covers every simulator at least twice', () => {
    for (const simulatorId of SIMULATOR_IDS) {
      expect(scenariosForSimulator(simulatorId).length).toBeGreaterThanOrEqual(2);
    }
  });

  it('has two scenarios per simulator and at least three checks in each', () => {
    const total = SCENARIOS.reduce((sum, scenario) => sum + scenario.checks.length, 0);
    expect(total).toBeGreaterThanOrEqual(36);
    for (const simulatorId of SIMULATOR_IDS) {
      expect(scenariosForSimulator(simulatorId)).toHaveLength(2);
    }
  });

  it('uses unique ids', () => {
    const ids = SCENARIOS.map((scenario) => scenario.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('resolves every simulatorId through the registry', () => {
    for (const scenario of SCENARIOS) {
      expect(getSimulator(scenario.simulatorId), scenario.id).not.toBeNull();
    }
  });

  it('uses only the declared areas and difficulties, with a label for each', () => {
    for (const scenario of SCENARIOS) {
      expect(SCENARIO_AREAS).toContain(scenario.area);
      expect(SCENARIO_DIFFICULTIES).toContain(scenario.difficulty);
      expect(AREA_LABEL[scenario.area].length).toBeGreaterThan(0);
      expect(DIFFICULTY_LABEL[scenario.difficulty].length).toBeGreaterThan(0);
      expect(scenario.estimatedMinutes).toBeGreaterThan(0);
    }
  });

  it('covers every area the product claims to teach', () => {
    const covered = new Set(SCENARIOS.map((scenario) => scenario.area));
    for (const area of SCENARIO_AREAS) {
      expect(covered, `no scenario teaches ${area}`).toContain(area);
    }
  });

  it('gives every scenario at least three weighted checks with unique ids', () => {
    for (const scenario of SCENARIOS) {
      expect(scenario.checks.length, scenario.id).toBeGreaterThanOrEqual(3);
      const ids = scenario.checks.map((check) => check.id);
      expect(new Set(ids).size, `${scenario.id} has duplicate check ids`).toBe(ids.length);
      for (const check of scenario.checks) {
        expect(check.weight, `${scenario.id}/${check.id} weight`).toBeGreaterThan(0);
        expect(Number.isFinite(check.weight)).toBe(true);
        expect(check.label.length).toBeGreaterThan(0);
        expect(check.explanation.length).toBeGreaterThan(40);
        expect(check.affirmation.length).toBeGreaterThan(20);
      }
    }
  });

  it('gives every scenario a brief, objectives, two or three hints and at most three guardrails', () => {
    for (const scenario of SCENARIOS) {
      expect(scenario.brief.length, scenario.id).toBeGreaterThan(120);
      expect(scenario.objectives.length, scenario.id).toBeGreaterThanOrEqual(2);
      expect(scenario.hints.length, scenario.id).toBeGreaterThanOrEqual(2);
      expect(scenario.hints.length, scenario.id).toBeLessThanOrEqual(3);
      expect((scenario.guardrails ?? []).length, scenario.id).toBeLessThanOrEqual(3);
      const guardrailIds = (scenario.guardrails ?? []).map((entry) => entry.id);
      expect(new Set(guardrailIds).size).toBe(guardrailIds.length);
      for (const hint of scenario.hints) expect(hint.length).toBeGreaterThan(30);
    }
  });

  it('never uses an exclamation mark or a banned marketing word', () => {
    for (const scenario of SCENARIOS) {
      for (const text of learnerFacingText(scenario)) {
        expect(text, scenario.id).not.toContain('!');
        const lower = text.toLowerCase();
        for (const word of BANNED_WORDS) {
          expect(lower, `${scenario.id} uses "${word}"`).not.toContain(word);
        }
      }
    }
  });

  it('names the mechanism in every failure explanation', () => {
    const bannedVagueness = ['try again', 'something went wrong', 'incorrect', 'wrong answer'];
    for (const scenario of SCENARIOS) {
      for (const check of scenario.checks) {
        const lower = check.explanation.toLowerCase();
        for (const phrase of bannedVagueness) {
          expect(lower, `${scenario.id}/${check.id}`).not.toContain(phrase);
        }
      }
    }
  });
});

describe('every scenario starting state', () => {
  it('is a state the simulator can evaluate, and is not already solved', () => {
    for (const scenario of SCENARIOS) {
      const state = scenario.createState();
      expect(state, scenario.id).toBeTypeOf('object');

      const simulator = getSimulator(scenario.simulatorId);
      expect(simulator, scenario.id).not.toBeNull();
      expect(() => simulator?.evaluate(state), `${scenario.id} breaks its simulator`).not.toThrow();

      const evaluation = evaluateScenario(scenario, state);
      const throwing = evaluation.checks.filter((check) => check.error !== undefined);
      expect(
        throwing.map((check) => `${check.id}: ${check.error}`),
        `${scenario.id} has a check that cannot read its own starting state`,
      ).toEqual([]);
      expect(evaluation.score).toBeLessThan(evaluation.passMark);
      expect(evaluation.passed, `${scenario.id} starts already passed`).toBe(false);
    }
  });

  it('produces a fresh, independent state on every call', () => {
    for (const scenario of SCENARIOS) {
      const first = scenario.createState();
      const second = scenario.createState();
      expect(first, scenario.id).not.toBe(second);
    }
  });
});

describe('scenario lookup', () => {
  it('finds a scenario by id and returns null for an unknown one', () => {
    const first = SCENARIOS[0];
    expect(first).toBeDefined();
    expect(getScenario(first?.id ?? '')).toBe(first);
    expect(getScenario('does-not-exist')).toBeNull();
  });

  it('wraps to the first scenario after the last one', () => {
    const last = SCENARIOS[SCENARIOS.length - 1];
    const first = SCENARIOS[0];
    expect(last).toBeDefined();
    expect(first).toBeDefined();
    expect(nextScenario(last?.id ?? '')).toBe(first);
  });
});
