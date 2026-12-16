/**
 * The S3 report.
 *
 * Pure: the same state always produces the same findings and metrics, and the
 * timestamp is stamped by the simulation engine rather than here, so the report
 * can be compared in tests and reused by the scenario engine.
 */
import type { Evidence, Finding, Metric, SimulationResult } from '@simulation/types';
import { createResult } from '@simulation/evaluate';
import { formatBytes, formatCount, formatUsd } from '@lib/format';
import type { Bucket, S3State, StorageClassId } from './types';
import {
  billableVersions,
  describeStatement,
  evaluatePublicAccess,
  publiclyReadableBuckets,
  visibleObjects,
} from './domain';
import { computeAccountCost, REQUEST_ASSUMPTIONS, STORAGE_CLASSES } from './cost';
import { validateLifecycleRule } from './lifecycle';
import type { S3CostBreakdown } from './cost';

const ARCHIVE_CLASSES: readonly StorageClassId[] = [
  'GLACIER_IR',
  'GLACIER_FLEXIBLE_RETRIEVAL',
  'DEEP_ARCHIVE',
];

const DOCS = {
  blockPublicAccess:
    'https://docs.aws.amazon.com/AmazonS3/latest/userguide/access-control-block-public-access.html',
  versioning: 'https://docs.aws.amazon.com/AmazonS3/latest/userguide/Versioning.html',
  lifecycle: 'https://docs.aws.amazon.com/AmazonS3/latest/userguide/object-lifecycle-mgmt.html',
  storageClasses:
    'https://docs.aws.amazon.com/AmazonS3/latest/userguide/storage-class-intro.html',
  encryption: 'https://docs.aws.amazon.com/AmazonS3/latest/userguide/bucket-encryption.html',
  mfaDelete: 'https://docs.aws.amazon.com/AmazonS3/latest/userguide/MultiFactorAuthenticationDelete.html',
} as const;

function hasEnabledExpiration(bucket: Bucket): boolean {
  return bucket.lifecycleRules.some((rule) => rule.enabled && rule.expirationDays !== null);
}

/** Reads per month above which an archive class is the wrong home for an object. */
const HOT_READ_THRESHOLD = 1000;

function publicBucketFinding(bucket: Bucket): Finding | null {
  const access = evaluatePublicAccess(bucket);
  if (!access.publicRead) return null;

  const decisiveStatement =
    access.decisiveStatementId === null
      ? 'Bucket ACL · AllUsers READ'
      : describeStatement(
          bucket.policy.find((statement) => statement.id === access.decisiveStatementId) ?? {
            id: 'unknown',
            sid: 'Unknown',
            effect: 'Allow',
            principal: '*',
            actions: ['s3:GetObject'],
            resource: 'objects',
          },
        );

  const evidence: Evidence[] = [
    { label: 'Decisive statement', value: decisiveStatement },
    {
      label: 'Route',
      value: bucket.publicAclRead ? 'Bucket ACL and bucket policy' : 'Bucket policy',
    },
    {
      label: 'Block Public Access',
      value: bucket.blockPublicAccess.restrictPublicBuckets
        ? 'Restrict public buckets is on'
        : 'Restrict public buckets is off',
    },
    { label: 'Trace', value: access.trace.summary },
  ];

  return {
    id: `s3:public-bucket:${bucket.name}`,
    area: 'security',
    severity: 'critical',
    title: 'Anyone on the internet can read objects in this bucket',
    detail: `An anonymous caller can run s3:GetObject: ${access.trace.summary.toLowerCase()}. ${decisiveStatement}.`,
    fix: 'Remove the statement that grants s3:GetObject to every principal, then turn on Block Public Access for the bucket.',
    resourceName: bucket.name,
    evidence,
    docsUrl: DOCS.blockPublicAccess,
  };
}

function versioningFinding(bucket: Bucket): Finding | null {
  if (bucket.versioning !== 'off' || bucket.deletesLast30Days === 0) return null;
  return {
    id: `s3:versioning-off:${bucket.name}`,
    area: 'durability',
    severity: 'high',
    title: 'Deletes cannot be undone because versioning is off',
    detail: `This bucket saw ${formatCount(bucket.deletesLast30Days)} delete requests in the last 30 days with versioning off, so each one destroyed the only copy of the object. S3 cannot restore what it no longer has.`,
    fix: 'Turn on versioning. From that point every overwrite and delete keeps the previous version, and a delete marker hides the object instead of destroying it.',
    resourceName: bucket.name,
    evidence: [
      { label: 'Versioning', value: 'Off' },
      { label: 'Deletes in 30 days', value: formatCount(bucket.deletesLast30Days) },
    ],
    docsUrl: DOCS.versioning,
  };
}

