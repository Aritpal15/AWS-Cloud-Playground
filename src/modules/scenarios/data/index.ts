/**
 * The authored scenario library.
 *
 * One list, ordered from foundation to advanced, so the ledger, the runner and
 * the tests all read the same order. Adding a scenario means adding it to its
 * simulator's file and to the array below, nothing else changes.
 */
import type {
  ScenarioArea,
  ScenarioDefinition,
  ScenarioDifficulty,
} from '../engine';
import type { SimulatorId } from '@simulation/types';
import { EC2_SCENARIOS } from './ec2';
import { ELB_SCENARIOS } from './elb';
import { IAM_SCENARIOS } from './iam';
import { S3_SCENARIOS } from './s3';
import { SECURITY_GROUPS_SCENARIOS } from './security-groups';
import { VPC_SCENARIOS } from './vpc';

/**
 * Twelve scenarios, in the order the ledger reads them: storage first, because
 * that is where the cost of a decision is easiest to see, then compute and the
 * network, then the two identity-shaped problems, and load balancing last.
 */
export const SCENARIOS: readonly ScenarioDefinition<Record<string, unknown>>[] = [
  ...S3_SCENARIOS,
  ...EC2_SCENARIOS,
  ...VPC_SCENARIOS,
  ...SECURITY_GROUPS_SCENARIOS,
  ...IAM_SCENARIOS,
  ...ELB_SCENARIOS,
];

export const SCENARIO_AREAS: readonly ScenarioArea[] = [
  'design',
  'troubleshooting',
  'security',
  'storage',
  'availability',
  'permissions',
  'load-balancing',
];

export const SCENARIO_DIFFICULTIES: readonly ScenarioDifficulty[] = [
  'foundation',
  'intermediate',
  'advanced',
];

/** Sentence case, because these are read as labels beside a filter, not headings. */
export const AREA_LABEL: Readonly<Record<ScenarioArea, string>> = {
  design: 'Design',
  troubleshooting: 'Troubleshooting',
  security: 'Security',
  storage: 'Storage',
  availability: 'Availability',
  permissions: 'Permissions',
  'load-balancing': 'Load balancing',
};

/** One line explaining what a scenario in this area asks of you. */
export const AREA_DESCRIPTION: Readonly<Record<ScenarioArea, string>> = {
  design: 'Shape a design that still makes sense when someone reads the bill',
  troubleshooting: 'Find the component that drops the traffic, from a symptom',
  security: 'Close an exposure without closing the product',
  storage: 'Choose the class, the retention and the versioning the data needs',
  availability: 'Survive the loss of one Availability Zone',
  permissions: 'Grant what the task needs and nothing wider',
  'load-balancing': 'Put traffic behind a health check you can trust',
};

export const DIFFICULTY_LABEL: Readonly<Record<ScenarioDifficulty, string>> = {
  foundation: 'Foundation',
  intermediate: 'Intermediate',
  advanced: 'Advanced',
};

export function getScenario(id: string): ScenarioDefinition<Record<string, unknown>> | null {
  return SCENARIOS.find((scenario) => scenario.id === id) ?? null;
}

export function isScenarioArea(value: string | null): value is ScenarioArea {
  return value !== null && (SCENARIO_AREAS as readonly string[]).includes(value);
}

export function isScenarioDifficulty(value: string | null): value is ScenarioDifficulty {
  return value !== null && (SCENARIO_DIFFICULTIES as readonly string[]).includes(value);
}

/** Scenarios grouped by simulator, in registry order. */
export function scenariosForSimulator(
  simulatorId: SimulatorId,
): readonly ScenarioDefinition<Record<string, unknown>>[] {
  return SCENARIOS.filter((scenario) => scenario.simulatorId === simulatorId);
}

/** The simulator ids that have at least one authored scenario. */
export function simulatedIdsWithScenarios(): readonly SimulatorId[] {
  return [...new Set(SCENARIOS.map((scenario) => scenario.simulatorId))];
}

/** The next scenario in the list after `id`, wrapping to the first. */
export function nextScenario(
  id: string,
): ScenarioDefinition<Record<string, unknown>> | null {
  if (SCENARIOS.length === 0) return null;
  const index = SCENARIOS.findIndex((scenario) => scenario.id === id);
  if (index === -1) return SCENARIOS[0] ?? null;
  return SCENARIOS[(index + 1) % SCENARIOS.length] ?? null;
}
