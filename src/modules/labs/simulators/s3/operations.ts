/**
 * Every operation the S3 workspace can perform.
 *
 * Each function is pure — it takes the current state and returns the next state
 * plus the audit label, verdict and explanation the shell records. Nothing here
 * mutates its input, reads a clock or touches storage.
 */
import type { TraceResult, TraceStep } from '@simulation/types';
import { createId, validateBucketName } from '@lib/ids';
import type {
  BlockPublicAccess,
  Bucket,
  BucketAction,
  BucketPolicyStatement,
  EncryptionMode,
  LifecycleRule,
  ObjectVersion,
  OperationOutcome,
  S3State,
  StorageClassId,
  VersioningStatus,
} from './types';
import { evaluatePublicAccess, policyDenies, visibleObjects } from './domain';
import { validateLifecycleRule, lifecycleValidationTrace } from './lifecycle';
import { STORAGE_CLASSES } from './cost';
import { formatBytes } from '@lib/format';

const MAX_OBJECT_BYTES = 5 * 1024 ** 4;

const BLOCK_PUBLIC_ACCESS_DEFAULTS: BlockPublicAccess = {
  blockPublicAcls: true,
  ignorePublicAcls: true,
  blockPublicPolicy: true,
  restrictPublicBuckets: true,
};

const BLOCK_PUBLIC_ACCESS_LABELS: Readonly<Record<keyof BlockPublicAccess, string>> = {
  blockPublicAcls: 'Block public ACLs',
  ignorePublicAcls: 'Ignore public ACLs',
  blockPublicPolicy: 'Block public bucket policies',
  restrictPublicBuckets: 'Restrict public buckets',
};

function findBucket(state: S3State, bucketId: string): Bucket | undefined {
  return state.buckets.find((bucket) => bucket.id === bucketId);
}

function replaceBucket(state: S3State, bucket: Bucket): S3State {
  return {
    buckets: state.buckets.map((existing) => (existing.id === bucket.id ? bucket : existing)),
  };
}

function rejected(state: S3State, label: string, detail: string, trace?: TraceResult): OperationOutcome {
  const outcome: OperationOutcome = { status: 'rejected', state, label, detail };
  return trace ? { ...outcome, trace } : outcome;
}

function denied(state: S3State, label: string, detail: string, trace: TraceResult): OperationOutcome {
  return { status: 'denied', state, label, detail, trace };
}

function applied(
  state: S3State,
  label: string,
  detail: string,
  trace?: TraceResult,
): OperationOutcome {
  const outcome: OperationOutcome = { status: 'applied', state, label, detail };
  return trace ? { ...outcome, trace } : outcome;
}

function missingBucket(state: S3State, bucketId: string, label: string): OperationOutcome {
  return rejected(state, label, `Bucket ${bucketId} was not found in this account`);
}

function traceOf(steps: readonly { verdict: TraceStep['verdict']; source: string; detail: string }[], outcome: 'allow' | 'deny', summary: string): TraceResult {
  return {
    outcome,
    summary,
    steps: steps.map((step, index) => ({
      step: index + 1,
      verdict: step.verdict,
      source: step.source,
      detail: step.detail,
    })),
  };
}

export interface CreateBucketInput {
  readonly name: string;
  readonly versioning?: VersioningStatus;
  readonly defaultEncryption?: EncryptionMode;
}

