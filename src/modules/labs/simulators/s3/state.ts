/**
 * Seeded state and the untrusted-data boundary for Amazon S3.
 *
 * `createState` is a hand-authored teaching configuration: a media bucket that
 * is accidentally public and versioned, and a log archive that is unencrypted,
 * unversioned, growing and sitting on archive classes it reads from. The first
 * paint already has something to find, and every control can change the report.
 */
import { z } from 'zod';
import type { Bucket, S3State } from './types';

export const S3_SCHEMA_VERSION = 1;

const storageClassSchema = z.enum([
  'STANDARD',
  'INTELLIGENT_TIERING',
  'STANDARD_IA',
  'ONEZONE_IA',
  'GLACIER_IR',
  'GLACIER_FLEXIBLE_RETRIEVAL',
  'DEEP_ARCHIVE',
]);

const bucketActionSchema = z.enum([
  's3:GetObject',
  's3:PutObject',
  's3:DeleteObject',
  's3:ListBucket',
]);

const blockPublicAccessSchema = z.object({
  blockPublicAcls: z.boolean(),
  ignorePublicAcls: z.boolean(),
  blockPublicPolicy: z.boolean(),
  restrictPublicBuckets: z.boolean(),
});

const policyStatementSchema = z.object({
  id: z.string().min(1).max(128),
  sid: z.string().max(128),
  effect: z.enum(['Allow', 'Deny']),
  principal: z.enum(['*', 'account']),
  actions: z.array(bucketActionSchema),
  resource: z.enum(['bucket', 'objects', 'both']),
});

const transitionSchema = z.object({
  id: z.string().min(1).max(128),
  afterDays: z.number().int().min(0).max(36_500),
  storageClass: storageClassSchema,
});

const lifecycleRuleSchema = z.object({
  id: z.string().min(1).max(128),
  name: z.string().min(1).max(128),
  prefix: z.string().max(1024),
  enabled: z.boolean(),
  transitions: z.array(transitionSchema),
  expirationDays: z.number().int().min(1).max(36_500).nullable(),
  noncurrentExpirationDays: z.number().int().min(1).max(36_500).nullable(),
});

const objectVersionSchema = z.object({
  id: z.string().min(1).max(128),
  key: z.string().min(1).max(1024),
  versionId: z.string().min(1).max(128),
  isDeleteMarker: z.boolean(),
  sizeBytes: z.number().int().min(0).max(5 * 1024 ** 4),
  storageClass: storageClassSchema,
  ageDays: z.number().int().min(0).max(36_500),
  monthlyReads: z.number().int().min(0).max(100_000_000),
});

const tagSchema = z.object({
  key: z.string().min(1).max(128),
  value: z.string().max(256),
});

const bucketSchema = z.object({
  id: z.string().min(1).max(128),
  name: z.string().min(1).max(255),
  versioning: z.enum(['off', 'enabled', 'suspended']),
  mfaDelete: z.boolean(),
  defaultEncryption: z.enum(['none', 'SSE-S3', 'SSE-KMS']),
  blockPublicAccess: blockPublicAccessSchema,
  publicAclRead: z.boolean(),
  policy: z.array(policyStatementSchema),
  lifecycleRules: z.array(lifecycleRuleSchema),
  objects: z.array(objectVersionSchema),
  tags: z.array(tagSchema),
  growthGbPerMonth: z.number().min(0).max(1_000_000),
  deletesLast30Days: z.number().int().min(0).max(1_000_000),
});

export const s3StateSchema = z.object({ buckets: z.array(bucketSchema) });

const MiB = 1024 ** 2;

