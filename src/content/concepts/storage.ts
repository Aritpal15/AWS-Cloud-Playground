import type { ConceptEntry } from '../types';

/** Object-storage concepts: classes, retention and the cost of keeping everything. */
export const storageConcepts: readonly ConceptEntry[] = [
  {
    schemaVersion: 1,
    id: 'storage-class',
    term: 'Storage class',
    definition:
      'A per-object or per-lifecycle choice of durability, availability, retrieval time and price, from S3 Standard through the Infrequent Access and Glacier families. The class decides what a byte costs to keep and what it costs to get back.',
    example:
      'Screenshots are written to S3 Standard, transitioned to Standard-IA at 30 days and to Glacier Deep Archive at 365 days, so the access pattern drives the bill instead of one class for everything.',
    mistakeItPrevents:
      'Keeping years of audit logs in S3 Standard, which costs several times the archive rate for data that nobody reads more than once a quarter.',
    relatedServiceIds: ['s3'],
    docsUrl: 'https://docs.aws.amazon.com/AmazonS3/latest/userguide/storage-class-intro.html',
    difficulty: 'foundation',
  },
  {
    schemaVersion: 1,
    id: 'lifecycle-rule',
    term: 'Lifecycle rule',
    definition:
      'A rule that acts on matching objects once they reach a stated age or state: transitioning them to another storage class, expiring them, or expiring the noncurrent versions that versioning kept.',
    example:
      'One rule transitions objects under logs/ to Glacier Flexible Retrieval after 30 days, expires them after 365 days, and expires noncurrent versions 90 days after they stop being current.',
    mistakeItPrevents:
      'Enabling versioning with no rule for noncurrent versions, so every overwrite adds a full copy that is billed forever under the belief that versioning only keeps a backup.',
    relatedServiceIds: ['s3'],
    docsUrl:
      'https://docs.aws.amazon.com/AmazonS3/latest/userguide/object-lifecycle-mgmt.html',
    difficulty: 'intermediate',
  },
  {
    schemaVersion: 1,
    id: 'versioning',
    term: 'Versioning',
    definition:
      'A bucket state that keeps every write as a numbered version instead of replacing the previous object, so an overwrite adds data and a delete becomes a delete marker rather than a removal.',
    example:
      'After enabling versioning, deleting report.csv adds a delete marker and keeps the data. Remove the marker and the previous version becomes current again, and every version is billed as a full object.',
    mistakeItPrevents:
      'Believing a delete is permanent and cleaning up a bucket, when the data is still stored and every version keeps accruing storage cost.',
    relatedServiceIds: ['s3'],
    docsUrl: 'https://docs.aws.amazon.com/AmazonS3/latest/userguide/Versioning.html',
    difficulty: 'foundation',
  },
  {
    schemaVersion: 1,
    id: 'object-lock',
    term: 'Object Lock',
    definition:
      'A write-once-read-many setting that prevents object versions from being overwritten or deleted until a retention date passes, or until a legal hold is lifted, even for the bucket owner.',
    example:
      'A compliance bucket is created with Object Lock in governance mode and a seven-year retention, so an audit file cannot be deleted before the date unless a principal with the bypass permission removes the lock.',
    mistakeItPrevents:
      'Trying to enable Object Lock on a bucket that already holds data, when AWS only allows it at bucket creation with versioning enabled.',
    relatedServiceIds: ['s3', 'kms'],
    docsUrl: 'https://docs.aws.amazon.com/AmazonS3/latest/userguide/object-lock.html',
    difficulty: 'intermediate',
  },
];