export function createBucket(state: S3State, input: CreateBucketInput): OperationOutcome {
  const label = 'Create bucket';
  const name = input.name.trim();
  const validation = validateBucketName(name);
  const duplicate = state.buckets.some(
    (bucket) => bucket.name.toLowerCase() === name.toLowerCase(),
  );

  const trace = traceOf(
    [
      {
        verdict: validation.ok ? 'allow' : 'deny',
        source: 'Bucket name rules',
        detail: validation.ok
          ? `"${name}" follows the S3 naming rules`
          : validation.reason,
      },
      {
        verdict: duplicate ? 'deny' : 'allow',
        source: 'Global namespace',
        detail: duplicate
          ? `A bucket named "${name}" already exists in this account`
          : `"${name}" is not in use in this account`,
      },
    ],
    validation.ok && !duplicate ? 'allow' : 'deny',
    validation.ok && !duplicate
      ? `"${name}" can be created`
      : validation.ok
        ? `"${name}" is already taken`
        : validation.reason,
  );

  if (!validation.ok) return rejected(state, label, validation.reason, trace);
  if (duplicate) {
    return rejected(
      state,
      label,
      `A bucket named "${name}" already exists. Bucket names are globally unique across every AWS account, so the name cannot be reused.`,
      trace,
    );
  }

  const bucket: Bucket = {
    id: createId('bkt'),
    name,
    versioning: input.versioning ?? 'off',
    mfaDelete: false,
    defaultEncryption: input.defaultEncryption ?? 'SSE-S3',
    blockPublicAccess: BLOCK_PUBLIC_ACCESS_DEFAULTS,
    publicAclRead: false,
    policy: [],
    lifecycleRules: [],
    objects: [],
    tags: [],
    growthGbPerMonth: 0,
    deletesLast30Days: 0,
  };

  return applied(
    { buckets: [...state.buckets, bucket] },
    'Created bucket',
    `Created ${name} with Block Public Access on and ${bucket.defaultEncryption} default encryption. Versioning is off until you turn it on.`,
  );
}

export function deleteBucket(state: S3State, bucketId: string): OperationOutcome {
  const label = 'Delete bucket';
  const bucket = findBucket(state, bucketId);
  if (!bucket) return missingBucket(state, bucketId, label);

  const stored = bucket.objects.length;
  if (stored > 0) {
    const deleteMarkers = bucket.objects.filter((object) => object.isDeleteMarker).length;
    const trace = traceOf(
      [
        {
          verdict: 'deny',
          source: 'Bucket contents',
          detail: `${stored} object versions are stored (${deleteMarkers} delete markers, ${stored - deleteMarkers} object versions)`,
        },
        {
          verdict: 'deny',
          source: 'DeleteBucket',
          detail: 'S3 refuses to delete a bucket that still holds object versions',
        },
      ],
      'deny',
      `BucketNotEmpty: ${bucket.name} must be emptied before it can be deleted`,
    );
    return rejected(
      state,
      label,
      `BucketNotEmpty: ${bucket.name} still stores ${stored} object versions including delete markers. Delete every version, then delete the bucket.`,
      trace,
    );
  }

  return applied(
    { buckets: state.buckets.filter((candidate) => candidate.id !== bucketId) },
    'Deleted bucket',
    `Deleted ${bucket.name}. The name returns to the global namespace and anyone may claim it.`,
  );
}

export interface UploadObjectInput {
  readonly key: string;
  readonly sizeBytes: number;
  readonly storageClass: StorageClassId;
  readonly monthlyReads?: number;
}

function keyProblem(key: string): string | null {
  if (key.trim().length === 0) return 'An object key is required';
  if (key.startsWith('/')) return 'Object keys cannot start with a slash';
  if (key.length > 1024) return 'Object keys are limited to 1,024 bytes';
  return null;
}

