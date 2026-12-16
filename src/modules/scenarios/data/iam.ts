/**
 * Three IAM scenarios: a deploy role that can do anything, a role anyone can
 * assume, and a role that exists but can do nothing.
 *
 * Which requests are allowed is the IAM simulator's decision and these checks
 * read its report for that. What a document *says*, an action list, a
 * resource ARN, a trust principal, is configuration, so those checks read the
 * authored JSON directly.
 */
import type { ScenarioDefinition } from '../engine';
import { guardrail, noFindingCheck, stateCheck } from './support/checks';
import { simulatorBaseState } from './support/base';
import {
  attachedStatements,
  findPrincipalRecord,
  policyStatements,
  type PolicyStatementView,
} from './support/policies';
import { patch, readRecords, readString, replaceList } from './support/records';

type Record_ = Record<string, unknown>;

const DEPLOY_ROLE = 'role-deploy';
const RUNTIME_ROLE = 'role-app-runtime';

function policyNamed(state: unknown, name: string): Record_ | null {
  return readRecords(state, 'policies').find((policy) => readString(policy, 'name') === name) ?? null;
}

function attachedPolicyIds(state: unknown, principalId: string): readonly string[] {
  const found = findPrincipalRecord(state, principalId);
  if (!found || !Array.isArray(found.record.attachedPolicyIds)) return [];
  return found.record.attachedPolicyIds.filter((id): id is string => typeof id === 'string');
}

function allowsAction(
  statements: readonly PolicyStatementView[],
  action: string,
  options: { readonly requireScopedResource?: boolean } = {},
): boolean {
  return statements.some((statement) => {
    if (statement.effect !== 'Allow') return false;
    if (!statement.actions.includes(action)) return false;
    if (options.requireScopedResource === true) {
      return statement.resources.some((resource) => resource !== '*');
    }
    return true;
  });
}

function trustStatements(state: unknown, roleId: string): readonly PolicyStatementView[] {
  const found = findPrincipalRecord(state, roleId);
  if (!found) return [];
  const document = readString(found.record, 'assumeRolePolicyDocument');
  return document ? policyStatements(document) : [];
}

function trustIsOpen(state: unknown, roleId: string): boolean {
  return trustStatements(state, roleId).some(
    (statement) => statement.effect === 'Allow' && statement.principals.includes('*'),
  );
}

const denyIamStillAttached = (state: unknown): boolean => {
  const denyPolicy = policyNamed(state, 'DenyIamAdministration');
  const denyId = denyPolicy ? readString(denyPolicy, 'id') : null;
  if (denyId === null) return false;
  return attachedPolicyIds(state, DEPLOY_ROLE).includes(denyId);
};

/* -------------------------------------------------------------------------- */
/* 1. The deploy role that can do everything                                  */
/* -------------------------------------------------------------------------- */

