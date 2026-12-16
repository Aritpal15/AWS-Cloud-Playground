import type { ServiceEntry } from '../types';

/** AWS KMS: key management, envelope encryption and key policies. */
export const kmsService: ServiceEntry = {
  schemaVersion: 1,
  id: 'kms',
  name: 'AWS Key Management Service',
  shortName: 'KMS',
  category: 'security',
  difficulty: 'intermediate',
  oneLiner: 'Managed keys and an audited API for encrypting data across AWS services',
  whatItDoes:
    'KMS holds encryption keys whose material never leaves the service unencrypted, and every cryptographic use is an API call that CloudTrail records. Services such as S3, EBS, RDS and Secrets Manager ask KMS for a data key and then encrypt the payload locally with it, which is envelope encryption. Rotating a key replaces the backing material without changing the key ID or any stored ciphertext.',
  whenToUse: [
    'Encrypt S3 objects, EBS volumes, RDS storage or DynamoDB tables with a key you control',
    'Separate tenants, environments or data classifications with a different key and key policy each',
    'Satisfy an audit requirement that names who decrypted what, and when',
    'Sign or verify data with an asymmetric key without handling private key material',
    'Keep secrets encrypted at rest through Secrets Manager or Parameter Store',
  ],
  whenNotToUse: [
    'Do not encrypt bulk data by calling KMS directly; it accepts small payloads only, so use a data key',
    'Do not use KMS when regulation requires you to hold key material yourself outside AWS; CloudHSM is the option there',
    'Do not create one key per object; keys cost money per month and count against quotas, so use one key per data classification',
  ],
  keyConcepts: [
    {
      term: 'KMS key',
      definition:
        'The resource that holds key material, a key policy and metadata, and whose key ID stays the same when the material rotates',
    },
    {
      term: 'AWS managed key',
      definition:
        'A key AWS creates and manages for a service, such as aws/s3, whose key policy you cannot fully edit',
    },
    {
      term: 'Customer managed key',
      definition:
        'A key you create, whose policy, rotation and deletion schedule you control, billed monthly',
    },
    {
      term: 'Key policy',
      definition:
        'The resource-based policy every KMS key requires, which decides who may use the key and who may administer it',
    },
    {
      term: 'Envelope encryption',
      definition:
        'Requesting a data key from KMS, encrypting the payload with it, and storing the wrapped data key beside the ciphertext',
    },
    {
      term: 'Grant',
      definition:
        'A temporary, scoped permission to use a key, used when the key policy cannot name the principal directly',
    },
    {
      term: 'Key rotation',
      definition:
        'Replacing the backing key material on a schedule while the key ID and existing ciphertexts remain valid',
    },
    {
      term: 'Waiting period',
      definition:
        'The 7 to 30 day delay before a scheduled key deletion happens, which is the last chance to cancel it',
    },
  ],
  practicalExample:
    'Create a key for one data classification with aws kms create-key --description acp-reports-prod --policy file://key-policy.json, then give it a stable name with aws kms create-alias --alias-name alias/acp-reports-prod --target-key-id <key-id>. Set the bucket default encryption to SSE-KMS with that alias. A reader now needs s3:GetObject on the bucket and kms:Decrypt on the key, and every decrypt is visible in CloudTrail, so a later bucket policy mistake does not by itself expose the objects.',
  relatedServices: [
    {
      id: 's3',
      why: 'SSE-KMS ties reading an object to kms:Decrypt, so the key policy becomes part of the access decision',
    },
    {
      id: 'rds',
      why: 'Encrypted storage and snapshots use a KMS key, and losing that key makes the backups unreadable',
    },
    {
      id: 'iam',
      why: 'IAM policies grant kms actions, but the key policy must also allow the account to delegate through IAM',
    },
  ],
  costDrivers: [
    'Customer managed keys, billed per key per month, with asymmetric keys costing more than symmetric ones',
    'Cryptographic requests, billed per 10,000 operations',
    'Multi-Region key replicas, billed at a premium per replica',
    'CloudHSM hours when you need a dedicated hardware module instead of KMS',
  ],
  commonMistakes: [
    {
      mistake: 'Scheduling deletion of a key that encrypts live data',
      consequence:
        'After the waiting period the key material is destroyed and every object encrypted with it stays unreadable permanently',
    },
    {
      mistake: 'Editing a key policy until nobody can call kms:PutKeyPolicy',
      consequence:
        'The key becomes unmanageable until an account principal restores the policy, which is why key administrators are named at creation',
    },
    {
      mistake: 'Relying on the AWS managed aws/s3 key for cross-account access',
      consequence:
        'You cannot edit that key policy to trust another account, so the second account cannot decrypt; a customer managed key is required',
    },
    {
      mistake: 'Encrypting the payload by calling KMS Encrypt directly',
      consequence:
        'KMS accepts only a small payload per call, so anything larger fails; use GenerateDataKey and envelope encryption instead',
    },
  ],
  interviewQuestions: [
    {
      question: 'How does SSE-KMS encryption of an S3 object actually work?',
      answer:
        'S3 calls kms:GenerateDataKey, receives a plaintext data key plus the same key wrapped by the KMS key, encrypts the object with the plaintext key, discards it, and stores the wrapped key with the object. On read, S3 calls kms:Decrypt to unwrap the data key and decrypts the object. The caller therefore needs both s3:GetObject and kms:Decrypt, and both appear in CloudTrail.',
    },
    {
      question: 'What is the relationship between a key policy and an IAM policy?',
      answer:
        'Every KMS key needs a key policy, and it is the resource-based policy that decides who may use or administer the key. IAM policies can allow kms actions as well, but both are evaluated. The default key policy allows the account to delegate to IAM; if the key policy grants the account nothing, an IAM allow cannot by itself grant access.',
    },
    {
      question: 'What happens after you schedule a key for deletion?',
      answer:
        'The key enters a pending deletion state for 7 to 30 days, during which it cannot encrypt or decrypt and the deletion can still be cancelled. After that the material is destroyed and cannot be restored, so any ciphertext encrypted under the key is unrecoverable, including from backups that contain the ciphertext.',
    },
  ],
  docsUrl: 'https://docs.aws.amazon.com/kms/latest/developerguide/overview.html',
};
