/**
 * Content contracts for the AWS service library and the concepts glossary.
 *
 * This module is authored data about AWS, not simulation logic. It defines the
 * shapes once, with zod as the runtime validator, and the rest of the app imports
 * the inferred types. Nothing here may import from `@modules` or `@app`.
 *
 * The two `import type` lines below reach up to `src/simulation/types.ts` only to
 * reuse the `AwsServiceId` and `SimulatorId` unions. They are type-only imports,
 * erased at build time, so no runtime dependency is created and the content
 * library cannot drift away from the simulator registry.
 */
import { z } from 'zod';
import type { AwsServiceId, SimulatorId } from '@simulation/types';

/** Bump when a persisted or cached copy of this content would become invalid. */
export const CONTENT_SCHEMA_VERSION = 1;

/** Hard ceiling for `oneLiner`, enforced by the schema and by the tests. */
export const ONE_LINER_MAX_LENGTH = 90;

/** Hosts allowed in any `docsUrl` field. */
export const AWS_DOCUMENTATION_HOSTS = ['docs.aws.amazon.com', 'aws.amazon.com'] as const;

/**
 * Words the interface must never use. The design doc bans them; the content
 * tests grep for them so a rewrite cannot quietly reintroduce marketing voice.
 */
export const BANNED_MARKETING_WORDS = [
  'seamless',
  'supercharge',
  'unlock',
  'game-changing',
  'revolutionary',
  'ai-powered',
] as const;

/** Fragments that indicate unfinished authoring rather than real content. */
export const PLACEHOLDER_PATTERNS: readonly RegExp[] = [
  /lorem ipsum/i,
  /\bplaceholder\b/i,
  /\bTBD\b/,
  /\bTODO\b/,
  /\[[A-Z]{1,3}\]/,
];

/**
 * Every AWS service the library must cover, in reading order: the six the
 * simulators teach first, then the services the diagrams and scenarios name.
 * `satisfies` proves each id is a member of `AwsServiceId`.
 */
export const AWS_SERVICE_IDS = [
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
] as const satisfies readonly AwsServiceId[];

/** The six services that have an interactive simulator. */
export const SIMULATOR_IDS = [
  's3',
  'ec2',
  'vpc',
  'iam',
  'elb',
  'security-groups',
] as const satisfies readonly SimulatorId[];

export type ContentServiceId = (typeof AWS_SERVICE_IDS)[number];
export type ContentSimulatorId = (typeof SIMULATOR_IDS)[number];

export const serviceCategorySchema = z.enum([
  'storage',
  'compute',
  'network',
  'security',
  'database',
  'integration',
  'observability',
  'management',
]);

export type ServiceCategory = z.infer<typeof serviceCategorySchema>;

/** Mirrors `SimulatorMeta['difficulty']` so cards sort consistently. */
export const difficultySchema = z.enum(['foundation', 'intermediate', 'advanced']);

export type Difficulty = z.infer<typeof difficultySchema>;

export const awsServiceIdSchema = z.enum(AWS_SERVICE_IDS);
export const simulatorIdSchema = z.enum(SIMULATOR_IDS);

/**
 * A documentation link must be https and must point at AWS's own docs. The app
 * renders these as "read the AWS docs" links, so a wrong host is a correctness
 * bug, not a style problem.
 */
export function isAwsDocumentationUrl(value: string): boolean {
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    return false;
  }
  if (parsed.protocol !== 'https:') return false;
  return (AWS_DOCUMENTATION_HOSTS as readonly string[]).includes(parsed.hostname);
}

export const docsUrlSchema = z
  .string()
  .min(1)
  .refine(isAwsDocumentationUrl, {
    message: 'docsUrl must be an https URL on docs.aws.amazon.com or aws.amazon.com',
  });

/** One searchable term inside a service entry. */
export const keyConceptSchema = z.object({
  term: z.string().min(2).max(60),
  definition: z.string().min(20),
});

export type KeyConcept = z.infer<typeof keyConceptSchema>;

