/**
 * IAM simulator state: the seeded account, principal helpers and `migrate`.
 *
 * `migrate` is the security boundary for locally persisted data: anything that
 * does not look like this simulator's state returns `null`, and the workspace
 * offers a reset rather than rendering a half-parsed account.
 */
import { z } from 'zod';
import { createId } from '@lib/ids';
import type {
  AccessTestRequest,
  ConditionEntry,
  IamGroup,
  IamPolicy,
  IamRole,
  IamState,
  IamUser,
  InlinePolicy,
  PrincipalKind,
  PrincipalRef,
  SampleRequest,
  Tag,
} from './types';

export const IAM_SCHEMA_VERSION = 1;

/** The fictional account every ARN in the simulator belongs to. */
export const IAM_ACCOUNT_ID = '123456789012';

const POLICY_DOC = (document: unknown): string => JSON.stringify(document, null, 2);

/** `arn:aws:iam::123456789012:user/readonly` — the shape `Principal` expects. */
export function principalArn(kind: PrincipalKind, name: string): string {
  const segment = kind === 'user' ? 'user' : kind === 'role' ? 'role' : 'group';
  return `arn:aws:iam::${IAM_ACCOUNT_ID}:${segment}/${name}`;
}

export function findUser(state: IamState, id: string): IamUser | null {
  return state.users.find((user) => user.id === id) ?? null;
}

export function findGroup(state: IamState, id: string): IamGroup | null {
  return state.groups.find((group) => group.id === id) ?? null;
}

export function findRole(state: IamState, id: string): IamRole | null {
  return state.roles.find((role) => role.id === id) ?? null;
}

export function findPolicy(state: IamState, id: string): IamPolicy | null {
  return state.policies.find((policy) => policy.id === id) ?? null;
}

export function findInlinePolicy(
  state: IamState,
  principalId: string,
  inlinePolicyId: string,
): InlinePolicy | null {
  const user = findUser(state, principalId);
  const group = findGroup(state, principalId);
  const role = findRole(state, principalId);
  const holder = user ?? group ?? role;
  if (!holder) return null;
  return holder.inlinePolicies.find((policy) => policy.id === inlinePolicyId) ?? null;
}

/** Every principal in the account, in rail order: users, groups, roles. */
export function listPrincipals(state: IamState): readonly PrincipalRef[] {
  const users = state.users.map<PrincipalRef>((user) => ({
    id: user.id,
    kind: 'user',
    name: user.name,
    arn: principalArn('user', user.name),
    label: `${user.name} (user)`,
  }));
  const groups = state.groups.map<PrincipalRef>((group) => ({
    id: group.id,
    kind: 'group',
    name: group.name,
    arn: principalArn('group', group.name),
    label: `${group.name} (group)`,
  }));
  const roles = state.roles.map<PrincipalRef>((role) => ({
    id: role.id,
    kind: 'role',
    name: role.name,
    arn: principalArn('role', role.name),
    label: `${role.name} (role)`,
  }));
  return [...users, ...groups, ...roles];
}

export function findPrincipal(state: IamState, id: string): PrincipalRef | null {
  return listPrincipals(state).find((principal) => principal.id === id) ?? null;
}

/** The condition keys the access tester offers. */
export const CONDITION_KEY_OPTIONS: readonly { readonly key: string; readonly label: string }[] = [
  { key: 'aws:SourceIp', label: 'Source IP (provided by the test form)' },
  { key: 'aws:RequestedRegion', label: 'Requested region (provided by the test form)' },
  { key: 's3:prefix', label: 's3:prefix' },
  { key: 'ec2:InstanceType', label: 'ec2:InstanceType' },
  { key: 'aws:PrincipalTag/team', label: 'aws:PrincipalTag/team' },
  { key: 'aws:PrincipalTag/limit', label: 'aws:PrincipalTag/limit' },
  { key: 'aws:SecureTransport', label: 'aws:SecureTransport' },
  { key: 'aws:CurrentTime', label: 'aws:CurrentTime' },
];

function defaultTestRequest(): AccessTestRequest {
  return {
    principalId: 'user-readonly',
    action: 's3:GetObject',
    resourceArn: 'arn:aws:s3:::reports/q4.csv',
    sourceIp: '203.0.113.24',
    requestedRegion: 'us-east-1',
    conditionKeys: [{ key: 's3:prefix', value: 'reports/' }],
  };
}