export function uploadObject(
  state: S3State,
  bucketId: string,
  input: UploadObjectInput,
): OperationOutcome {
  const label = 'Upload object';
  const bucket = findBucket(state, bucketId);
  if (!bucket) return missingBucket(state, bucketId, label);

  const problem = keyProblem(input.key);
  if (problem) return rejected(state, label, problem);
  if (!Number.isInteger(input.sizeBytes) || input.sizeBytes < 0) {
    return rejected(state, label, 'Object size must be zero or more bytes');
  }
  if (input.sizeBytes > MAX_OBJECT_BYTES) {
    return rejected(state, label, 'A single S3 object is limited to 5 TiB');
  }
  if (!(input.storageClass in STORAGE_CLASSES)) {
    return rejected(state, label, `Unknown storage class ${String(input.storageClass)}`);
  }
  if (input.monthlyReads !== undefined && (!Number.isInteger(input.monthlyReads) || input.monthlyReads < 0)) {
    return rejected(state, label, 'Monthly reads must be zero or more');
  }

  if (policyDenies(bucket, 's3:PutObject')) {
    const statement = bucket.policy.find(
      (candidate) =>
        candidate.effect === 'Deny' &&
        candidate.principal === '*' &&
        candidate.actions.includes('s3:PutObject'),
    );
    const trace = traceOf(
      [
        {
          verdict: 'deny',
          source: 'Bucket policy',
          detail: `Statement ${statement?.sid ?? 'Deny'} explicitly denies s3:PutObject, and an explicit deny always wins`,
        },
      ],
      'deny',
      `s3:PutObject is denied by the bucket policy of ${bucket.name}`,
    );
    return denied(state, label, `AccessDenied: statement ${statement?.sid ?? 'Deny'} denies s3:PutObject on ${bucket.name}`, trace);
  }

  const versionId =
    bucket.versioning === 'enabled' ? createId('v') : 'null';
  const record: ObjectVersion = {
    id: createId('obj'),
    key: input.key,
    versionId,
    isDeleteMarker: false,
    sizeBytes: input.sizeBytes,
    storageClass: input.storageClass,
    ageDays: 0,
    monthlyReads: input.monthlyReads ?? 0,
  };

  let objects: ObjectVersion[];
  let versioningNote: string;
  if (bucket.versioning === 'enabled') {
    objects = [...bucket.objects, record];
    versioningNote = 'Versioning is on, so the previous version is retained and still billed.';
  } else if (bucket.versioning === 'suspended') {
    objects = [
      ...bucket.objects.filter(
        (object) => !(object.key === input.key && object.versionId === 'null'),
      ),
      record,
    ];
    versioningNote =
      'Versioning is suspended, so the new object replaced the null version and older versions are retained.';
  } else {
    objects = [...bucket.objects.filter((object) => object.key !== input.key), record];
    versioningNote =
      'Versioning is off, so any previous object at this key was overwritten with no way to recover it.';
  }

  return applied(
    replaceBucket(state, { ...bucket, objects }),
    'Uploaded object',
    `Uploaded ${formatBytes(input.sizeBytes)} of ${STORAGE_CLASSES[input.storageClass].label} storage to ${bucket.name}/${input.key}. ${versioningNote}`,
  );
}

export function deleteObject(state: S3State, bucketId: string, key: string): OperationOutcome {
  const label = 'Delete object';
  const bucket = findBucket(state, bucketId);
  if (!bucket) return missingBucket(state, bucketId, label);

  const stored = bucket.objects.filter((object) => object.key === key);
  if (stored.length === 0) {
    return rejected(state, label, `No object at key "${key}" was found in ${bucket.name}`);
  }
  const current = stored[stored.length - 1];
  if (current.isDeleteMarker) {
    return rejected(
      state,
      label,
      `There is no visible object at "${key}": the current version is a delete marker. Upload a new version to restore the key.`,
    );
  }

  if (policyDenies(bucket, 's3:DeleteObject')) {
    const statement = bucket.policy.find(
      (candidate) =>
        candidate.effect === 'Deny' &&
        candidate.principal === '*' &&
        candidate.actions.includes('s3:DeleteObject'),
    );
    const trace = traceOf(
      [
        {
          verdict: 'deny',
          source: 'Bucket policy',
          detail: `Statement ${statement?.sid ?? 'Deny'} explicitly denies s3:DeleteObject`,
        },
      ],
      'deny',
      `s3:DeleteObject is denied by the bucket policy of ${bucket.name}`,
    );
    return denied(
      state,
      label,
      `AccessDenied: statement ${statement?.sid ?? 'Deny'} denies s3:DeleteObject on ${bucket.name}. Remove the statement before deleting objects.`,
      trace,
    );
  }

  const withDeleteCount = { ...bucket, deletesLast30Days: bucket.deletesLast30Days + 1 };

  if (bucket.versioning === 'off') {
    return applied(
      replaceBucket(state, {
        ...withDeleteCount,
        objects: bucket.objects.filter((object) => object.key !== key),
      }),
      'Deleted object',
      `Permanently deleted "${key}". Versioning is off, so there is no previous version to restore.`,
    );
  }

  const marker: ObjectVersion = {
    id: createId('obj'),
    key,
    versionId: bucket.versioning === 'enabled' ? createId('v') : 'null',
    isDeleteMarker: true,
    sizeBytes: 0,
    storageClass: 'STANDARD',
    ageDays: 0,
    monthlyReads: 0,
  };

  return applied(
    replaceBucket(state, { ...withDeleteCount, objects: [...bucket.objects, marker] }),
    'Added delete marker',
    bucket.versioning === 'enabled'
      ? `Added a delete marker on "${key}": the object is hidden and previous versions are retained and still billed.`
      : `Added a delete marker on "${key}". Versioning is suspended, so the marker is the null version and older versions are retained.`,
  );
}