/** A pointer to another library entry, with the reason the two relate. */
export const relatedServiceSchema = z.object({
  id: awsServiceIdSchema,
  why: z.string().min(15),
});

export type RelatedService = z.infer<typeof relatedServiceSchema>;

/** A mistake and what it costs. Both parts are mandatory: consequence is the lesson. */
export const commonMistakeSchema = z.object({
  mistake: z.string().min(10),
  consequence: z.string().min(10),
});

export type CommonMistake = z.infer<typeof commonMistakeSchema>;

/** One interview question with a model answer a senior engineer would accept. */
export const interviewQuestionSchema = z.object({
  question: z.string().min(15),
  answer: z.string().min(40),
});

export type InterviewQuestion = z.infer<typeof interviewQuestionSchema>;

/**
 * A complete service-library entry. Every field is required except `simulatorId`,
 * which exists only for the six services that have a simulator.
 */
export const serviceEntrySchema = z.object({
  schemaVersion: z.literal(CONTENT_SCHEMA_VERSION),
  id: awsServiceIdSchema,
  /** Full product name as AWS writes it, for example `Amazon Simple Storage Service`. */
  name: z.string().min(3).max(80),
  /** Short label for dense navigation, for example `S3`. */
  shortName: z.string().min(2).max(24),
  category: serviceCategorySchema,
  /** What it does for whom, in at most 90 characters. */
  oneLiner: z.string().min(20).max(ONE_LINER_MAX_LENGTH),
  /** Two to three sentences on the mechanism. */
  whatItDoes: z.string().min(80),
  whenToUse: z.array(z.string().min(15)).min(3).max(5).readonly(),
  whenNotToUse: z.array(z.string().min(15)).min(2).max(3).readonly(),
  keyConcepts: z.array(keyConceptSchema).min(4).max(8).readonly(),
  /** A worked example with realistic names, in prose or CLI form. */
  practicalExample: z.string().min(80),
  relatedServices: z.array(relatedServiceSchema).min(2).max(5).readonly(),
  costDrivers: z.array(z.string().min(10)).min(3).max(5).readonly(),
  commonMistakes: z.array(commonMistakeSchema).min(3).max(4).readonly(),
  interviewQuestions: z.array(interviewQuestionSchema).min(2).max(3).readonly(),
  docsUrl: docsUrlSchema,
  simulatorId: simulatorIdSchema.optional(),
  difficulty: difficultySchema,
});

export type ServiceEntry = z.infer<typeof serviceEntrySchema>;

/**
 * A glossary entry for an idea that trips learners up. It must carry a concrete
 * example and the mistake it prevents, because a definition alone does not stick.
 */
export const conceptEntrySchema = z.object({
  schemaVersion: z.literal(CONTENT_SCHEMA_VERSION),
  id: z
    .string()
    .min(3)
    .max(48)
    .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, 'concept ids are lower-case kebab-case'),
  term: z.string().min(3).max(60),
  /** Plain-language definition, no jargon that needs its own definition. */
  definition: z.string().min(60),
  /** One concrete situation, with real addresses and resource names. */
  example: z.string().min(40),
  /** The specific error this concept stops you making. */
  mistakeItPrevents: z.string().min(40),
  relatedServiceIds: z.array(awsServiceIdSchema).min(1).max(4).readonly(),
  docsUrl: docsUrlSchema,
  difficulty: difficultySchema,
});

export type ConceptEntry = z.infer<typeof conceptEntrySchema>;

/** One question with its model answer, flattened across the whole library. */
export interface InterviewPrompt {
  readonly serviceId: ContentServiceId;
  readonly serviceName: string;
  readonly question: string;
  readonly answer: string;
}

/** Returns the banned marketing words present in a piece of text, lower-cased. */
export function findBannedWords(text: string): readonly string[] {
  const lowered = text.toLowerCase();
  return BANNED_MARKETING_WORDS.filter((word) => lowered.includes(word));
}

/** True when the text contains an exclamation mark, which the voice rules forbid. */
export function hasExclamationMark(text: string): boolean {
  return text.includes('!');
}
