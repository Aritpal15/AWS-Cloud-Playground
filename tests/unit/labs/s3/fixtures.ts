import type { Finding } from '@simulation/types';
import type {
  BlockPublicAccess,
  Bucket,
  BucketPolicyStatement,
  LifecycleRule,
  ObjectVersion,
  S3State,
  StorageClassId,
} from '@modules/labs/simulators/s3/types';

/** Every Block Public Access switch on: the safe default for a new bucket. */
export const BPA_ALL_ON: BlockPublicAccess = {
  blockPublicAcls: true,
  ignorePublicAcls: true,
  blockPublicPolicy: true,
  restrictPublicBuckets: true,
};

/** Every Block Public Access switch off: the account-level default in older accounts. */
export const BPA_ALL_OFF: BlockPublicAccess = {
  blockPublicAcls: false,
  ignorePublicAcls: false,
  blockPublicPolicy: false,
  restrictPublicBuckets: false,
};

export function makeObject(
  overrides: Partial<ObjectVersion> & Pick<ObjectVersion, 'key'>,
): ObjectVersion {
  return {
    id: `obj-${overrides.key}-${overrides.versionId ?? 'v1'}`,
    versionId: 'v1',
    isDeleteMarker: false,
    sizeBytes: 1024,
    storageClass: 'STANDARD' satisfies StorageClassId,
    ageDays: 10,
    monthlyReads: 0,
    ...overrides,
  };
}

export function makePublicReadStatement(
  overrides: Partial<BucketPolicyStatement> = {},
): BucketPolicyStatement {
  return {
    id: 'stmt-public-read',
    sid: 'AllowPublicRead',
    effect: 'Allow',
    principal: '*',
    actions: ['s3:GetObject'],
    resource: 'objects',
    ...overrides,
  };
}

export function makeLifecycleRule(overrides: Partial<LifecycleRule> = {}): LifecycleRule {
  return {
    id: 'rule-1',
    name: 'Archive older objects',
    prefix: '',
    enabled: true,
    transitions: [{ id: 'tr-1', afterDays: 30, storageClass: 'STANDARD_IA' }],
    expirationDays: 365,
    noncurrentExpirationDays: 90,
    ...overrides,
  };
}

export function makeBucket(overrides: Partial<Bucket> = {}): Bucket {
  return {
    id: 'bucket-fixture',
    name: 'fixture-bucket',
    versioning: 'off',
    mfaDelete: false,
    defaultEncryption: 'SSE-S3',
    blockPublicAccess: BPA_ALL_ON,
    publicAclRead: false,
    policy: [],
    lifecycleRules: [],
    objects: [],
    tags: [],
    growthGbPerMonth: 0,
    deletesLast30Days: 0,
    ...overrides,
  };
}

export function makeState(...buckets: readonly Bucket[]): S3State {
  return { buckets };
}

export function findingIds(result: { findings: readonly { id: string }[] }): string[] {
  return result.findings.map((finding) => finding.id);
}

export function findingById(
  result: { findings: readonly Finding[] },
  id: string,
): Finding | undefined {
  return result.findings.find((finding) => finding.id === id);
}

export function metricById(
  result: { metrics: readonly { id: string; value: string }[] },
  id: string,
): { id: string; value: string; hint?: string } | undefined {
  return result.metrics.find((metric) => metric.id === id);
}