function noLifecycleFinding(bucket: Bucket): Finding | null {
  if (bucket.growthGbPerMonth <= 0 || bucket.objects.length === 0) return null;
  if (bucket.lifecycleRules.some((rule) => rule.enabled)) return null;
  return {
    id: `s3:no-lifecycle:${bucket.name}`,
    area: 'cost',
    severity: 'medium',
    title: 'A growing bucket has no lifecycle rule',
    detail: `This bucket adds about ${formatCount(bucket.growthGbPerMonth)} GB a month and no lifecycle rule ever expires or transitions an object, so every byte stays in its current class and stays on the bill forever.`,
    fix: 'Add a lifecycle rule that transitions older objects to a cheaper class and expires what you no longer need.',
    resourceName: bucket.name,
    evidence: [
      { label: 'Growth', value: `${formatCount(bucket.growthGbPerMonth)} GB per month` },
      { label: 'Lifecycle rules', value: formatCount(bucket.lifecycleRules.length) },
    ],
    docsUrl: DOCS.lifecycle,
  };
}

function invalidLifecycleFinding(bucket: Bucket): Finding | null {
  const invalid = bucket.lifecycleRules
    .map((rule) => ({ rule, issues: validateLifecycleRule(rule) }))
    .filter((entry) => entry.issues.length > 0);
  if (invalid.length === 0) return null;

  const first = invalid[0];
  return {
    id: `s3:invalid-lifecycle:${bucket.name}`,
    area: 'configuration',
    severity: 'high',
    title: 'A lifecycle rule in state would be rejected by S3',
    detail: `${first.rule.name}: ${first.issues[0].message}. S3 rejects lifecycle configurations it cannot honour, so this rule would never run and the objects stay where they are.`,
    fix: 'Edit the rule so every transition clears the minimum storage duration of its target class and expiration lands after the last transition.',
    resourceName: bucket.name,
    evidence: invalid.map((entry) => ({
      label: entry.rule.name,
      value: entry.issues[0].message,
    })),
    docsUrl: DOCS.lifecycle,
  };
}

function archiveHotReadsFinding(bucket: Bucket): Finding | null {
  const hot = visibleObjects(bucket).filter(
    (object) => ARCHIVE_CLASSES.includes(object.storageClass) && object.monthlyReads > HOT_READ_THRESHOLD,
  );
  if (hot.length === 0) return null;

  const worst = hot.reduce((current, object) =>
    object.monthlyReads > current.monthlyReads ? object : current,
  );
  const spec = STORAGE_CLASSES[worst.storageClass];
  const monthlyRetrievalUsd =
    hot.reduce(
      (total, object) =>
        total +
        object.monthlyReads * (object.sizeBytes / 1024 ** 3) * STORAGE_CLASSES[object.storageClass].retrievalPerGb,
      0,
    );

  return {
    id: `s3:archive-hot-reads:${bucket.name}`,
    area: 'cost',
    severity: 'medium',
    title: 'Archive storage holds objects that are read every month',
    detail: `Objects in ${spec.label} are read often enough that the retrieval charge and the retrieval latency dominate the saving: ${formatCount(worst.monthlyReads)} reads a month on ${worst.key}, at ${spec.retrievalLatency} per retrieval.`,
    fix: 'Move objects that are read this often to Intelligent-Tiering or Standard-IA, and leave archive classes for data you retrieve a few times a year.',
    resourceName: bucket.name,
    evidence: [
      { label: 'Objects affected', value: formatCount(hot.length) },
      { label: 'Monthly reads', value: formatCount(worst.monthlyReads) },
      { label: 'Retrieval latency', value: spec.retrievalLatency },
      { label: 'Retrieval cost', value: `${formatUsd(monthlyRetrievalUsd)} per month` },
    ],
    docsUrl: DOCS.storageClasses,
  };
}

