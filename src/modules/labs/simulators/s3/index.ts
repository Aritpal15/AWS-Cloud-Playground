/**
 * Amazon S3 simulator — the public surface.
 *
 * Everything a scenario, the registry or a test needs is re-exported here so no
 * consumer reaches into the folder's internals.
 */
import { lazy } from 'react';
import type { SimulatorDefinition } from '@simulation/types';
import type { S3State } from './types';
import { createState, migrate, S3_SCHEMA_VERSION } from './state';
import { evaluate } from './evaluate';

export type {
  BlockPublicAccess,
  Bucket,
  BucketAction,
  BucketPolicyStatement,
  EncryptionMode,
  LifecycleRule,
  LifecycleTransition,
  ObjectVersion,
  OperationOutcome,
  PolicyEffect,
  PolicyPrincipal,
  PolicyResource,
  PublicAccessEvaluation,
  S3State,
  StorageClassId,
  VersioningStatus,
} from './types';

export { createState, migrate, S3_SCHEMA_VERSION, s3StateSchema, S3_SEED_BUCKET_IDS } from './state';
export { evaluate } from './evaluate';
export {
  billableVersions,
  currentVersion,
  denyingStatement,
  describeStatement,
  evaluatePublicAccess,
  noncurrentVersions,
  policyDenies,
  publiclyReadableBuckets,
  statementResourceArn,
  visibleObjects,
} from './domain';
export {
  computeAccountCost,
  computeCost,
  REQUEST_ASSUMPTIONS,
  STORAGE_CLASSES,
  STORAGE_CLASS_ORDER,
} from './cost';
export type { S3CostBreakdown, StorageClassCost, StorageClassSpec } from './cost';
export {
  isLifecycleRuleValid,
  lastTransitionDay,
  lifecycleValidationTrace,
  validateLifecycleRule,
} from './lifecycle';
export type { LifecycleIssue, LifecycleIssueField } from './lifecycle';
export {
  addLifecycleRule,
  addPolicyStatement,
  createBucket,
  deleteBucket,
  deleteObject,
  permanentlyDeleteVersion,
  removeLifecycleRule,
  removePolicyStatement,
  setBlockPublicAccess,
  setDefaultEncryption,
  setLifecycleRuleEnabled,
  setMfaDelete,
  setVersioning,
  uploadObject,
} from './operations';
export type {
  CreateBucketInput,
  DeleteVersionInput,
  LifecycleRuleInput,
  PolicyStatementInput,
  UploadObjectInput,
} from './operations';

export const s3Simulator: SimulatorDefinition<S3State> = {
  id: 's3',
  serviceId: 's3',
  schemaVersion: S3_SCHEMA_VERSION,
  title: 'Amazon Simple Storage Service',
  shortTitle: 'S3',
  tagline: 'Durability, storage classes, versioning and public access',
  description:
    'Create buckets and objects, choose the storage class that actually fits how often you read the data, and see how versioning, lifecycle rules and Block Public Access change both the risk and the monthly bill. The simulator models storage classes, versioning, bucket policies and lifecycle rules; it does not transfer real files, and its bill is an approximation from published us-east-1 list prices.',
  difficulty: 'foundation',
  estimatedMinutes: 20,
  capabilities: [
    'Buckets',
    'Objects',
    'Storage classes',
    'Versioning',
    'Bucket policy',
    'Block Public Access',
    'Lifecycle rules',
  ],
  libraryServiceId: 's3',
  createState,
  migrate,
  evaluate,
  Workspace: lazy(() => import('./S3Workspace')),
};

export default s3Simulator;
