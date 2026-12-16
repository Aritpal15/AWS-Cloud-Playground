import {
  AWS_SERVICE_IDS,
  CONTENT_SCHEMA_VERSION,
  ONE_LINER_MAX_LENGTH,
  PLACEHOLDER_PATTERNS,
  SIMULATOR_IDS,
  isAwsDocumentationUrl,
  serviceEntrySchema,
} from '@content/types';
import type { ContentServiceId, ContentSimulatorId } from '@content/types';
import {
  SERVICE_BY_ID,
  SERVICE_COUNT,
  SERVICE_LIBRARY,
  SERVICES_BY_CATEGORY,
  SIMULATED_SERVICES,
  allInterviewQuestions,
  getService,
} from '@content/services';
import type { AwsServiceId } from '@simulation/types';
import { collectStrings } from './helpers';

/**
 * Type-level guard: the content id union and `AwsServiceId` must be the same
 * union. If a simulator adds a service to `src/simulation/types.ts` and nobody
 * adds an id here, this file stops compiling.
 */
type Expect<T extends true> = T;
export type ServiceIdsMatchSimulationTypes = Expect<
  [ContentServiceId] extends [AwsServiceId]
    ? [AwsServiceId] extends [ContentServiceId]
      ? true
      : false
    : false
>;
export type SimulatorIdsAreServiceIds = Expect<[ContentSimulatorId] extends [AwsServiceId] ? true : false>;

/** The full library, written out so an omission is a test failure, not a gap. */
const EXPECTED_SERVICE_IDS: readonly AwsServiceId[] = [
  's3',
  'ec2',
  'vpc',
  'iam',
  'elb',
  'security-groups',
  'cloudfront',
  'route-53',
  'lambda',
  'rds',
  'dynamodb',
  'cloudwatch',
  'acm',
  'kms',
  'sqs',
  'sns',
  'ecs',
  'eks',
];

describe('service library schema', () => {
  it.each(SERVICE_LIBRARY.map((entry) => ({ id: entry.id, entry })))(
    '$id matches the ServiceEntry schema',
    ({ entry }) => {
      const result = serviceEntrySchema.safeParse(entry);
      const issues = result.success
        ? []
        : result.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`);
      expect(issues).toEqual([]);
    },
  );

  it('stamps every entry with the current schemaVersion', () => {
    for (const entry of SERVICE_LIBRARY) {
      expect(entry.schemaVersion).toBe(CONTENT_SCHEMA_VERSION);
    }
  });

  it('covers all 18 services in the order AWS_SERVICE_IDS declares', () => {
    expect(SERVICE_COUNT).toBe(18);
    expect(SERVICE_LIBRARY.map((entry) => entry.id)).toEqual([...EXPECTED_SERVICE_IDS]);
    expect([...AWS_SERVICE_IDS]).toEqual([...EXPECTED_SERVICE_IDS]);
  });

  it('has a unique id for every entry', () => {
    const ids = SERVICE_LIBRARY.map((entry) => entry.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(SERVICE_BY_ID.size).toBe(SERVICE_COUNT);
  });

  it('resolves every relatedServices reference to a real entry', () => {
    for (const entry of SERVICE_LIBRARY) {
      for (const related of entry.relatedServices) {
        expect(SERVICE_BY_ID.get(related.id), `${entry.id} -> ${related.id}`).toBeDefined();
        expect(related.id, `${entry.id} references itself`).not.toBe(entry.id);
      }
      const ids = entry.relatedServices.map((related) => related.id);
      expect(new Set(ids).size, `${entry.id} repeats a related service`).toBe(ids.length);
    }
  });

  it('keeps oneLiner inside the length budget', () => {
    for (const entry of SERVICE_LIBRARY) {
      expect(entry.oneLiner.length, `${entry.id}: ${entry.oneLiner}`).toBeLessThanOrEqual(
        ONE_LINER_MAX_LENGTH,
      );
      expect(entry.oneLiner.length, entry.id).toBeGreaterThanOrEqual(20);
      expect(entry.oneLiner.endsWith('.'), `${entry.id} oneLiner ends with a period`).toBe(false);
    }
  });

  it('links the six simulator services to their simulator and nothing else', () => {
    expect(SIMULATED_SERVICES).toHaveLength(6);
    expect(SIMULATOR_IDS).toHaveLength(6);

    for (const simulatorId of SIMULATOR_IDS) {
      const entry = SERVICE_BY_ID.get(simulatorId);
      expect(entry, `no library entry for simulator ${simulatorId}`).toBeDefined();
      expect(entry?.simulatorId, `entry ${simulatorId} has no simulatorId`).toBe(simulatorId);
    }

    for (const entry of SERVICE_LIBRARY) {
      if (entry.simulatorId !== undefined) {
        expect(SIMULATOR_IDS, `${entry.id} links to an unknown simulator`).toContain(
          entry.simulatorId,
        );
        expect(SIMULATED_SERVICES, `${entry.id}`).toContain(entry);
      }
    }
  });

  it('groups every entry into exactly one category bucket', () => {
    const grouped = Object.values(SERVICES_BY_CATEGORY).flat();
    expect(grouped).toHaveLength(SERVICE_COUNT);
    expect(new Set(grouped.map((entry) => entry.id)).size).toBe(SERVICE_COUNT);
  });

  it('exposes lookup and the flattened interview list consistently', () => {
    expect(getService('s3')).toBe(SERVICE_BY_ID.get('s3'));
    const expectedCount = SERVICE_LIBRARY.reduce(
      (total, entry) => total + entry.interviewQuestions.length,
      0,
    );
    const prompts = allInterviewQuestions();
    expect(prompts).toHaveLength(expectedCount);
    for (const prompt of prompts) {
      expect(prompt.question.length).toBeGreaterThan(0);
      expect(prompt.answer.length).toBeGreaterThan(0);
    }
  });
});

describe('service library references, links and voice', () => {
  it('points every docsUrl at https on an AWS documentation host', () => {
    for (const entry of SERVICE_LIBRARY) {
      expect(isAwsDocumentationUrl(entry.docsUrl), `${entry.id}: ${entry.docsUrl}`).toBe(true);
    }
  });

  it('contains no placeholder text anywhere', () => {
    const offenders: string[] = [];
    for (const entry of SERVICE_LIBRARY) {
      for (const occurrence of collectStrings(entry)) {
        for (const pattern of PLACEHOLDER_PATTERNS) {
          if (pattern.test(occurrence.value)) {
            offenders.push(`${occurrence.path} matched ${pattern}: ${occurrence.value}`);
          }
        }
      }
    }
    expect(offenders).toEqual([]);
  });

  it('gives every service interview questions with worked answers', () => {
    for (const entry of SERVICE_LIBRARY) {
      expect(entry.interviewQuestions.length, entry.id).toBeGreaterThanOrEqual(2);
      for (const item of entry.interviewQuestions) {
        expect(item.answer.length, `${entry.id}: ${item.question}`).toBeGreaterThanOrEqual(80);
      }
    }
  });
});
