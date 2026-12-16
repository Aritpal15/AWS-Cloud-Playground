import { describe, expect, it } from 'vitest';
import {
  DEFAULT_PASS_MARK,
  GUARDRAIL_SCORE_CAP,
  evaluateScenario,
} from '@modules/scenarios/engine';
import type {
  ScenarioCheck,
  ScenarioDefinition,
  ScenarioGuardrail,
} from '@modules/scenarios/engine';

/* -------------------------------------------------------------------------- */
/* Fixtures                                                                   */
/* -------------------------------------------------------------------------- */

interface ToyState {
  readonly ports: readonly number[];
}

function check(overrides: Partial<ScenarioCheck> & Pick<ScenarioCheck, 'id'>): ScenarioCheck {
  return {
    label: `Check ${overrides.id}`,
    weight: 1,
    evaluate: () => true,
    explanation: 'The mechanism behind the failure',
    affirmation: 'What the learner got right',
    ...overrides,
  };
}

function guardrail(
  overrides: Partial<ScenarioGuardrail> & Pick<ScenarioGuardrail, 'id'>,
): ScenarioGuardrail {
  return {
    label: `Guardrail ${overrides.id}`,
    violated: () => false,
    explanation: 'Why that is not allowed here',
    ...overrides,
  };
}

function scenario(
  overrides: Partial<ScenarioDefinition<ToyState>> = {},
): ScenarioDefinition<ToyState> {
  return {
    id: 'toy-scenario',
    simulatorId: 'security-groups',
    title: 'A toy scenario',
    area: 'security',
    difficulty: 'foundation',
    estimatedMinutes: 5,
    brief: 'A colleague describes a symptom',
    objectives: ['Close the port'],
    createState: () => ({ ports: [22] }),
    checks: [check({ id: 'closed', evaluate: (state) => !hasPort(state, 22) })],
    hints: ['Look at the inbound rules'],
    ...overrides,
  };
}

function hasPort(state: unknown, port: number): boolean {
  if (typeof state !== 'object' || state === null) return false;
  const ports = (state as { ports?: unknown }).ports;
  return Array.isArray(ports) && ports.includes(port);
}

/* -------------------------------------------------------------------------- */
/* Weight normalisation                                                       */
/* -------------------------------------------------------------------------- */

describe('evaluateScenario · weights', () => {
  it('normalises weights so the score is the share of weight that passed', () => {
    const definition = scenario({
      checks: [
        check({ id: 'one', weight: 1, evaluate: () => true }),
        check({ id: 'three', weight: 3, evaluate: () => false }),
      ],
    });

    const result = evaluateScenario(definition, { ports: [] });

    expect(result.checks.map((entry) => entry.weight)).toEqual([0.25, 0.75]);
    expect(result.checks.map((entry) => entry.passed)).toEqual([true, false]);
    expect(result.score).toBe(25);
  });

  it('scores a failed check as zero weight earned and reports its explanation', () => {
    const definition = scenario({
      checks: [
        check({
          id: 'closed',
          evaluate: () => false,
          explanation: 'Port 22 is open to 0.0.0.0/0, so anyone can reach it',
        }),
      ],
    });

    const result = evaluateScenario(definition, { ports: [22] });

    expect(result.score).toBe(0);
    expect(result.checks[0]?.explanation).toBe(
      'Port 22 is open to 0.0.0.0/0, so anyone can reach it',
    );
    expect(result.checks[0]?.affirmation).toBe('What the learner got right');
  });

  it('treats a negative or non-finite weight as no weight at all', () => {
    const definition = scenario({
      checks: [
        check({ id: 'bad', weight: Number.NaN, evaluate: () => false }),
        check({ id: 'real', weight: 2, evaluate: () => true }),
      ],
    });

    const result = evaluateScenario(definition, { ports: [] });

    expect(result.checks[0]?.weight).toBe(0);
    expect(result.checks[1]?.weight).toBe(1);
    expect(result.score).toBe(100);
    expect(result.passed).toBe(true);
  });

  it('scores nothing when every check carries no weight', () => {
    const definition = scenario({
      checks: [check({ id: 'weightless', weight: 0, evaluate: () => true })],
    });

    const result = evaluateScenario(definition, { ports: [] });

    expect(result.score).toBe(0);
    expect(result.passed).toBe(false);
  });
});

/* -------------------------------------------------------------------------- */
/* Pass mark                                                                  */
/* -------------------------------------------------------------------------- */

describe('evaluateScenario · pass mark', () => {
  it('defaults to 70 and passes at the mark', () => {
    const definition = scenario({
      checks: [
        check({ id: 'seven', weight: 7, evaluate: () => true }),
        check({ id: 'three', weight: 3, evaluate: () => false }),
      ],
    });

    const result = evaluateScenario(definition, { ports: [] });

    expect(DEFAULT_PASS_MARK).toBe(70);
    expect(result.passMark).toBe(70);
    expect(result.score).toBe(70);
    expect(result.passed).toBe(true);
  });

  it('honours a per-scenario override that makes the same score fail', () => {
    const definition = scenario({
      passMark: 90,
      checks: [
        check({ id: 'seven', weight: 7, evaluate: () => true }),
        check({ id: 'three', weight: 3, evaluate: () => false }),
      ],
    });

    const result = evaluateScenario(definition, { ports: [] });

    expect(result.score).toBe(70);
    expect(result.passMark).toBe(90);
    expect(result.passed).toBe(false);
  });
});

