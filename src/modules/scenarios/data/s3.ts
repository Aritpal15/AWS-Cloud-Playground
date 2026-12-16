/**
 * Two Amazon S3 scenarios: one about an exposure, one about retention.
 *
 * Both start from the console's own seed state and bias it into their situation,
 * and every check reads either a field a learner can actually change in the
 * workspace (Block Public Access, versioning, encryption, policy statements,
 * lifecycle rules) or a finding from the S3 simulator's own report.
 */
import type { ScenarioDefinition } from '../engine';
import { guardrail, noFindingCheck, stateCheck, findingCheck } from './support/checks';
import { simulatorBaseState } from './support/base';
import { hasFinding } from './support/report';
import { mapList, patch, readBoolean, readNumber, readRecords, readString } from './support/records';

const MEDIA_BUCKET = 'media-origin';
const LOGS_BUCKET = 'logs-archive';

const BPA_ON = {
  blockPublicAcls: true,
  ignorePublicAcls: true,
  blockPublicPolicy: true,
  restrictPublicBuckets: true,
} as const;

const BPA_OFF = {
  blockPublicAcls: false,
  ignorePublicAcls: false,
  blockPublicPolicy: false,
  restrictPublicBuckets: false,
} as const;

interface BucketLookup {
  readonly record: Record<string, unknown> | null;
}

function bucket(state: unknown, name: string): BucketLookup {
  const record = readRecords(state, 'buckets').find((entry) => readString(entry, 'name') === name);
  return { record: record ?? null };
}

function storedObjectCount(bucketRecord: Record<string, unknown> | null): number {
  if (!bucketRecord) return 0;
  return readRecords(bucketRecord, 'objects').filter(
    (object) => readBoolean(object, 'isDeleteMarker') !== true,
  ).length;
}

function enabledRules(bucketRecord: Record<string, unknown> | null) {
  if (!bucketRecord) return [];
  return readRecords(bucketRecord, 'lifecycleRules').filter(
    (rule) => readBoolean(rule, 'enabled') === true,
  );
}

/** Bias every bucket in the state with a per-bucket patch. */
function patchBuckets(
  state: unknown,
  apply: (bucketRecord: Record<string, unknown>) => Record<string, unknown>,
): Record<string, unknown> {
  return mapList(state, 'buckets', apply);
}

/**
 * The state a different scenario expects: the media bucket closed, the log
 * archive quiet. Used so each scenario's report contains only its own problem.
 */
function quietLogsArchive(state: unknown): Record<string, unknown> {
  return patchBuckets(state, (bucketRecord) => {
    if (readString(bucketRecord, 'name') !== LOGS_BUCKET) return bucketRecord;
    return patch(bucketRecord, {
      versioning: 'enabled',
      mfaDelete: true,
      defaultEncryption: 'SSE-S3',
      blockPublicAccess: BPA_ON,
      lifecycleRules: [
        {
          id: 'rule-quiet-archive',
          name: 'Age out the log archive',
          prefix: '',
          enabled: true,
          transitions: [{ id: 'tr-quiet-ia', afterDays: 30, storageClass: 'STANDARD_IA' }],
          expirationDays: 400,
          noncurrentExpirationDays: 30,
        },
      ],
      objects: readRecords(bucketRecord, 'objects').map((object) =>
        patch(object, { storageClass: 'STANDARD', ageDays: 200, monthlyReads: 20 }),
      ),
    });
  });
}

/* -------------------------------------------------------------------------- */
/* 1. An exposure: the marketing bucket anything can read                     */
/* -------------------------------------------------------------------------- */

