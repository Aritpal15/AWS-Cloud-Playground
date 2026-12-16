import type { ServiceEntry } from '../types';

/**
 * AWS IAM. The simulator for this entry covers policy parsing, explicit deny,
 * boundaries, trust policies and the difference between policy types.
 */
export const iamService: ServiceEntry = {
  schemaVersion: 1,
  id: 'iam',
  name: 'AWS Identity and Access Management',
  shortName: 'IAM',
  category: 'security',
  difficulty: 'foundation',
  oneLiner: 'Decides which principal may call which API action on which resource, and why',
  whatItDoes:
    'IAM answers one question for every API request: does an applicable policy allow this principal to do this on this resource, and does any policy deny it. You create users, groups, roles, policies, permission boundaries and trust relationships. Roles issue temporary credentials through AWS Security Token Service, which is why workloads should never carry long-lived access keys.',
  whenToUse: [
    'Give a person or a workload exactly the API actions it needs and nothing more',
    'Let a Lambda function, EC2 instance or ECS task call another service through a role',
    'Grant another AWS account access to one bucket by trusting its role instead of sharing credentials',
    'Put a hard ceiling on what a team can do with a permissions boundary',
    'Prove who can do what with the policy simulator and IAM Access Analyzer',
  ],
  whenNotToUse: [
    'Do not model network reachability in IAM; a policy cannot open a route, a security group rule or a subnet',
    'Do not use an IAM user for machine-to-machine access when a role supplies rotated temporary credentials',
    'Do not treat a permissions boundary as the whole guardrail for an organization; service control policies apply at account level and cover principals that have no boundary',
  ],
  keyConcepts: [
    {
      term: 'Principal',
      definition:
        'The identity making the request: a user, a role session, an AWS service, or an anonymous caller on a public resource',
    },
    {
      term: 'Identity-based policy',
      definition:
        'A policy attached to a user, group or role that states what that identity may do',
    },
    {
      term: 'Resource-based policy',
      definition:
        'A policy attached to a resource such as a bucket or a KMS key that states which principal may do what on it',
    },
    {
      term: 'Trust policy',
      definition:
        'The resource-based policy on a role that lists which principals may assume it and under which conditions',
    },
    {
      term: 'Permissions policy',
      definition:
        'The identity-based policy that defines what a role session can do after it has been assumed',
    },
    {
      term: 'Permissions boundary',
      definition:
        'A managed policy that caps the permissions of a user or role; the effective set is its intersection with the identity policies',
    },
    {
      term: 'Explicit deny',
      definition:
        'Any applicable statement with Effect Deny, which overrides every allow in every policy type',
    },
    {
      term: 'Condition',
      definition:
        'A test such as IpAddress, Bool for MFA, or a resource tag that must hold before a statement applies',
    },
  ],
  practicalExample:
    'Create a role a function can use: aws iam create-role --role-name acp-reports-reader --assume-role-policy-document file://trust.json, where trust.json lets lambda.amazonaws.com assume it. Attach one managed policy that allows s3:GetObject on arn:aws:s3:::acp-reports/* and nothing else. Check the result with aws iam simulate-principal-policy --policy-source-arn arn:aws:iam::111122223333:role/acp-reports-reader --action-names s3:PutObject --resource-arns arn:aws:s3:::acp-reports/2026/q4.csv. The answer is implicitDeny, and the evaluation detail names the policies that were consulted.',
  relatedServices: [
    {
      id: 's3',
      why: 'A bucket policy is a resource-based policy that grants or denies access to objects independently of the caller identity policies',
    },
    {
      id: 'kms',
      why: 'Decrypting SSE-KMS objects needs kms:Decrypt in both the IAM policy and the KMS key policy',
    },
    {
      id: 'lambda',
      why: 'A function execution role supplies its credentials, so a missing action appears as an AccessDenied in the function logs',
    },
    {
      id: 'ec2',
      why: 'An instance profile attaches a role to an EC2 instance and serves short-lived credentials through the metadata service',
    },
  ],
  costDrivers: [
    'IAM itself is free: users, groups, roles, policies and policy simulation have no charge',
    'Access Analyzer findings for unused access and custom policy checks are billed per analysis beyond the free tier',
    'The resources the policy grants access to bill normally, so IAM is never the line item that drives spend',
  ],
  commonMistakes: [
    {
      mistake: 'Attaching AdministratorAccess to make an error message go away',
      consequence:
        'Every principal with that policy can delete buckets, keys and users, and the audit trail only shows that a valid credential made the call',
    },
    {
      mistake: 'Sharing long-lived access keys with a partner or a build system',
      consequence:
        'Keys cannot be narrowed to a session, are not rotated automatically, and leak through logs, laptops and CI variables; a role with a trust policy avoids all three',
    },
    {
      mistake: 'Editing a KMS key policy so that no principal can call kms:PutKeyPolicy',
      consequence:
        'The key becomes unmanageable and stays that way until an account principal restores the policy, which is why key administrators are named at creation',
    },
    {
      mistake: 'Assuming a permissions boundary grants permissions',
      consequence:
        'A boundary only removes permissions; the identity policy must still allow the action, and the effective set is the intersection of the two',
    },
  ],
  interviewQuestions: [
    {
      question:
        'A role identity policy allows s3:GetObject and the bucket policy allows the same action for the same principal. What is the result, and why?',
      answer:
        'The request is allowed. In the same account, effective permissions are the union of the identity-based policy allows and the resource-based policy allows, and an explicit deny in either one overrides the union. AWS authenticates the principal, collects the request context, then evaluates every applicable policy type before it returns a decision.',
    },
    {
      question: 'What is the difference between a role trust policy and a role permissions policy?',
      answer:
        'The trust policy is a resource-based policy on the role and answers who may assume it, for example that only lambda.amazonaws.com may call sts:AssumeRole. The permissions policy is an identity-based policy attached to the role and answers what the resulting session may do. Both are needed: a service that may assume the role still cannot act when the permissions policy does not allow the action.',
    },
    {
      question: 'How does a permissions boundary differ from a service control policy?',
      answer:
        'A boundary is a managed policy attached to one user or role and caps that identity at the intersection with its own policies. An SCP belongs to AWS Organizations and limits what any principal in a member account can do, including the account root and identities that have no boundary. Neither grants permission; both only take it away, and an explicit deny in either wins.',
    },
  ],
  docsUrl:
    'https://docs.aws.amazon.com/IAM/latest/UserGuide/reference_policies_evaluation-logic.html',
  simulatorId: 'iam',
};