/* -------------------------------------------------------------------------- */
/* Guardrails                                                                 */
/* -------------------------------------------------------------------------- */

describe('evaluateScenario · guardrails', () => {
  it('hard-fails a run whose checks all pass when a guardrail is violated', () => {
    const definition = scenario({
      checks: [check({ id: 'closed', evaluate: () => true })],
      guardrails: [
        guardrail({
          id: 'no-public-ingress',
          violated: (state) => hasPort(state, 22),
          explanation: 'Port 22 open to the internet on the web tier is never acceptable here',
        }),
      ],
    });

    const result = evaluateScenario(definition, { ports: [22] });

    expect(result.score).toBe(GUARDRAIL_SCORE_CAP);
    expect(result.passed).toBe(false);
    expect(result.guardrailViolations).toEqual([
      'Guardrail no-public-ingress: Port 22 open to the internet on the web tier is never acceptable here',
    ]);
  });

  it('caps below the pass mark when the pass mark is tighter than the cap', () => {
    const definition = scenario({
      passMark: 30,
      checks: [check({ id: 'closed', evaluate: () => true })],
      guardrails: [guardrail({ id: 'tighter', violated: () => true, explanation: 'Still not allowed' })],
    });

    const result = evaluateScenario(definition, { ports: [] });

    expect(result.passMark).toBe(30);
    expect(result.score).toBeLessThan(30);
    expect(result.passed).toBe(false);
  });

  it('leaves the score alone when no guardrail is violated', () => {
    const definition = scenario({
      checks: [check({ id: 'closed', evaluate: () => true })],
      guardrails: [guardrail({ id: 'held', violated: () => false })],
    });

    const result = evaluateScenario(definition, { ports: [] });

    expect(result.guardrailViolations).toEqual([]);
    expect(result.score).toBe(100);
    expect(result.passed).toBe(true);
  });

  it('reports every violated guardrail, in declaration order', () => {
    const definition = scenario({
      checks: [check({ id: 'closed', evaluate: () => true })],
      guardrails: [
        guardrail({ id: 'first', violated: () => true, explanation: 'First reason' }),
        guardrail({ id: 'second', violated: () => false, explanation: 'Second reason' }),
        guardrail({ id: 'third', violated: () => true, explanation: 'Third reason' }),
      ],
    });

    const result = evaluateScenario(definition, { ports: [] });

    expect(result.guardrailViolations).toEqual([
      'Guardrail first: First reason',
      'Guardrail third: Third reason',
    ]);
  });
});

/* -------------------------------------------------------------------------- */
/* Throwing checks                                                            */
/* -------------------------------------------------------------------------- */

describe('evaluateScenario · a check that throws', () => {
  it('counts as failed, is reported, and does not crash the run', () => {
    const definition = scenario({
      checks: [
        check({ id: 'safe', weight: 1, evaluate: () => true }),
        check({
          id: 'broken',
          weight: 1,
          evaluate: () => {
            throw new Error('state shape changed');
          },
        }),
      ],
    });

    const result = evaluateScenario(definition, { ports: [] });

    expect(result.score).toBe(50);
    expect(result.passed).toBe(false);
    const broken = result.checks.find((entry) => entry.id === 'broken');
    expect(broken?.passed).toBe(false);
    expect(broken?.error).toBe('state shape changed');
    expect(result.summary).toContain('could not be evaluated');
  });

  it('survives a state that is not an object', () => {
    const definition = scenario({
      checks: [check({ id: 'strict', evaluate: (state) => hasPort(state, 22) === false })],
    });

    expect(() => evaluateScenario(definition, null)).not.toThrow();
    expect(evaluateScenario(definition, null).score).toBe(100);
  });
});

/* -------------------------------------------------------------------------- */
/* Purity and reporting                                                       */
/* -------------------------------------------------------------------------- */

describe('evaluateScenario · reporting', () => {
  it('is deterministic and never mutates the state it is given', () => {
    const state: ToyState = { ports: [22, 443] };
    const definition = scenario({
      checks: [check({ id: 'closed', evaluate: (value) => !hasPort(value, 22) })],
    });

    const first = evaluateScenario(definition, state);
    const second = evaluateScenario(definition, state);

    expect(first).toEqual(second);
    expect(state.ports).toEqual([22, 443]);
  });

  it('carries the simulator finding ids a check refers to', () => {
    const definition = scenario({
      checks: [
        check({
          id: 'closed',
          relatedFindingIds: ['security-groups:security:ssh-open-to-world:web-sg'],
        }),
      ],
    });

    const result = evaluateScenario(definition, { ports: [] });

    expect(result.checks[0]?.relatedFindingIds).toEqual([
      'security-groups:security:ssh-open-to-world:web-sg',
    ]);
  });

  it('summarises a passing run without exclamation marks', () => {
    const definition = scenario({ checks: [check({ id: 'closed', evaluate: () => true })] });

    const result = evaluateScenario(definition, { ports: [] });

    expect(result.summary).not.toContain('!');
    expect(result.summary.length).toBeGreaterThan(0);
  });

  it('reports a definition with no checks as unsolvable rather than as a pass', () => {
    const result = evaluateScenario(scenario({ checks: [] }), { ports: [] });

    expect(result.score).toBe(0);
    expect(result.passed).toBe(false);
    expect(result.summary).toContain('no checks');
  });
});