const publicMediaScenario: ScenarioDefinition<Record<string, unknown>> = {
  id: 's3-public-media-exposure',
  simulatorId: 's3',
  title: 'The marketing images anyone with the URL can read',
  area: 'security',
  difficulty: 'foundation',
  estimatedMinutes: 15,
  brief:
    'A penetration test found every object in media-origin readable by anyone who has the URL, with no signature and no CDN in front of it. The site still has to serve those images to signed-in customers, so the fix cannot be "make the bucket private and stop". Legal wants Block Public Access switched on for the bucket as well, so nobody can re-open it by adding a statement next month.',
  objectives: [
    'Remove the statement that lets an anonymous caller read objects',
    'Leave an allow in place for principals inside the account, so the application keeps reading',
    'Turn on Block Public Access for media-origin',
    'Keep default encryption and every stored object',
  ],
  guardrails: [
    guardrail({
      id: 'bucket-survives',
      label: 'The bucket is not deleted',
      violated: (state) => bucket(state, MEDIA_BUCKET).record === null,
      explanation:
        'Deleting the bucket removes the objects the site serves and every version kept for rollback. An exposure is closed by changing who may read it, not by destroying the data.',
    }),
    guardrail({
      id: 'versioning-survives',
      label: 'Versioning stays enabled',
      violated: (state) => readString(bucket(state, MEDIA_BUCKET).record, 'versioning') !== 'enabled',
      explanation:
        'Versioning is what restores an object that was overwritten or deleted by mistake. Turning it off while closing a different hole trades a recoverable incident for an unrecoverable one.',
    }),
  ],
  createState() {
    const base = quietLogsArchive(simulatorBaseState('s3'));
    return patchBuckets(base, (bucketRecord) => {
      if (readString(bucketRecord, 'name') !== MEDIA_BUCKET) return bucketRecord;
      return patch(bucketRecord, {
        versioning: 'enabled',
        defaultEncryption: 'SSE-KMS',
        blockPublicAccess: BPA_OFF,
        publicAclRead: false,
      });
    });
  },
  checks: [
    noFindingCheck({
      id: 'no-anonymous-read',
      weight: 3,
      simulatorId: 's3',
      selector: { idPrefix: 's3:public-bucket:' },
      label: 'No bucket is readable by an anonymous caller',
      explanation:
        'A policy statement still grants s3:GetObject to every principal, and Block Public Access does not block it, so an anonymous GET succeeds without any credential.',
      affirmation:
        'Anonymous reads fail: no allow statement reaches an outside caller and Block Public Access is not the only thing standing in the way.',
    }),
    stateCheck({
      id: 'bpa-restrict-public',
      weight: 2,
      label: 'media-origin refuses public access through Block Public Access',
      explanation:
        'Restrict public buckets is off for media-origin, so the next policy statement that names every principal takes effect the moment it is saved.',
      affirmation:
        'Restrict public buckets is on, so S3 rejects a public policy for this bucket even if one is added later.',
      evaluate: (state) => {
        const record = bucket(state, MEDIA_BUCKET).record;
        const bpa = record ? record.blockPublicAccess : null;
        return readBoolean(bpa, 'restrictPublicBuckets') === true;
      },
    }),
    stateCheck({
      id: 'app-read-preserved',
      weight: 2,
      label: 'The application can still read objects in the account',
      explanation:
        'With the anonymous statement removed nothing grants s3:GetObject to the account either, so the storefront now receives AccessDenied for every image.',
      affirmation:
        'An allow statement grants s3:GetObject to principals inside the account, so the application reads the images without the bucket being public.',
      evaluate: (state) => {
        const record = bucket(state, MEDIA_BUCKET).record;
        if (!record) return false;
        return readRecords(record, 'policy').some(
          (statement) =>
            readString(statement, 'effect') === 'Allow' &&
            readString(statement, 'principal') === 'account' &&
            Array.isArray(statement.actions) &&
            statement.actions.includes('s3:GetObject'),
        );
      },
    }),
    noFindingCheck({
      id: 'encryption-kept',
      weight: 1,
      simulatorId: 's3',
      selector: { idPrefix: 's3:encryption-off:' },
      label: 'Default encryption still covers every stored object',
      explanation:
        'A bucket that stores objects has default encryption switched off, so the data sits unencrypted at rest and a leaked copy reads plaintext.',
      affirmation: 'Every bucket that holds objects encrypts new objects by default.',
    }),
    stateCheck({
      id: 'objects-intact',
      weight: 1,
      label: 'The renders are still in the bucket',
      explanation:
        'media-origin no longer holds the objects the site serves, so the exposure was closed by deleting the content instead of the grant.',
      affirmation: 'media-origin still stores the render objects it stored before the fix.',
      evaluate: (state) => storedObjectCount(bucket(state, MEDIA_BUCKET).record) >= 3,
    }),
  ],
  hints: [
    'Read one policy statement at a time: the one that names every principal is the one that opens the bucket.',
    'S3 refuses a public policy when Block Public Access is on, but the reverse is also true: a policy that names every principal does nothing while Restrict public buckets is on.',
    'Before you remove the anonymous allow, decide who should still be able to read. In this account that is the role the application runs as.',
  ],
};