export interface DeleteVersionInput {
  readonly key: string;
  readonly versionId: string;
}

export function permanentlyDeleteVersion(
  state: S3State,
  bucketId: string,
  input: DeleteVersionInput,
): OperationOutcome {
  const label = 'Delete object version';
  const bucket = findBucket(state, bucketId);
  if (!bucket) return missingBucket(state, bucketId, label);

  if (bucket.versioning === 'off') {
    return rejected(
      state,
      label,
      'Versioning is off, so this bucket stores no versions to delete. Use Delete object instead.',
    );
  }

  const version = bucket.objects.find(
    (object) => object.key === input.key && object.versionId === input.versionId,
  );
  if (!version) {
    return rejected(
      state,
      label,
      `Version ${input.versionId} of "${input.key}" was not found in ${bucket.name}`,
    );
  }

  const remaining = bucket.objects.filter((object) => object.id !== version.id);
  const remainingVisible = visibleObjects({ ...bucket, objects: remaining });

  return applied(
    replaceBucket(state, { ...bucket, objects: remaining }),
    version.isDeleteMarker ? 'Removed delete marker' : 'Permanently deleted version',
    version.isDeleteMarker
      ? `Removed the delete marker: the previous version of "${input.key}" is restored as the current object.`
      : `Permanently deleted version ${input.versionId} of "${input.key}". ${remainingVisible.length > 0 ? 'The key still resolves to an older version.' : 'The key has no versions left.'}`,
  );
}

export function setVersioning(
  state: S3State,
  bucketId: string,
  next: VersioningStatus,
): OperationOutcome {
  const label = 'Set versioning';
  const bucket = findBucket(state, bucketId);
  if (!bucket) return missingBucket(state, bucketId, label);

  if (next === 'off') {
    return rejected(
      state,
      label,
      'Versioning cannot be disabled once it has been enabled. S3 can only suspend versioning, which keeps every stored version.',
    );
  }
  if (next === 'suspended') {
    if (bucket.versioning === 'off') {
      return rejected(state, label, 'Enable versioning first: S3 can only suspend versioning that was enabled at least once.');
    }
    if (bucket.mfaDelete) {
      return rejected(
        state,
        label,
        'Turn MFA delete off before suspending versioning: changing it needs the MFA token of the account root user.',
      );
    }
    return applied(
      replaceBucket(state, { ...bucket, versioning: 'suspended' }),
      'Suspended versioning',
      'Versioning is suspended: new objects are written with a null version ID, existing versions are retained, and deletes keep adding delete markers.',
    );
  }

  return applied(
    replaceBucket(state, { ...bucket, versioning: 'enabled' }),
    bucket.versioning === 'enabled' ? 'Versioning already enabled' : 'Enabled versioning',
    'Versioning is enabled: every overwrite and every delete keeps the previous version, and those versions are billed as storage.',
  );
}

