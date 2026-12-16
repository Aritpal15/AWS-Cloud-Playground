import type { ServiceEntry } from '../types';

/**
 * Amazon S3. The simulator for this entry covers bucket naming, versioning,
 * lifecycle rules, storage classes and policy evaluation.
 */
export const s3Service: ServiceEntry = {
  schemaVersion: 1,
  id: 's3',
  name: 'Amazon Simple Storage Service',
  shortName: 'S3',
  category: 'storage',
  difficulty: 'foundation',
  oneLiner: 'Object storage for any size of file: buckets, keys, versions and storage classes',
  whatItDoes:
    'You store objects, each up to 5 TB, in a bucket that keeps a flat set of keys rather than a directory tree. Every object is addressed by bucket name plus key, and AWS stores it across multiple Availability Zones inside the bucket Region by default. Access is decided by identity policies, the bucket policy, access point policies and S3 Block Public Access.',
  whenToUse: [
    'Store static site assets, build artefacts and downloads that clients fetch directly',
    'Keep logs, images and exports that must survive the loss of a whole Availability Zone',
    'Hold data for Athena, EMR or Redshift Spectrum without copying it into a warehouse',
    'Serve private files through CloudFront with an origin access control',
    'Archive records for years at the storage class with the retrieval time you can accept',
  ],
  whenNotToUse: [
    'Do not use it as the disk for a running database; a database needs an EBS volume with block semantics and predictable latency',
    'Do not use it as a shared read-write filesystem for applications that need POSIX rename and locking; use Amazon EFS or FSx',
    'Do not use it as a work queue; SQS gives you visibility timeouts and competing consumers, S3 does not',
  ],
  keyConcepts: [
    {
      term: 'Bucket',
      definition:
        'A container for objects whose name is unique across all AWS accounts in a partition and whose Region cannot be changed after creation',
    },
    {
      term: 'Object key',
      definition:
        'The full name of an object inside a bucket; forward slashes only look like folders because the namespace is flat',
    },
    {
      term: 'Storage class',
      definition:
        'The durability, availability and retrieval-cost profile chosen per object or per lifecycle rule',
    },
    {
      term: 'Versioning',
      definition:
        'A bucket setting that keeps every overwritten or deleted object as a numbered version instead of replacing it',
    },
    {
      term: 'Lifecycle rule',
      definition:
        'A rule that transitions or expires objects automatically once they reach a stated age, class or version state',
    },
    {
      term: 'Object Lock',
      definition:
        'A write-once-read-many setting that prevents deletion of object versions during a retention period or while a legal hold is in place',
    },
    {
      term: 'Block Public Access',
      definition:
        'An account-level and bucket-level set of switches that overrides policies and ACLs that would make objects public',
    },
    {
      term: 'Presigned URL',
      definition:
        'A time-limited URL signed with the permissions of the caller, so a client without credentials can use one object',
    },
  ],
  practicalExample:
    'Create a bucket in eu-west-2 with aws s3api create-bucket --bucket acp-labs-site-1f4c9d --region eu-west-2 --create-bucket-configuration LocationConstraint=eu-west-2. Enable versioning with aws s3api put-bucket-versioning --bucket acp-labs-site-1f4c9d --versioning-configuration Status=Enabled, then upload with aws s3 cp ./dist s3://acp-labs-site-1f4c9d/ --recursive. Add a lifecycle rule that moves noncurrent versions to Glacier Flexible Retrieval after 30 days and expires them after 365 days, so the bucket does not grow without a retention decision.',
  relatedServices: [
    {
      id: 'cloudfront',
      why: 'CloudFront with an origin access control serves bucket objects without making the bucket public',
    },
    {
      id: 'iam',
      why: 'Identity policies and the bucket policy together decide which principal can read or write each key',
    },
    {
      id: 'kms',
      why: 'S3 encrypts objects with SSE-S3 or SSE-KMS, and SSE-KMS ties decryption to a key policy you control',
    },
    {
      id: 'lambda',
      why: 'S3 event notifications invoke a function when an object is created or removed, which drives most ingest pipelines',
    },
  ],
  costDrivers: [
    'Storage per GB-month, which differs by storage class',
    'Requests by type: PUT and GET cost more than LIST, and Glacier restore costs more still',
    'Data transfer out to the internet and to other Regions',
    'Retrieval fees and early-deletion charges on Infrequent Access and Glacier classes',
    'Replication of objects into another bucket or Region',
  ],
  commonMistakes: [
    {
      mistake: 'Turning off Block Public Access to make a static site work',
      consequence:
        'The bucket and every object in it become readable by anyone with the URL, and automated scanners find them within hours',
    },
    {
      mistake: 'Assuming a delete is permanent on a versioned bucket',
      consequence:
        'The delete writes a delete marker instead, so storage keeps being billed and the data is still recoverable',
    },
    {
      mistake: 'Treating keys as folders when you rename a prefix',
      consequence:
        'S3 has to copy and delete every object, so renaming a 200 GB prefix is a 200 GB read plus write and is not atomic',
    },
    {
      mistake: 'Leaving lifecycle rules off a log bucket',
      consequence:
        'Every version of every log line is billed indefinitely and the bucket grows without a retention decision',
    },
  ],
  interviewQuestions: [
    {
      question:
        'A bucket must stay private but still serve a static site through CloudFront. How do you arrange that?',
      answer:
        'Keep Block Public Access on, create an origin access control on the distribution, and add a bucket policy that allows s3:GetObject to the CloudFront service principal with a Condition on aws:SourceArn matching the distribution ARN. CloudFront then signs requests with SigV4 against the bucket, so no public access is needed. Origin access identity is the older mechanism; new distributions should use origin access control.',
    },
    {
      question: 'How do you choose between S3 Standard-IA and Glacier Flexible Retrieval?',
      answer:
        'By retrieval pattern and by how much retrieval cost and delay you can tolerate. Standard-IA keeps millisecond access and bills a per-GB retrieval fee plus a 30-day minimum storage duration. Glacier Flexible Retrieval needs a restore job that takes minutes to hours and has a 90-day minimum. AWS rule of thumb: IA pays off when an object is read less than once a month, and Standard stays cheaper for anything read more often.',
    },
    {
      question: 'What happens to an object when you overwrite its key in a versioned bucket?',
      answer:
        'S3 writes a new version and makes it the current one. The older version stays retrievable by version ID and both are billed in full, because each version is a complete object and not a diff. If you suspend versioning instead, new writes carry the version ID null and overwrite any existing null version, while the numbered versions already stored remain.',
    },
  ],
  docsUrl: 'https://docs.aws.amazon.com/AmazonS3/latest/userguide/Welcome.html',
  simulatorId: 's3',
};