function defaultSampleRequests(): readonly SampleRequest[] {
  return [
    {
      id: 'sample-group-allow',
      label: 'Allowed by a group policy',
      note: 'readonly inherits ReadOnlyAccess from the viewers group.',
      request: {
        principalId: 'user-readonly',
        action: 's3:GetObject',
        resourceArn: 'arn:aws:s3:::reports/q4.csv',
        sourceIp: '203.0.113.24',
        requestedRegion: 'us-east-1',
        conditionKeys: [],
      },
    },
    {
      id: 'sample-inline-allow',
      label: 'Allowed by an inline user policy',
      note: 'The inline policy on the user grants this write, even though the group does not.',
      request: {
        principalId: 'user-readonly',
        action: 's3:PutObject',
        resourceArn: 'arn:aws:s3:::home/readonly/notes.txt',
        sourceIp: '203.0.113.24',
        requestedRegion: 'us-east-1',
        conditionKeys: [],
      },
    },
    {
      id: 'sample-explicit-deny',
      label: 'Explicit deny wins over an allow',
      note: 'DeployPowerUser allows iam:*, DenyIamAdministration denies it, and the deny wins.',
      request: {
        principalId: 'role-deploy',
        action: 'iam:CreateUser',
        resourceArn: `arn:aws:iam::${IAM_ACCOUNT_ID}:user/new-hire`,
        sourceIp: '203.0.113.24',
        requestedRegion: 'us-east-1',
        conditionKeys: [],
      },
    },
    {
      id: 'sample-implicit-deny',
      label: 'Implicit deny: nothing matched',
      note: 'No statement mentions ec2:TerminateInstances, so there is no allow to find.',
      request: {
        principalId: 'user-readonly',
        action: 'ec2:TerminateInstances',
        resourceArn: `arn:aws:ec2:us-east-1:${IAM_ACCOUNT_ID}:instance/i-0abc1234`,
        sourceIp: '203.0.113.24',
        requestedRegion: 'us-east-1',
        conditionKeys: [],
      },
    },
  ];
}

/**
 * The account the simulator opens with. It is deliberately imperfect: an
 * administrator group, a read-only user who is also trusted by a role, and a
 * deploy role whose explicit deny shadows its own allow.
 */
export function createState(): IamState {
  const policies: readonly IamPolicy[] = [
    {
      id: 'policy-administrator-access',
      name: 'AdministratorAccess',
      description: 'AWS managed: full access to every service and resource',
      origin: 'aws-managed',
      document: POLICY_DOC({
        Version: '2012-10-17',
        Statement: [{ Effect: 'Allow', Action: '*', Resource: '*' }],
      }),
    },
    {
      id: 'policy-readonly-access',
      name: 'ReadOnlyAccess',
      description: 'AWS managed: read-only access to the services this account uses',
      origin: 'aws-managed',
      document: POLICY_DOC({
        Version: '2012-10-17',
        Statement: [
          {
            Effect: 'Allow',
            Action: ['s3:Get*', 's3:List*', 'ec2:Describe*', 'iam:Get*', 'iam:List*', 'cloudwatch:Get*'],
            Resource: '*',
          },
        ],
      }),
    },
    {
      id: 'policy-deploy-poweruser',
      name: 'DeployPowerUser',
      description: 'Customer managed: what the deploy role needs to ship a release',
      origin: 'customer-managed',
      document: POLICY_DOC({
        Version: '2012-10-17',
        Statement: [
          {
            Sid: 'DeployActions',
            Effect: 'Allow',
            Action: ['iam:*', 's3:*', 'ec2:*', 'sqs:*'],
            Resource: '*',
          },
        ],
      }),
    },
    {
      id: 'policy-deny-iam-administration',
      name: 'DenyIamAdministration',
      description: 'Customer managed: guards the deploy role against editing identity itself',
      origin: 'customer-managed',
      document: POLICY_DOC({
        Version: '2012-10-17',
        Statement: [
          {
            Sid: 'DenyIamAdministration',
            Effect: 'Deny',
            Action: ['iam:*'],
            Resource: '*',
          },
        ],
      }),
    },
    {
      id: 'policy-app-s3-read',
      name: 'AppS3Read',
      description: 'Customer managed: read the application asset bucket from us-east-1 only',
      origin: 'customer-managed',
      document: POLICY_DOC({
        Version: '2012-10-17',
        Statement: [
          {
            Sid: 'ReadAppAssets',
            Effect: 'Allow',
            Action: ['s3:GetObject', 's3:ListBucket'],
            Resource: ['arn:aws:s3:::app-assets', 'arn:aws:s3:::app-assets/*'],
            Condition: { StringEquals: { 'aws:RequestedRegion': 'us-east-1' } },
          },
        ],
      }),
    },
    {
      id: 'policy-runtime-boundary',
      name: 'RuntimeBoundary',
      description: 'Customer managed: the permissions boundary for the app-runtime role',
      origin: 'customer-managed',
      document: POLICY_DOC({
        Version: '2012-10-17',
        Statement: [{ Effect: 'Allow', Action: ['s3:*'], Resource: '*' }],
      }),
    },
  ];

  const users: readonly IamUser[] = [
    {
      id: 'user-readonly',
      name: 'readonly',
      path: '/',
      groupIds: ['group-viewers'],
      attachedPolicyIds: [],
      inlinePolicies: [
        {
          id: 'inline-home-write',
          name: 'inline-home-write',
          document: POLICY_DOC({
            Version: '2012-10-17',
            Statement: [
              {
                Sid: 'WriteOwnHome',
                Effect: 'Allow',
                Action: ['s3:PutObject'],
                Resource: ['arn:aws:s3:::home/readonly/*'],
              },
            ],
          }),
        },
      ],
      permissionsBoundaryPolicyId: null,
      tags: [{ key: 'team', value: 'analytics' }],
    },
    {
      id: 'user-alice',
      name: 'alice',
      path: '/',
      groupIds: ['group-admin'],
      attachedPolicyIds: [],
      inlinePolicies: [],
      permissionsBoundaryPolicyId: null,
      tags: [{ key: 'team', value: 'platform' }],
    },
  ];

  const groups: readonly IamGroup[] = [
    { id: 'group-admin', name: 'admin', attachedPolicyIds: ['policy-administrator-access'], inlinePolicies: [] },
    { id: 'group-viewers', name: 'viewers', attachedPolicyIds: ['policy-readonly-access'], inlinePolicies: [] },
  ];

  const roles: readonly IamRole[] = [
    {
      id: 'role-app-runtime',
      name: 'app-runtime',
      description: 'Assumed by EC2 instances that serve the storefront',
      attachedPolicyIds: ['policy-app-s3-read'],
      inlinePolicies: [],
      permissionsBoundaryPolicyId: 'policy-runtime-boundary',
      assumeRolePolicyDocument: POLICY_DOC({
        Version: '2012-10-17',
        Statement: [
          {
            Effect: 'Allow',
            Principal: { Service: ['ec2.amazonaws.com'] },
            Action: 'sts:AssumeRole',
          },
        ],
      }),
      maxSessionDurationHours: 1,
    },
    {
      id: 'role-deploy',
      name: 'deploy',
      description: 'Assumed by the release engineer when a pipeline needs to run by hand',
      attachedPolicyIds: ['policy-deploy-poweruser', 'policy-deny-iam-administration'],
      inlinePolicies: [],
      permissionsBoundaryPolicyId: null,
      assumeRolePolicyDocument: POLICY_DOC({
        Version: '2012-10-17',
        Statement: [
          {
            Effect: 'Allow',
            Principal: { AWS: [`arn:aws:iam::${IAM_ACCOUNT_ID}:user/readonly`] },
            Action: 'sts:AssumeRole',
          },
        ],
      }),
      maxSessionDurationHours: 12,
    },
  ];

  return {
    users,
    groups,
    roles,
    policies,
    test: defaultTestRequest(),
    sampleRequests: defaultSampleRequests(),
  };
}

