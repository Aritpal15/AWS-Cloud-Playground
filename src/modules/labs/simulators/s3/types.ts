/**
 * Amazon S3 simulator state.
 *
 * The state is a plain JSON graph so it can be persisted, diffed in tests and
 * re-evaluated without a DOM. Ages are stored in whole days rather than as
 * timestamps: `evaluate` is pure, so nothing in this simulator reads a clock.
 */
import type { OperationStatus, TraceResult } from '@simulation/types';
import type { Tag } from '@lib/validation';

/** The seven storage classes the simulator can place an object in. */
export type StorageClassId =
  | 'STANDARD'
  | 'INTELLIGENT_TIERING'
  | 'STANDARD_IA'
  | 'ONEZONE_IA'
  | 'GLACIER_IR'
  | 'GLACIER_FLEXIBLE_RETRIEVAL'
  | 'DEEP_ARCHIVE';

/** S3 versioning is a tri-state, not a boolean: suspend never deletes versions. */
export type VersioningStatus = 'off' | 'enabled' | 'suspended';

/** The bucket-policy actions this simulator understands. */
export type BucketAction =
  | 's3:GetObject'
  | 's3:PutObject'
  | 's3:DeleteObject'
  | 's3:ListBucket';

export type PolicyEffect = 'Allow' | 'Deny';

/** `*` is anonymous/public; `account` is every principal inside the account. */
export type PolicyPrincipal = '*' | 'account';

/** Which object ARN shapes a statement covers. */
export type PolicyResource = 'bucket' | 'objects' | 'both';

export type EncryptionMode = 'none' | 'SSE-S3' | 'SSE-KMS';

/** The four Block Public Access switches, named the way the console names them. */
export interface BlockPublicAccess {
  readonly blockPublicAcls: boolean;
  readonly ignorePublicAcls: boolean;
  readonly blockPublicPolicy: boolean;
  readonly restrictPublicBuckets: boolean;
}

export interface BucketPolicyStatement {
  readonly id: string;
  readonly sid: string;
  readonly effect: PolicyEffect;
  readonly principal: PolicyPrincipal;
  readonly actions: readonly BucketAction[];
  readonly resource: PolicyResource;
}

export interface LifecycleTransition {
  readonly id: string;
  readonly afterDays: number;
  readonly storageClass: StorageClassId;
}

export interface LifecycleRule {
  readonly id: string;
  readonly name: string;
  /** Empty string means the whole bucket, the way S3 treats a missing filter. */
  readonly prefix: string;
  readonly enabled: boolean;
  readonly transitions: readonly LifecycleTransition[];
  readonly expirationDays: number | null;
  readonly noncurrentExpirationDays: number | null;
}

/**
 * One stored version. `versionId` is the literal string `'null'` for objects
 * written while versioning was off or suspended, which is what S3 reports.
 */
export interface ObjectVersion {
  readonly id: string;
  readonly key: string;
  readonly versionId: string;
  readonly isDeleteMarker: boolean;
  readonly sizeBytes: number;
  readonly storageClass: StorageClassId;
  /** Age in days; drives lifecycle timing and the minimum-duration charge. */
  readonly ageDays: number;
  /** GET requests per month against this version; drives retrieval cost. */
  readonly monthlyReads: number;
}

export interface Bucket {
  readonly id: string;
  readonly name: string;
  readonly versioning: VersioningStatus;
  readonly mfaDelete: boolean;
  readonly defaultEncryption: EncryptionMode;
  readonly blockPublicAccess: BlockPublicAccess;
  /** Legacy ACL grant that gives `AllUsers` READ; kept because it is a real hole. */
  readonly publicAclRead: boolean;
  readonly policy: readonly BucketPolicyStatement[];
  readonly lifecycleRules: readonly LifecycleRule[];
  readonly objects: readonly ObjectVersion[];
  readonly tags: readonly Tag[];
  /** Simulated workload signal: how fast this bucket grows each month. */
  readonly growthGbPerMonth: number;
  /** Simulated workload signal: deletes seen this month, for the versioning check. */
  readonly deletesLast30Days: number;
}

export interface S3State {
  readonly buckets: readonly Bucket[];
}

/** What every operation returns: a verdict, the next state and the audit label. */
export interface OperationOutcome {
  readonly status: OperationStatus;
  readonly state: S3State;
  /** Imperative, past tense, for the shell's activity log. */
  readonly label: string;
  /** One sentence explaining what happened, including the failing rule. */
  readonly detail: string;
  /** Present when a chain of gates produced the verdict. */
  readonly trace?: TraceResult;
}

export interface PublicAccessEvaluation {
  /** True only when anonymous `s3:GetObject` is genuinely possible. */
  readonly publicRead: boolean;
  /** The statement that decided the outcome, or `null` when no statement was decisive. */
  readonly decisiveStatementId: string | null;
  readonly trace: TraceResult;
}