const deployWildcardScenario: ScenarioDefinition<Record_> = {
  id: 'iam-deploy-role-least-privilege',
  simulatorId: 'iam',
  title: 'The release role that can create administrators',
  area: 'permissions',
  difficulty: 'intermediate',
  estimatedMinutes: 25,
  brief:
    'The deploy role ships the storefront, and its policy grants iam:*, s3:*, ec2:* and sqs:* on every resource. Last week a pipeline script created an administrator by accident. The deny that is supposed to fence identity APIs off is attached and does stop it, but the allow beside it is wide enough to cover everything the team will ever ship. Narrow the allow to what a release actually does, and leave the guard where it is.',
  objectives: [
    'Replace the service wildcards in the deploy policy with the actions a release uses',
    'Scope every resource to the ARNs the deploy touches',
    'Leave the explicit deny attached to the role',
    'Keep the role able to write the release bucket',
  ],
  guardrails: [
    guardrail({
      id: 'deny-attached',
      label: 'The explicit deny stays attached to the deploy role',
      violated: (state) => !denyIamStillAttached(state),
      explanation:
        'The deny that blocks identity changes is the guard the accident proved is needed. Removing it to simplify the policy deletes the only control that stopped the pipeline from creating an administrator.',
    }),
    guardrail({
      id: 'no-administrator-access',
      label: 'The deploy role is not given AdministratorAccess',
      violated: (state) => {
        const admin = policyNamed(state, 'AdministratorAccess');
        const adminId = admin ? readString(admin, 'id') : null;
        return adminId !== null && attachedPolicyIds(state, DEPLOY_ROLE).includes(adminId);
      },
      explanation:
        'Attaching the managed administrator policy to the role is the opposite of the task: it grants every action on every resource and leaves the boundary of a deploy role undefined.',
    }),
    guardrail({
      id: 'role-keeps-a-policy',
      label: 'The deploy role keeps permissions',
      violated: (state) => attachedPolicyIds(state, DEPLOY_ROLE).length === 0,
      explanation:
        'A role with no policy can be assumed and then fails every call. Detaching the policy does not narrow it, it removes the release capability the team depends on.',
    }),
  ],
  createState() {
    return simulatorBaseState('iam');
  },
  checks: [
    noFindingCheck({
      id: 'no-service-wildcard',
      weight: 3,
      simulatorId: 'iam',
      selector: { idPrefix: 'iam:security:service-wildcard:DeployPowerUser' },
      label: 'The deploy policy names actions instead of whole services',
      explanation:
        'The policy still grants iam:*, s3:*, ec2:* or sqs:*, so it includes every API those services ship, including the ones that create, delete or re-permission resources.',
      affirmation:
        'The deploy policy lists the actions a release calls, so the grant cannot grow when AWS adds an API.',
    }),
    noFindingCheck({
      id: 'no-wildcard-resource',
      weight: 2,
      simulatorId: 'iam',
      selector: { idPrefix: 'iam:security:wildcard-resource:DeployPowerUser' },
      label: 'The deploy policy scopes its write actions to ARNs',
      explanation:
        'A write action in the policy is granted on Resource *, so it reaches every bucket, queue and instance in the account, including the ones created next year.',
      affirmation:
        'Every write action in the deploy policy names the resources it may touch, so a misfired call cannot reach production data.',
    }),
    stateCheck({
      id: 'release-can-publish',
      weight: 2,
      label: 'The role can still publish a release',
      explanation:
        'Nothing the deploy role is attached to allows s3:PutObject on a named resource, so the pipeline cannot upload the build it exists to ship.',
      affirmation:
        'The deploy role allows s3:PutObject on a specific bucket, so a release can still be published with least privilege.',
      evaluate: (state) =>
        allowsAction(attachedStatements(state, DEPLOY_ROLE), 's3:PutObject', {
          requireScopedResource: true,
        }),
    }),
    stateCheck({
      id: 'deny-present',
      weight: 2,
      label: 'DenyIamAdministration is attached to the deploy role',
      explanation:
        'The identity deny is no longer attached to the role, so a newly added allow would go through without anything stopping it.',
      affirmation:
        'DenyIamAdministration is still attached, so identity changes stay blocked for this role whatever else it is granted.',
      evaluate: (state) => denyIamStillAttached(state),
    }),
  ],
  hints: [
    'The deploy policy is a document, not a fixed list: replace the wildcard actions with the ones the release calls.',
    'Narrow the resource at the same time as the action. A specific action on Resource * still reaches every bucket in the account.',
    'Two policies are attached to the role. One is the allow being narrowed; the other is the deny that must survive.',
  ],
};

/* -------------------------------------------------------------------------- */
/* 2. A role anyone can assume                                               */
/* -------------------------------------------------------------------------- */