/* -------------------------------------------------------------------------- */
/* Migration                                                                   */
/* -------------------------------------------------------------------------- */

const tagSchema = z.object({ key: z.string(), value: z.string() });

const inlinePolicySchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  document: z.string(),
});

const policySchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  description: z.string().default(''),
  origin: z.enum(['aws-managed', 'customer-managed']).default('customer-managed'),
  document: z.string(),
});

const userSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  path: z.string().default('/'),
  groupIds: z.array(z.string()).default([]),
  attachedPolicyIds: z.array(z.string()).default([]),
  inlinePolicies: z.array(inlinePolicySchema).default([]),
  permissionsBoundaryPolicyId: z.string().nullable().default(null),
  tags: z.array(tagSchema).default([]),
});

const groupSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  attachedPolicyIds: z.array(z.string()).default([]),
  inlinePolicies: z.array(inlinePolicySchema).default([]),
});

const roleSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  description: z.string().default(''),
  attachedPolicyIds: z.array(z.string()).default([]),
  inlinePolicies: z.array(inlinePolicySchema).default([]),
  permissionsBoundaryPolicyId: z.string().nullable().default(null),
  assumeRolePolicyDocument: z.string(),
  maxSessionDurationHours: z.number().int().min(1).max(12).default(1),
});

const conditionEntrySchema = z.object({ key: z.string(), value: z.string() });

const requestSchema = z.object({
  principalId: z.string(),
  action: z.string(),
  resourceArn: z.string(),
  sourceIp: z.string().default('203.0.113.24'),
  requestedRegion: z.string().default('us-east-1'),
  conditionKeys: z.array(conditionEntrySchema).default([]),
});

const sampleSchema = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  note: z.string().default(''),
  request: requestSchema,
});

const stateSchema = z.object({
  users: z.array(userSchema),
  groups: z.array(groupSchema),
  roles: z.array(roleSchema),
  policies: z.array(policySchema),
  test: requestSchema.optional(),
  sampleRequests: z.array(sampleSchema).optional(),
});

/**
 * Validate untrusted persisted data. Never throws: a shape the simulator does
 * not recognise returns `null`, and the lab shell then offers a reset.
 */
export function migrate(raw: unknown, fromVersion: number): IamState | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const parsed = stateSchema.safeParse(raw);
  if (!parsed.success) return null;

  const data = parsed.data;
  const state: IamState = {
    users: data.users,
    groups: data.groups,
    roles: data.roles,
    policies: data.policies,
    test: data.test ?? defaultTestRequest(),
    sampleRequests:
      data.sampleRequests && data.sampleRequests.length > 0
        ? data.sampleRequests
        : defaultSampleRequests(),
  };

  void fromVersion;
  return state;
}

/** Ids are opaque; callers only need uniqueness inside the account. */
export function newId(prefix: string): string {
  return createId(prefix);
}

export type { Tag, ConditionEntry };