function minimumDurationFinding(bucket: Bucket): Finding | null {
  const exposed = visibleObjects(bucket).filter((object) => {
    const spec = STORAGE_CLASSES[object.storageClass];
    return spec.minStorageDays > 0 && object.ageDays < spec.minStorageDays;
  });
  if (exposed.length === 0) return null;

  const worst = exposed.reduce((current, object) =>
    STORAGE_CLASSES[object.storageClass].minStorageDays -
      object.ageDays >
    STORAGE_CLASSES[current.storageClass].minStorageDays - current.ageDays
      ? object
      : current,
  );
  const spec = STORAGE_CLASSES[worst.storageClass];
  const billedDays = spec.minStorageDays;
  const unusedDays = spec.minStorageDays - worst.ageDays;

  return {
    id: `s3:ia-minimum-duration:${bucket.name}`,
    area: 'cost',
    severity: 'low',
    title: 'Infrequent-access objects are younger than their minimum duration',
    detail: `${formatCount(exposed.length)} object${exposed.length === 1 ? '' : 's'} sit in classes with a minimum storage duration and were written more recently than that minimum. ${worst.key} is ${formatCount(worst.ageDays)} days old in ${spec.label}, which bills for ${formatCount(billedDays)} days, so deleting it today still charges ${formatCount(unusedDays)} days you never used.`,
    fix: 'Let lifecycle transitions run only after the minimum duration, or keep young objects in Standard until the transition date is safe.',
    resourceName: bucket.name,
    evidence: [
      { label: 'Billed minimum', value: `${formatCount(billedDays)} days` },
      { label: 'Object age', value: `${formatCount(worst.ageDays)} days` },
      { label: 'Class', value: spec.label },
    ],
    docsUrl: DOCS.storageClasses,
  };
}

function smallObjectFinding(bucket: Bucket): Finding | null {
  const small = visibleObjects(bucket).filter((object) => {
    const spec = STORAGE_CLASSES[object.storageClass];
    return spec.minBillableBytes > 0 && object.sizeBytes < spec.minBillableBytes;
  });
  if (small.length === 0) return null;

  const smallest = small.reduce((current, object) =>
    object.sizeBytes < current.sizeBytes ? object : current,
  );
  const spec = STORAGE_CLASSES[smallest.storageClass];

  return {
    id: `s3:ia-small-object:${bucket.name}`,
    area: 'cost',
    severity: 'low',
    title: 'Objects smaller than 128 KB are billed as 128 KB',
    detail: `${formatCount(small.length)} object${small.length === 1 ? '' : 's'} in ${spec.label} are smaller than the 128 KB billable minimum. ${smallest.key} is stored at ${formatBytes(smallest.sizeBytes)} but billed as ${formatBytes(spec.minBillableBytes)}, so the class costs more than the size suggests.`,
    fix: 'Keep objects under 128 KB in S3 Standard or S3 Intelligent-Tiering, where they are billed for exactly what they weigh.',
    resourceName: bucket.name,
    evidence: [
      { label: 'Smallest object', value: formatBytes(smallest.sizeBytes) },
      { label: 'Billed as', value: formatBytes(spec.minBillableBytes) },
      { label: 'Objects affected', value: formatCount(small.length) },
    ],
    docsUrl: DOCS.storageClasses,
  };
}

function encryptionOffFinding(bucket: Bucket): Finding | null {
  if (bucket.defaultEncryption !== 'none' || bucket.objects.length === 0) return null;
  return {
    id: `s3:encryption-off:${bucket.name}`,
    area: 'security',
    severity: 'high',
    title: 'Default encryption is off for a bucket that stores objects',
    detail: 'Objects in this bucket are stored without server-side encryption. Every other control still applies, but anyone who reaches the underlying storage or a leaked copy of it reads plaintext.',
    fix: 'Set default encryption to SSE-S3 (no extra request cost) or SSE-KMS (auditable keys, one KMS request per object).',
    resourceName: bucket.name,
    evidence: [
      { label: 'Default encryption', value: 'Off' },
      { label: 'Stored objects', value: formatCount(visibleObjects(bucket).length) },
    ],
    docsUrl: DOCS.encryption,
  };
}

function encryptionOnFinding(bucket: Bucket): Finding | null {
  if (bucket.defaultEncryption === 'none' || bucket.objects.length === 0) return null;
  return {
    id: `s3:encryption-on:${bucket.name}`,
    area: 'security',
    severity: 'good',
    title: 'Default encryption covers every object written to this bucket',
    detail: `New objects are encrypted at rest with ${bucket.defaultEncryption}, and S3 also encrypts objects written without asking for a class.`,
    resourceName: bucket.name,
    evidence: [{ label: 'Default encryption', value: bucket.defaultEncryption }],
    docsUrl: DOCS.encryption,
  };
}

function lifecycleCoveredFinding(bucket: Bucket): Finding | null {
  if (bucket.growthGbPerMonth <= 0 || !hasEnabledExpiration(bucket)) return null;
  return {
    id: `s3:lifecycle-covered:${bucket.name}`,
    area: 'cost',
    severity: 'good',
    title: 'A lifecycle rule bounds this bucket’s growth',
    detail: 'An enabled rule transitions or expires objects on a schedule, so the bucket cannot grow without limit and older objects stop paying for the hottest class.',
    resourceName: bucket.name,
    evidence: bucket.lifecycleRules
      .filter((rule) => rule.enabled)
      .map((rule) => ({
        label: rule.name,
        value: rule.expirationDays === null ? 'No expiration' : `Expires after ${rule.expirationDays} days`,
      })),
    docsUrl: DOCS.lifecycle,
  };
}