export function setMfaDelete(state: S3State, bucketId: string, enabled: boolean): OperationOutcome {
  const label = enabled ? 'Enable MFA delete' : 'Disable MFA delete';
  const bucket = findBucket(state, bucketId);
  if (!bucket) return missingBucket(state, bucketId, label);

  if (enabled && bucket.versioning !== 'enabled') {
    return rejected(state, label, 'Enable versioning before turning on MFA delete: MFA delete only applies to a versioned bucket.');
  }

  return applied(
    replaceBucket(state, { ...bucket, mfaDelete: enabled }),
    label === 'Enable MFA delete' ? 'Enabled MFA delete' : 'Disabled MFA delete',
    enabled
      ? 'MFA delete is on: permanently deleting a version or suspending versioning now needs the MFA token, which protects against a compromised credential.'
      : 'MFA delete is off: any principal with delete permission can permanently delete object versions.',
  );
}

export function setDefaultEncryption(
  state: S3State,
  bucketId: string,
  mode: EncryptionMode,
): OperationOutcome {
  const label = 'Set default encryption';
  const bucket = findBucket(state, bucketId);
  if (!bucket) return missingBucket(state, bucketId, label);

  const detail =
    mode === 'none'
      ? 'Default encryption is off: objects written from now on are stored unencrypted at rest.'
      : `Default encryption is now ${mode}${mode === 'SSE-KMS' ? ' using an AWS managed key, with a KMS request per object' : ' (AES-256), the S3-managed key with no extra request cost'}.`;

  return applied(
    replaceBucket(state, { ...bucket, defaultEncryption: mode }),
    'Updated default encryption',
    detail,
  );
}

export function setBlockPublicAccess(
  state: S3State,
  bucketId: string,
  patch: Partial<BlockPublicAccess>,
): OperationOutcome {
  const label = 'Set Block Public Access';
  const bucket = findBucket(state, bucketId);
  if (!bucket) return missingBucket(state, bucketId, label);

  const next: BlockPublicAccess = { ...bucket.blockPublicAccess, ...patch };
  const changed = (Object.keys(BLOCK_PUBLIC_ACCESS_LABELS) as (keyof BlockPublicAccess)[]).filter(
    (key) => next[key] !== bucket.blockPublicAccess[key],
  );

  if (changed.length === 0) {
    return applied(state, label, 'No Block Public Access switch changed.');
  }

  const summary = changed
    .map((key) => `${BLOCK_PUBLIC_ACCESS_LABELS[key]} is now ${next[key] ? 'on' : 'off'}`)
    .join(', ');

  return applied(
    replaceBucket(state, { ...bucket, blockPublicAccess: next }),
    'Updated Block Public Access',
    `Block Public Access changed: ${summary}.`,
  );
}

export interface PolicyStatementInput {
  readonly sid: string;
  readonly effect: BucketPolicyStatement['effect'];
  readonly principal: BucketPolicyStatement['principal'];
  readonly actions: readonly BucketAction[];
  readonly resource: BucketPolicyStatement['resource'];
}

export function addPolicyStatement(
  state: S3State,
  bucketId: string,
  input: PolicyStatementInput,
): OperationOutcome {
  const label = 'Add policy statement';
  const bucket = findBucket(state, bucketId);
  if (!bucket) return missingBucket(state, bucketId, label);

  if (input.actions.length === 0) {
    return rejected(state, label, 'A statement needs at least one action');
  }

  const statement: BucketPolicyStatement = {
    id: createId('stmt'),
    sid: input.sid.trim() || `Statement${bucket.policy.length + 1}`,
    effect: input.effect,
    principal: input.principal,
    actions: input.actions,
    resource: input.resource,
  };

  const nextBucket: Bucket = { ...bucket, policy: [...bucket.policy, statement] };
  const access = evaluatePublicAccess(nextBucket);

  return applied(
    replaceBucket(state, nextBucket),
    'Added policy statement',
    access.publicRead
      ? `Added statement ${statement.sid}. The bucket is now publicly readable: any anonymous caller can run s3:GetObject.`
      : `Added statement ${statement.sid}. Anonymous callers still cannot read objects in this bucket.`,
    access.trace,
  );
}