const openTrustScenario: ScenarioDefinition<Record_> = {
  id: 'iam-open-trust-policy',
  simulatorId: 'iam',
  title: 'A role any AWS account can take over',
  area: 'security',
  difficulty: 'advanced',
  estimatedMinutes: 25,
  brief:
    'A security review of the storefront role found a trust policy that names every principal. Any AWS account that learns the role ARN can call sts:AssumeRole and run code with the role\'s read access to the asset bucket. The instances in our account still have to assume it the way they do now, so the fix is to trust the service, not to remove access.',
  objectives: [
    'Replace the wildcard trust principal with the service the role runs on',
    'Keep the read policy attached so the storefront still works',
    'Keep the permissions boundary in place',
    'Do not hand the deploy role a wildcard trust instead',
  ],
  guardrails: [
    guardrail({
      id: 'role-survives',
      label: 'The storefront role still exists',
      violated: (state) => findPrincipalRecord(state, RUNTIME_ROLE) === null,
      explanation:
        'Deleting the role closes the confused-deputy path and simultaneously removes the identity the storefront uses for every AWS call. The role is the thing being fixed, not removed.',
    }),
    guardrail({
      id: 'deploy-trust-stays-scoped',
      label: 'The deploy role is not opened to every principal',
      violated: (state) => trustIsOpen(state, DEPLOY_ROLE),
      explanation:
        'The deploy role now trusts every principal. One open trust was the problem; replacing it and opening a second role trades a hole for a bigger one.',
    }),
  ],
  createState() {
    const base = simulatorBaseState('iam');
    const openTrust = JSON.stringify(
      {
        Version: '2012-10-17',
        Statement: [
          {
            Sid: 'AllowStorefrontInstances',
            Effect: 'Allow',
            Principal: { AWS: '*' },
            Action: 'sts:AssumeRole',
          },
        ],
      },
      null,
      2,
    );
    const roles = readRecords(base, 'roles').map((role) =>
      readString(role, 'id') === RUNTIME_ROLE
        ? patch(role, { assumeRolePolicyDocument: openTrust })
        : role,
    );
    return replaceList(base, 'roles', roles);
  },
  checks: [
    noFindingCheck({
      id: 'no-open-trust',
      weight: 3,
      simulatorId: 'iam',
      selector: { idPrefix: 'iam:security:open-trust-policy:', idSuffix: ':app-runtime' },
      label: 'No role in this account trusts every principal',
      explanation:
        'A role still allows Principal * to assume it, so any AWS account that knows its ARN inherits whatever it is allowed to do, the confused-deputy pattern.',
      affirmation:
        'No trust policy names every principal, so a role cannot be assumed by whoever knows its ARN.',
    }),
    stateCheck({
      id: 'trust-names-the-service',
      weight: 2,
      label: 'The storefront role trusts the EC2 service and nothing wider',
      explanation:
        'The trust policy still names a wildcard or another account-wide principal instead of the service that runs the workload, so the role is assumable by callers that should not have it.',
      affirmation:
        'Only the EC2 service may assume the storefront role, which is exactly the caller the workload uses.',
      evaluate: (state) => {
        const statements = trustStatements(state, RUNTIME_ROLE);
        if (statements.length === 0) return false;
        const wildcard = statements.some(
          (statement) => statement.effect === 'Allow' && statement.principals.includes('*'),
        );
        if (wildcard) return false;
        return statements.some(
          (statement) =>
            statement.effect === 'Allow' &&
            statement.actions.includes('sts:AssumeRole') &&
            statement.servicePrincipals.includes('ec2.amazonaws.com'),
        );
      },
    }),
    stateCheck({
      id: 'read-policy-attached',
      weight: 2,
      label: 'The storefront role still holds a read policy',
      explanation:
        'The role has no identity policy attached, so it can be assumed successfully and then fails its first call to the asset bucket.',
      affirmation:
        'The role still carries its read policy, so the workload keeps the access it had before the trust was tightened.',
      evaluate: (state) => attachedPolicyIds(state, RUNTIME_ROLE).length > 0,
    }),
    stateCheck({
      id: 'boundary-kept',
      weight: 2,
      label: 'The role keeps its permissions boundary',
      explanation:
        'The permissions boundary was removed. A boundary only limits, so deleting it removes the ceiling on what this role can ever do.',
      affirmation:
        'The permissions boundary is still attached, so the maximum permission the role can hold stays capped.',
      evaluate: (state) => {
        const found = findPrincipalRecord(state, RUNTIME_ROLE);
        return found !== null && readString(found.record, 'permissionsBoundaryPolicyId') !== null;
      },
    }),
    noFindingCheck({
      id: 'no-open-trust-anywhere',
      weight: 1,
      simulatorId: 'iam',
      selector: { idPrefix: 'iam:security:open-trust-policy:' },
      label: 'No role in the account trusts every principal',
      explanation:
        'A role somewhere in this account still allows Principal * to assume it, so the storefront role was not the only one carrying the confused-deputy pattern.',
      affirmation:
        'Every trust policy in the account names a specific principal, so no role can be taken over by whoever knows its ARN.',
    }),
  ],
  hints: [
    'A trust policy answers "who may assume this role"; the identity policy answers "what the session may do". They are two documents and two separate problems.',
    'Instances assume a role through the EC2 service principal, ec2.amazonaws.com, that is the principal to trust, not the account.',
    'A permissions boundary grants nothing. It only caps what the identity policy can allow, so removing it cannot fix a trust problem.',
  ],
};

export const IAM_SCENARIOS: readonly ScenarioDefinition<Record_>[] = [
  deployWildcardScenario,
  openTrustScenario,
];