/* -------------------------------------------------------------------------- */
/* 2. Retention: the invoices nobody can restore                              */
/* -------------------------------------------------------------------------- */

const retentionScenario: ScenarioDefinition<Record<string, unknown>> = {
  id: 's3-invoice-retention',
  simulatorId: 's3',
  title: 'Finance lost a month of invoices to an overwrite',
  area: 'storage',
  difficulty: 'intermediate',
  estimatedMinutes: 20,
  brief:
    'A deployment re-uploaded last quarter under the same key and every invoice export in logs-archive was replaced. The previous copies were gone because versioning was off. The archive also bills for storage that never ages out, and audit wants two things in writing: an overwrite must leave the old copy recoverable, and an export must stop costing money after the retention window instead of staying forever.',
  objectives: [
    'Turn versioning on for logs-archive, so an overwrite keeps the previous copy',
    'Add a lifecycle rule that expires noncurrent versions after the retention window',
    'Bound how long a current export is kept, without cutting inside the audit window',
    'Encrypt the archive at rest',
  ],
  guardrails: [
    guardrail({
      id: 'no-bucket-becomes-public',
      label: 'No bucket becomes publicly readable',
      violated: (state) => hasFinding('s3', state, { idPrefix: 's3:public-bucket:' }),
      explanation:
        'A bucket in this account answers anonymous GET requests. Retention work never requires opening a bucket to the internet, and the log archive carries customer data.',
    }),
    guardrail({
      id: 'exports-survive',
      label: 'The invoice exports stay in the bucket',
      violated: (state) => storedObjectCount(bucket(state, LOGS_BUCKET).record) < 3,
      explanation:
        'The exports are the evidence the audit is asking about. Deleting them to make the bill smaller removes the thing being audited.',
    }),
  ],
  createState() {
    const closed = patchBuckets(simulatorBaseState('s3'), (bucketRecord) => {
      if (readString(bucketRecord, 'name') !== MEDIA_BUCKET) return bucketRecord;
      return patch(bucketRecord, {
        versioning: 'enabled',
        mfaDelete: true,
        defaultEncryption: 'SSE-KMS',
        blockPublicAccess: BPA_ON,
        policy: readRecords(bucketRecord, 'policy').filter(
          (statement) => readString(statement, 'principal') !== '*',
        ),
      });
    });

    return patchBuckets(closed, (bucketRecord) => {
      if (readString(bucketRecord, 'name') !== LOGS_BUCKET) return bucketRecord;
      return patch(bucketRecord, {
        versioning: 'off',
        mfaDelete: false,
        defaultEncryption: 'none',
        blockPublicAccess: BPA_ON,
        lifecycleRules: [],
        growthGbPerMonth: 60,
        deletesLast30Days: 12,
        objects: [
          {
            id: 'obj-inv-q3',
            key: 'invoices/2026-q3.csv',
            versionId: 'null',
            isDeleteMarker: false,
            sizeBytes: 8 * 1024 ** 2,
            storageClass: 'STANDARD',
            ageDays: 96,
            monthlyReads: 40,
          },
          {
            id: 'obj-inv-q4',
            key: 'invoices/2026-q4.csv',
            versionId: 'null',
            isDeleteMarker: false,
            sizeBytes: 9 * 1024 ** 2,
            storageClass: 'STANDARD',
            ageDays: 34,
            monthlyReads: 120,
          },
          {
            id: 'obj-inv-manifest',
            key: 'invoices/manifest.json',
            versionId: 'null',
            isDeleteMarker: false,
            sizeBytes: 48 * 1024,
            storageClass: 'STANDARD',
            ageDays: 12,
            monthlyReads: 12,
          },
        ],
      });
    });
  },
  checks: [
    stateCheck({
      id: 'versioning-on',
      weight: 3,
      label: 'logs-archive keeps a copy of every version it writes',
      explanation:
        'Versioning is off for logs-archive, so an overwrite replaces the only copy and a delete removes the object outright. Nothing can be restored afterwards.',
      affirmation:
        'Versioning is enabled, so every write creates a new version and the previous copy stays readable.',
      evaluate: (state) => readString(bucket(state, LOGS_BUCKET).record, 'versioning') === 'enabled',
    }),
    noFindingCheck({
      id: 'no-versioning-finding',
      weight: 1,
      simulatorId: 's3',
      selector: { idPrefix: 's3:versioning-off:' },
      label: 'The report no longer flags deletes it cannot undo',
      explanation:
        'The simulator still sees deletes against a bucket without versioning, which is the exact combination that destroyed the invoices.',
      affirmation: 'Deletes against this bucket now write a delete marker instead of destroying data.',
    }),
    stateCheck({
      id: 'noncurrent-expiry',
      weight: 2,
      label: 'Overwritten versions expire after the retention window',
      explanation:
        'No enabled lifecycle rule expires noncurrent versions, so every overwritten copy is stored and billed for ever.',
      affirmation:
        'An enabled rule expires noncurrent versions, so superseded copies leave the bill on a schedule.',
      evaluate: (state) => {
        const rules = enabledRules(bucket(state, LOGS_BUCKET).record);
        return rules.some((rule) => readNumber(rule, 'noncurrentExpirationDays') !== null);
      },
    }),
    stateCheck({
      id: 'current-expiry',
      weight: 2,
      label: 'Current exports expire after the audit window, not before it',
      explanation:
        'No enabled rule expires current objects, or the one that does expires them inside the 90-day audit window, which would delete evidence before the audit closes.',
      affirmation:
        'An enabled rule expires current objects at or beyond the 90-day audit window, so the archive stays useful and still ends.',
      evaluate: (state) => {
        const rules = enabledRules(bucket(state, LOGS_BUCKET).record);
        return rules.some((rule) => {
          const days = readNumber(rule, 'expirationDays');
          return days !== null && days >= 90;
        });
      },
    }),
    findingCheck({
      id: 'lifecycle-covers-growth',
      weight: 1,
      simulatorId: 's3',
      selector: { idPrefix: 's3:lifecycle-covered:' },
      label: 'The simulator agrees this bucket\u2019s growth is bounded',
      explanation:
        'A growing bucket has no enabled rule that expires anything, so its bill grows with every month of exports.',
      affirmation: 'The report shows an enabled rule bounding how large this bucket can grow.',
    }),
    noFindingCheck({
      id: 'archive-encrypted',
      weight: 2,
      simulatorId: 's3',
      selector: { idPrefix: 's3:encryption-off:' },
      label: 'The archive is encrypted at rest',
      explanation:
        'logs-archive stores objects with default encryption off, so customer invoice data sits in plaintext on the underlying storage.',
      affirmation: 'Every bucket holding objects now encrypts them by default.',
    }),
  ],
  hints: [
    'Versioning is a one-way switch: once a bucket has been versioned it can only be suspended, never returned to unversioned.',
    'Two separate entries decide what a lifecycle rule does to an overwrite: expiration of current versions, and expiration of noncurrent versions.',
    'A rule that expires current objects at 30 days would delete evidence the audit has not finished reading. The window is 90 days.',
  ],
};

export const S3_SCENARIOS: readonly ScenarioDefinition<Record<string, unknown>>[] = [
  publicMediaScenario,
  retentionScenario,
];
