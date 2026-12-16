/**
 * Domain rules shared by `evaluate`, the operations and the workspace UI.
 *
 * Everything here is pure: no clocks, no randomness, no I/O. The public-access
 * evaluation in particular is a chain of gates, and every gate is reported as a
 * numbered trace step so a learner can see which decision made a bucket public.
 */
import type {
  Bucket,
  BucketAction,
  BucketPolicyStatement,
  ObjectVersion,
  PublicAccessEvaluation,
} from './types';
import type { TraceStep } from '@simulation/types';

/** Versions that are still stored and therefore billable (delete markers are not). */
export function billableVersions(bucket: Bucket): ObjectVersion[] {
  return bucket.objects.filter((object) => !object.isDeleteMarker);
}

/** The newest version of a key, which may itself be a delete marker. */
export function currentVersion(bucket: Bucket, key: string): ObjectVersion | undefined {
  let found: ObjectVersion | undefined;
  for (const object of bucket.objects) {
    if (object.key === key) found = object;
  }
  return found;
}

/** Objects a GET would actually return today: current version, not a delete marker. */
export function visibleObjects(bucket: Bucket): ObjectVersion[] {
  const latestByKey = new Map<string, ObjectVersion>();
  for (const object of bucket.objects) {
    latestByKey.set(object.key, object);
  }
  return [...latestByKey.values()].filter((object) => !object.isDeleteMarker);
}

/** Versions of a key that are no longer current, including delete markers. */
export function noncurrentVersions(bucket: Bucket): ObjectVersion[] {
  const latest = new Map<string, string>();
  for (const object of bucket.objects) {
    latest.set(object.key, object.id);
  }
  return bucket.objects.filter((object) => latest.get(object.key) !== object.id);
}

/** True when a statement's resource scope covers the action it names. */
function coversAction(statement: BucketPolicyStatement, action: BucketAction): boolean {
  if (!statement.actions.includes(action)) return false;
  if (action === 's3:ListBucket') {
    return statement.resource === 'bucket' || statement.resource === 'both';
  }
  return statement.resource === 'objects' || statement.resource === 'both';
}

/**
 * Does any statement explicitly deny this action to anonymous callers?
 *
 * Explicit deny wins over allow in S3, and it is also what stops a public
 * bucket policy from being public in practice.
 */
export function policyDenies(bucket: Bucket, action: BucketAction): boolean {
  return bucket.policy.some(
    (statement) =>
      statement.effect === 'Deny' &&
      statement.principal === '*' &&
      coversAction(statement, action),
  );
}

/** The first statement that denies an action, for the trace and the findings. */
export function denyingStatement(
  bucket: Bucket,
  action: BucketAction,
): BucketPolicyStatement | undefined {
  return bucket.policy.find(
    (statement) =>
      statement.effect === 'Deny' &&
      statement.principal === '*' &&
      coversAction(statement, action),
  );
}

/** Anonymous read is possible through the legacy ACL when Ignore public ACLs is off. */
function aclExposesObjects(bucket: Bucket): boolean {
  return bucket.publicAclRead && !bucket.blockPublicAccess.ignorePublicAcls;
}

/** A policy route exists only when an Allow for anonymous GetObject survives every gate. */
function policyExposesObjects(bucket: Bucket): boolean {
  if (bucket.blockPublicAccess.restrictPublicBuckets) return false;
  if (policyDenies(bucket, 's3:GetObject')) return false;
  return bucket.policy.some(
    (statement) =>
      statement.effect === 'Allow' &&
      statement.principal === '*' &&
      coversAction(statement, 's3:GetObject'),
  );
}

/** The Allow statement that makes the bucket public, if one is in force. */
function allowingStatement(bucket: Bucket): BucketPolicyStatement | undefined {
  return bucket.policy.find(
    (statement) =>
      statement.effect === 'Allow' &&
      statement.principal === '*' &&
      coversAction(statement, 's3:GetObject'),
  );
}

/**
 * Decide whether an anonymous caller can GET an object, and explain every gate.
 *
 * The gates mirror the console: the legacy ACL first, then each policy statement
 * in order, then Block Public Access. The last step is always the Block Public
 * Access gate that finally decides the outcome, so a reader can see which switch
 * is doing the work.
 */