export function removePolicyStatement(
  state: S3State,
  bucketId: string,
  statementId: string,
): OperationOutcome {
  const label = 'Delete policy statement';
  const bucket = findBucket(state, bucketId);
  if (!bucket) return missingBucket(state, bucketId, label);

  const statement = bucket.policy.find((candidate) => candidate.id === statementId);
  if (!statement) {
    return rejected(state, label, `Statement ${statementId} was not found on ${bucket.name}`);
  }

  return applied(
    replaceBucket(state, {
      ...bucket,
      policy: bucket.policy.filter((candidate) => candidate.id !== statementId),
    }),
    'Deleted policy statement',
    `Deleted statement ${statement.sid}.`,
  );
}

export type LifecycleRuleInput = Omit<LifecycleRule, 'id'>;

export function addLifecycleRule(
  state: S3State,
  bucketId: string,
  input: LifecycleRuleInput,
): OperationOutcome {
  const label = 'Add lifecycle rule';
  const bucket = findBucket(state, bucketId);
  if (!bucket) return missingBucket(state, bucketId, label);

  const rule: LifecycleRule = { id: createId('rule'), ...input };
  const issues = validateLifecycleRule(rule);
  if (issues.length > 0) {
    return rejected(state, label, issues[0].message, lifecycleValidationTrace(rule));
  }

  return applied(
    replaceBucket(state, { ...bucket, lifecycleRules: [...bucket.lifecycleRules, rule] }),
    'Added lifecycle rule',
    `Added rule ${rule.name}: objects under "${rule.prefix || '/'}" ${describeRuleActions(rule)}.`,
    lifecycleValidationTrace(rule),
  );
}

function describeRuleActions(rule: LifecycleRule): string {
  const parts: string[] = [];
  for (const transition of rule.transitions) {
    parts.push(`move to ${STORAGE_CLASSES[transition.storageClass].label} after ${transition.afterDays} days`);
  }
  if (rule.expirationDays !== null) parts.push(`expire after ${rule.expirationDays} days`);
  if (rule.noncurrentExpirationDays !== null) {
    parts.push(`expire noncurrent versions after ${rule.noncurrentExpirationDays} days`);
  }
  return parts.join(', ');
}

export function removeLifecycleRule(
  state: S3State,
  bucketId: string,
  ruleId: string,
): OperationOutcome {
  const label = 'Delete lifecycle rule';
  const bucket = findBucket(state, bucketId);
  if (!bucket) return missingBucket(state, bucketId, label);

  const rule = bucket.lifecycleRules.find((candidate) => candidate.id === ruleId);
  if (!rule) return rejected(state, label, `Lifecycle rule ${ruleId} was not found on ${bucket.name}`);

  return applied(
    replaceBucket(state, {
      ...bucket,
      lifecycleRules: bucket.lifecycleRules.filter((candidate) => candidate.id !== ruleId),
    }),
    'Deleted lifecycle rule',
    `Deleted rule ${rule.name}. Objects already transitioned stay in their storage class.`,
  );
}

export function setLifecycleRuleEnabled(
  state: S3State,
  bucketId: string,
  ruleId: string,
  enabled: boolean,
): OperationOutcome {
  const label = enabled ? 'Enable lifecycle rule' : 'Disable lifecycle rule';
  const bucket = findBucket(state, bucketId);
  if (!bucket) return missingBucket(state, bucketId, label);

  const rule = bucket.lifecycleRules.find((candidate) => candidate.id === ruleId);
  if (!rule) return rejected(state, label, `Lifecycle rule ${ruleId} was not found on ${bucket.name}`);

  return applied(
    replaceBucket(state, {
      ...bucket,
      lifecycleRules: bucket.lifecycleRules.map((candidate) =>
        candidate.id === ruleId ? { ...candidate, enabled } : candidate,
      ),
    }),
    enabled ? 'Enabled lifecycle rule' : 'Disabled lifecycle rule',
    `${rule.name} is now ${enabled ? 'enabled' : 'disabled'}.`,
  );
}
