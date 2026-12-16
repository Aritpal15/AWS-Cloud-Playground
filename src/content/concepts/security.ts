import type { ConceptEntry } from '../types';

/** Access-control concepts, where most of the confident-but-wrong answers live. */
export const securityConcepts: readonly ConceptEntry[] = [
  {
    schemaVersion: 1,
    id: 'security-group-vs-nacl',
    term: 'Security group and network ACL',
    definition:
      'A security group is a stateful allow list attached to a network interface. A network ACL is a stateless, numbered allow-and-deny list attached to a subnet. Stateful means the return path of an allowed connection is tracked and permitted; stateless means the reply needs its own rule.',
    example:
      'sg-web allows 443 from 0.0.0.0/0 and needs no outbound rule for the reply. A subnet ACL that allows inbound 443 also needs an outbound rule for 1024-65535, because the reply leaves on an ephemeral port and the ACL keeps no state.',
    mistakeItPrevents:
      'Adding only the inbound rule to a network ACL and then debugging the application for hours, because the stateless reply is dropped on the way out.',
    relatedServiceIds: ['security-groups', 'vpc', 'ec2'],
    docsUrl: 'https://docs.aws.amazon.com/vpc/latest/userguide/vpc-network-acls.html',
    difficulty: 'foundation',
  },
  {
    schemaVersion: 1,
    id: 'security-group-referencing',
    term: 'Security group referencing',
    definition:
      'Naming another security group as the source of a rule allows traffic from the network interfaces that group is attached to, not from an address range and not from the group object itself.',
    example:
      'sg-app allows 8080 from sg-alb. Any instance carrying sg-alb reaches any instance carrying sg-app on 8080, and another host in the same subnet cannot, because it does not carry that group.',
    mistakeItPrevents:
      'Opening a port to the whole subnet range because the load balancer addresses were unknown, which lets every other host in that subnet connect too.',
    relatedServiceIds: ['security-groups', 'elb', 'ec2'],
    docsUrl: 'https://docs.aws.amazon.com/vpc/latest/userguide/security-group-rules.html',
    difficulty: 'intermediate',
  },
  {
    schemaVersion: 1,
    id: 'least-privilege',
    term: 'Least privilege',
    definition:
      'Granting the smallest set of actions, on the smallest set of resources, for the shortest time, that still lets the work happen, and removing permissions that turn out to be unused.',
    example:
      'A thumbnail function gets s3:GetObject on arn:aws:s3:::acp-uploads/* and s3:PutObject on arn:aws:s3:::acp-thumbnails/*, instead of s3:* on every resource in the account.',
    mistakeItPrevents:
      'Shipping with an administrator policy because the application was easier to debug, which turns any code flaw into full account compromise.',
    relatedServiceIds: ['iam', 's3', 'kms'],
    docsUrl: 'https://docs.aws.amazon.com/IAM/latest/UserGuide/best-practices.html',
    difficulty: 'foundation',
  },
  {
    schemaVersion: 1,
    id: 'explicit-deny',
    term: 'Explicit deny',
    definition:
      'A statement with Effect Deny that applies to a request ends the evaluation immediately: it overrides every allow in every policy type in every account involved in the request.',
    example:
      'A permissions boundary that denies iam:* blocks a user whose identity policy allows iam:CreateUser, and the evaluation detail names the deny rather than reporting a missing allow.',
    mistakeItPrevents:
      'Adding a broader allow to fix AccessDenied while a deny in a boundary or service control policy is the real cause, which never works.',
    relatedServiceIds: ['iam'],
    docsUrl:
      'https://docs.aws.amazon.com/IAM/latest/UserGuide/reference_policies_evaluation-logic_Deny.html',
    difficulty: 'intermediate',
  },
  {
    schemaVersion: 1,
    id: 'identity-vs-resource-policy',
    term: 'Identity policy and resource policy',
    definition:
      'An identity policy is attached to a user, group or role and states what that identity may do. A resource policy is attached to the resource and states which principal may act on it and how.',
    example:
      'A role policy allows s3:GetObject and the bucket policy allows the same role: in the same account the effective permission is the union of the two allows. A deny in either one wins over both.',
    mistakeItPrevents:
      'Granting a bucket policy to another account and believing that alone gives access, when a principal in that account also needs the action allowed by its own policy.',
    relatedServiceIds: ['iam', 's3', 'kms'],
    docsUrl:
      'https://docs.aws.amazon.com/IAM/latest/UserGuide/reference_policies_evaluation-logic.html',
    difficulty: 'intermediate',
  },
  {
    schemaVersion: 1,
    id: 'trust-policy-vs-permissions-policy',
    term: 'Trust policy and permissions policy',
    definition:
      'A role has two separate policies with different jobs. The trust policy is the resource-based policy that decides who may assume the role. The permissions policy is the identity-based policy that decides what the resulting session may do.',
    example:
      'The trust policy names lambda.amazonaws.com so only Lambda can assume the role, and the permissions policy allows dynamodb:PutItem on one table. A principal that can assume the role still cannot call S3 with it.',
    mistakeItPrevents:
      'Fixing a failing AssumeRole by adding service permissions, when the trust policy never allowed that principal to assume the role at all.',
    relatedServiceIds: ['iam', 'lambda', 'ec2'],
    docsUrl:
      'https://docs.aws.amazon.com/IAM/latest/UserGuide/reference_policies_elements_principal.html',
    difficulty: 'intermediate',
  },
  {
    schemaVersion: 1,
    id: 'permissions-boundary',
    term: 'Permissions boundary',
    definition:
      'A managed policy attached to a user or role that sets the maximum permissions that identity can have. The effective set is the intersection of the boundary and the identity policies, so a boundary can only remove.',
    example:
      'A build role allows iam:* in its identity policy, but its boundary allows only read actions, so the session can describe IAM resources and nothing else.',
    mistakeItPrevents:
      'Attaching a boundary and expecting the actions listed in it to be granted, when the identity policy must allow them too.',
    relatedServiceIds: ['iam'],
    docsUrl: 'https://docs.aws.amazon.com/IAM/latest/UserGuide/access_policies_boundaries.html',
    difficulty: 'advanced',
  },
  {
    schemaVersion: 1,
    id: 'instance-profile',
    term: 'Instance profile',
    definition:
      'The container that attaches one IAM role to an EC2 instance, so the AWS SDK on the instance receives temporary credentials from the instance metadata service instead of reading keys from disk.',
    example:
      'An instance launched with an instance profile for acp-web-role can call s3:PutObject with no credential file, and the credentials rotate automatically. The same role can be attached to a replacement instance tomorrow.',
    mistakeItPrevents:
      'Copying access keys into a configuration file on the instance, which is how credentials end up in AMIs, logs and backups and outlive the person who created them.',
    relatedServiceIds: ['ec2', 'iam'],
    docsUrl: 'https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/iam-roles-for-amazon-ec2.html',
    difficulty: 'intermediate',
  },
];