export function evaluatePublicAccess(bucket: Bucket): PublicAccessEvaluation {
  const steps: TraceStep[] = [];
  let stepNumber = 0;
  const step = (verdict: TraceStep['verdict'], source: string, detail: string): void => {
    stepNumber += 1;
    steps.push({ step: stepNumber, verdict, source, detail });
  };

  step(
    bucket.publicAclRead ? 'allow' : 'skip',
    'Bucket ACL',
    bucket.publicAclRead
      ? 'The bucket ACL grants READ to AllUsers, the anonymous group'
      : 'The bucket ACL grants nothing to AllUsers',
  );

  if (bucket.publicAclRead) {
    step(
      bucket.blockPublicAccess.ignorePublicAcls ? 'deny' : 'skip',
      'Block Public Access',
      bucket.blockPublicAccess.ignorePublicAcls
        ? 'Ignore public ACLs is on, so S3 ignores the AllUsers grant'
        : 'Ignore public ACLs is off, so the AllUsers grant applies',
    );
  }

  for (const statement of bucket.policy) {
    const relevant = coversAction(statement, 's3:GetObject');
    if (!relevant) {
      step(
        'skip',
        'Bucket policy',
        `Statement ${statement.sid} does not apply to s3:GetObject on objects`,
      );
      continue;
    }
    if (statement.principal !== '*') {
      step(
        'skip',
        'Bucket policy',
        `Statement ${statement.sid} applies to principals inside the account only`,
      );
      continue;
    }
    step(
      statement.effect === 'Allow' ? 'allow' : 'deny',
      'Bucket policy',
      statement.effect === 'Allow'
        ? `Statement ${statement.sid} allows anonymous s3:GetObject on objects`
        : `Statement ${statement.sid} explicitly denies s3:GetObject, and an explicit deny always wins`,
    );
  }

  const denyStatement = denyingStatement(bucket, 's3:GetObject');
  const allowStatement = allowingStatement(bucket);
  const policyReachesGate = !denyStatement && Boolean(allowStatement);

  step(
    policyReachesGate && bucket.blockPublicAccess.restrictPublicBuckets ? 'deny' : 'skip',
    'Block Public Access',
    policyReachesGate && bucket.blockPublicAccess.restrictPublicBuckets
      ? 'Restrict public buckets is on, so S3 refuses anonymous and cross-account reads even with a public policy'
      : 'Restrict public buckets is off, so a public policy would be honoured',
  );

  const viaAcl = aclExposesObjects(bucket);
  const viaPolicy = policyExposesObjects(bucket);
  const publicRead = viaAcl || viaPolicy;

  let decisiveStatementId: string | null = null;
  if (denyStatement) decisiveStatementId = denyStatement.id;
  else if (viaPolicy && allowStatement) decisiveStatementId = allowStatement.id;

  const route = viaAcl && viaPolicy ? 'the bucket ACL and a public policy' : viaAcl ? 'the bucket ACL' : 'a public bucket policy';
  const summary = publicRead
    ? `Anonymous s3:GetObject is allowed through ${route}`
    : denyStatement
      ? `Anonymous s3:GetObject is denied by statement ${denyStatement.sid}`
      : bucket.blockPublicAccess.restrictPublicBuckets && allowStatement
        ? 'Anonymous s3:GetObject is denied because Restrict public buckets is on'
        : 'Anonymous s3:GetObject is denied: no statement or ACL grants it';

  return {
    publicRead,
    decisiveStatementId,
    trace: { outcome: publicRead ? 'allow' : 'deny', summary, steps },
  };
}

/** Buckets whose objects an anonymous caller can read right now. */
export function publiclyReadableBuckets(buckets: readonly Bucket[]): Bucket[] {
  return buckets.filter((bucket) => evaluatePublicAccess(bucket).publicRead);
}

/** A short, quotable description of one policy statement. */
export function describeStatement(statement: BucketPolicyStatement): string {
  const resource =
    statement.resource === 'bucket'
      ? 'the bucket'
      : statement.resource === 'objects'
        ? 'every object'
        : 'the bucket and every object';
  return `${statement.sid}: ${statement.effect} ${statement.actions.join(', ')} for ${statement.principal === '*' ? 'every principal' : 'account principals'} on ${resource}`;
}

/** The ARN a statement's resource selector stands for, shown in the policy editor. */
export function statementResourceArn(bucketName: string, resource: 'bucket' | 'objects'): string {
  return resource === 'bucket' ? `arn:aws:s3:::${bucketName}` : `arn:aws:s3:::${bucketName}/*`;
}