function mediaOriginBucket(): Bucket {
  return {
    id: 'bkt-media-origin',
    name: 'media-origin',
    versioning: 'enabled',
    mfaDelete: false,
    defaultEncryption: 'SSE-KMS',
    blockPublicAccess: {
      blockPublicAcls: false,
      ignorePublicAcls: false,
      blockPublicPolicy: false,
      restrictPublicBuckets: false,
    },
    publicAclRead: false,
    policy: [
      {
        id: 'stmt-media-public-read',
        sid: 'AllowPublicRead',
        effect: 'Allow',
        principal: '*',
        actions: ['s3:GetObject'],
        resource: 'objects',
      },
      {
        id: 'stmt-media-app-write',
        sid: 'AllowAppRoleWrite',
        effect: 'Allow',
        principal: 'account',
        actions: ['s3:PutObject', 's3:DeleteObject'],
        resource: 'objects',
      },
    ],
    lifecycleRules: [
      {
        id: 'rule-media-tiering',
        name: 'Move renders to Standard-IA',
        prefix: 'renders/',
        enabled: true,
        transitions: [{ id: 'tr-media-ia', afterDays: 30, storageClass: 'STANDARD_IA' }],
        expirationDays: 365,
        noncurrentExpirationDays: 30,
      },
    ],
    objects: [
      {
        id: 'obj-hero-v1',
        key: 'renders/hero-cloud-deck.jpg',
        versionId: 'v1',
        isDeleteMarker: false,
        sizeBytes: 50 * MiB,
        storageClass: 'STANDARD',
        ageDays: 12,
        monthlyReads: 240_000,
      },
      {
        id: 'obj-atmosphere-v1',
        key: 'renders/atmosphere-01.png',
        versionId: 'v1',
        isDeleteMarker: false,
        sizeBytes: 32 * MiB,
        storageClass: 'STANDARD',
        ageDays: 44,
        monthlyReads: 18_000,
      },
      {
        id: 'obj-hero-alt-v1',
        key: 'originals/hero-alt.jpg',
        versionId: 'v1',
        isDeleteMarker: false,
        sizeBytes: 23 * MiB,
        storageClass: 'STANDARD',
        ageDays: 21,
        monthlyReads: 40,
      },
      {
        id: 'obj-hero-alt-v2',
        key: 'originals/hero-alt.jpg',
        versionId: 'v2',
        isDeleteMarker: true,
        sizeBytes: 0,
        storageClass: 'STANDARD',
        ageDays: 6,
        monthlyReads: 0,
      },
      {
        id: 'obj-thumb-v1',
        key: 'thumbs/hero-cloud-deck-320.jpg',
        versionId: 'v1',
        isDeleteMarker: false,
        sizeBytes: 60 * 1024,
        storageClass: 'STANDARD_IA',
        ageDays: 31,
        monthlyReads: 900,
      },
    ],
    tags: [{ key: 'team', value: 'brand' }],
    growthGbPerMonth: 24,
    deletesLast30Days: 3,
  };
}

function logsArchiveBucket(): Bucket {
  return {
    id: 'bkt-logs-archive',
    name: 'logs-archive',
    versioning: 'off',
    mfaDelete: false,
    defaultEncryption: 'none',
    blockPublicAccess: {
      blockPublicAcls: true,
      ignorePublicAcls: true,
      blockPublicPolicy: true,
      restrictPublicBuckets: true,
    },
    publicAclRead: false,
    policy: [
      {
        id: 'stmt-logs-deny-delete',
        sid: 'DenyObjectDeletion',
        effect: 'Deny',
        principal: '*',
        actions: ['s3:DeleteObject'],
        resource: 'objects',
      },
    ],
    lifecycleRules: [],
    objects: [
      {
        id: 'obj-access-1',
        key: '2026/11/access-1.log.gz',
        versionId: 'null',
        isDeleteMarker: false,
        sizeBytes: 12 * MiB,
        storageClass: 'GLACIER_FLEXIBLE_RETRIEVAL',
        ageDays: 45,
        monthlyReads: 4200,
      },
      {
        id: 'obj-access-2',
        key: '2026/11/access-2.log.gz',
        versionId: 'null',
        isDeleteMarker: false,
        sizeBytes: 8 * MiB,
        storageClass: 'DEEP_ARCHIVE',
        ageDays: 20,
        monthlyReads: 0,
      },
      {
        id: 'obj-access-31',
        key: '2026/10/access-31.log.gz',
        versionId: 'null',
        isDeleteMarker: false,
        sizeBytes: 2 * MiB,
        storageClass: 'STANDARD_IA',
        ageDays: 14,
        monthlyReads: 30,
      },
      {
        id: 'obj-manifest',
        key: 'manifest.json',
        versionId: 'null',
        isDeleteMarker: false,
        sizeBytes: 64 * 1024,
        storageClass: 'STANDARD_IA',
        ageDays: 40,
        monthlyReads: 12,
      },
    ],
    tags: [{ key: 'team', value: 'platform' }],
    growthGbPerMonth: 60,
    deletesLast30Days: 12,
  };
}

/** A realistic, small, interesting starting configuration — never an empty canvas. */
export function createState(): S3State {
  return { buckets: [mediaOriginBucket(), logsArchiveBucket()] };
}

/**
 * Validate locally persisted data. Returns `null` for anything this build cannot
 * trust, which is the signal for the workspace to offer a reset instead of
 * rendering a half-broken simulation. Never throws.
 */
export function migrate(raw: unknown, fromVersion: number): S3State | null {
  if (fromVersion !== S3_SCHEMA_VERSION) return null;
  const parsed = s3StateSchema.safeParse(raw);
  if (!parsed.success) return null;
  return parsed.data;
}

/** Bucket ids the simulator seeds, so the workspace can select one on first paint. */
export const S3_SEED_BUCKET_IDS = {
  mediaOrigin: 'bkt-media-origin',
  logsArchive: 'bkt-logs-archive',
} as const;