function mfaDeleteFinding(bucket: Bucket): Finding | null {
  if (bucket.versioning !== 'enabled' || bucket.mfaDelete) return null;
  return {
    id: `s3:mfa-delete-off:${bucket.name}`,
    area: 'security',
    severity: 'medium',
    title: 'MFA delete is off on a versioned bucket',
    detail: 'A principal with delete permission can permanently destroy every version of an object without a second factor. MFA delete is the only control that protects the versions themselves.',
    fix: 'Turn on MFA delete, which requires the root user’s MFA token whenever a version is permanently deleted or versioning is changed.',
    resourceName: bucket.name,
    evidence: [
      { label: 'Versioning', value: 'Enabled' },
      { label: 'MFA delete', value: 'Off' },
    ],
    docsUrl: DOCS.mfaDelete,
  };
}

function bucketFindings(bucket: Bucket): Finding[] {
  const candidates = [
    publicBucketFinding(bucket),
    encryptionOffFinding(bucket),
    encryptionOnFinding(bucket),
    versioningFinding(bucket),
    mfaDeleteFinding(bucket),
    invalidLifecycleFinding(bucket),
    noLifecycleFinding(bucket),
    lifecycleCoveredFinding(bucket),
    archiveHotReadsFinding(bucket),
    minimumDurationFinding(bucket),
    smallObjectFinding(bucket),
  ];
  return candidates.filter((finding): finding is Finding => finding !== null);
}

function buildMetrics(
  state: S3State,
  cost: S3CostBreakdown,
  publicBuckets: readonly Bucket[],
): Metric[] {
  const storageByClass = cost.byClass
    .map((entry) => `${STORAGE_CLASSES[entry.storageClass].shortLabel} ${formatUsd(entry.storageUsd)}`)
    .join(', ');

  return [
    {
      id: 's3:cost:monthly',
      label: 'Monthly estimate',
      value: formatUsd(cost.monthlyUsd),
      hint: `Storage ${formatUsd(cost.storageUsd)}, requests ${formatUsd(cost.requestUsd)}, retrieval ${formatUsd(cost.retrievalUsd)}, monitoring ${formatUsd(cost.monitoringUsd)}. Assumes ${REQUEST_ASSUMPTIONS.statement}; us-east-1 list prices.`,
    },
    {
      id: 's3:cost:early-deletion',
      label: 'Early-deletion charge',
      value: formatUsd(cost.earlyDeletionUsd),
      hint: 'Minimum storage durations that would still be billed if you deleted everything today',
    },
    {
      id: 's3:storage:stored-bytes',
      label: 'Stored',
      value: formatBytes(cost.storedBytes),
      hint: `${formatCount(cost.storedVersionCount)} stored versions, delete markers excluded${storageByClass ? ` · ${storageByClass}` : ''}`,
    },
    {
      id: 's3:objects:visible',
      label: 'Visible objects',
      value: formatCount(cost.visibleObjectCount),
      hint: `Keys across ${formatCount(state.buckets.length)} buckets whose current version is not a delete marker`,
    },
    {
      id: 's3:security:public-buckets',
      label: 'Public buckets',
      value: formatCount(publicBuckets.length),
      hint:
        publicBuckets.length === 0
          ? 'No anonymous read path is open'
          : publicBuckets.map((bucket) => bucket.name).join(', '),
    },
  ];
}

export function evaluate(state: S3State): SimulationResult {
  const publicBuckets = publiclyReadableBuckets(state.buckets);
  const findings: Finding[] = [];

  for (const bucket of state.buckets) {
    findings.push(...bucketFindings(bucket));
  }

  if (state.buckets.length === 0) {
    findings.push({
      id: 's3:no-buckets:account',
      area: 'configuration',
      severity: 'info',
      title: 'The account has no buckets',
      detail: 'S3 is an object store: nothing is billed and nothing can be evaluated until at least one bucket exists.',
      fix: 'Create a bucket to get a report, then turn on versioning, Block Public Access and default encryption before the first upload.',
      docsUrl: DOCS.blockPublicAccess,
    });
  }

  const billable = state.buckets.reduce(
    (total, bucket) => total + billableVersions(bucket).length,
    0,
  );

  const headline =
    state.buckets.length === 0
      ? 'No buckets yet: create one to start the simulation'
      : `${formatCount(state.buckets.length)} buckets holding ${formatCount(billable)} versions, ${formatCount(publicBuckets.length)} publicly readable, ${formatCount(findings.length)} findings`;

  return createResult({
    headline,
    findings,
    metrics: buildMetrics(state, computeAccountCost(state), publicBuckets),
  });
}
