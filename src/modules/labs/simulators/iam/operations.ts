/**
 * IAM operations.
 *
 * Every operation is a pure reducer: state in, new state plus the audit record
 * out. Nothing here mutates, nothing throws, and a rejection returns the exact
 * state it was given so the shell's history never records a no-op.
 *
 * The rules encode what IAM actually refuses: names are unique per principal
 * type, a group with members cannot be deleted, a policy document has to parse
 * before it can be saved, and a user named in a role's trust policy cannot be
 * deleted without an explicit confirmation.
 */
import type { OperationStatus } from '@simulation/types';
import { createId } from '@lib/ids';
import { validateResourceName } from '@lib/ids';
import { parsePolicy, type PolicyParseError } from './engine';
import { findGroup, findPolicy, findRole, findUser, IAM_ACCOUNT_ID, principalArn } from './state';
import type {
  AccessTestRequest,
  ConditionEntry,
  IamGroup,
  IamRole,
  IamState,
  IamUser,
  InlinePolicy,
} from './types';

export interface OperationDraft {
  readonly label: string;
  readonly status: OperationStatus;
  readonly detail?: string;
}

export interface OperationResult {
  readonly state: IamState;
  readonly ok: boolean;
  readonly record: OperationDraft;
  readonly problems: readonly string[];
  readonly warnings: readonly string[];
  /** True when the operation is waiting on a `ConfirmAction` dialog. */
  readonly confirmRequired: boolean;
}

function applied(
  state: IamState,
  label: string,
  detail?: string,
  warnings: readonly string[] = [],
): OperationResult {
  const record: OperationDraft = detail ? { label, status: 'applied', detail } : { label, status: 'applied' };
  return { state, ok: true, record, problems: [], warnings, confirmRequired: false };
}

function rejected(
  state: IamState,
  label: string,
  problems: readonly string[],
  options: { status?: OperationStatus; confirmRequired?: boolean; detail?: string } = {},
): OperationResult {
  const status = options.status ?? 'rejected';
  const detail = options.detail ?? problems[0] ?? 'The change was rejected';
  return {
    state,
    ok: false,
    record: { label, status, detail },
    problems,
    warnings: [],
    confirmRequired: options.confirmRequired ?? false,
  };
}

/** Turn engine parse errors into the one-line problems the form shows. */
export function parseProblems(errors: readonly PolicyParseError[]): string[] {
  return errors.map((error) => `${error.path.toLowerCase()}: ${error.message}`);
}

function checkPolicyText(text: string): string[] {
  const parsed = parsePolicy(text);
  return parsed.ok ? [] : parseProblems(parsed.errors);
}

/* -------------------------------------------------------------------------- */
/* Name rules                                                                  */
/* -------------------------------------------------------------------------- */

function nameProblems(state: IamState, name: string, kind: PrincipalKindName, exceptId?: string): string[] {
  const validity = validateResourceName(name.trim());
  if (!validity.ok) return [validity.reason];
  const taken = existingNames(state, kind, exceptId);
  if (taken.has(name.trim().toLowerCase())) {
    return [`A ${kind} named ${name.trim()} already exists`];
  }
  return [];
}

type PrincipalKindName = 'user' | 'group' | 'role';

function existingNames(state: IamState, kind: PrincipalKindName, exceptId?: string): Set<string> {
  const source =
    kind === 'user' ? state.users : kind === 'group' ? state.groups : state.roles;
  return new Set(
    source.filter((entry) => entry.id !== exceptId).map((entry) => entry.name.trim().toLowerCase()),
  );
}

function policyNameProblems(state: IamState, name: string, exceptId?: string): string[] {
  const validity = validateResourceName(name.trim());
  if (!validity.ok) return [validity.reason];
  if (state.policies.some((policy) => policy.id !== exceptId && policy.name.toLowerCase() === name.trim().toLowerCase())) {
    return [`A policy named ${name.trim()} already exists`];
  }
  return [];
}

/* -------------------------------------------------------------------------- */
/* Structural helpers                                                          */
/* -------------------------------------------------------------------------- */

/** The principal fields this simulator edits in place. */
interface PrincipalUpdate {
  readonly groupIds?: readonly string[];
  readonly attachedPolicyIds?: readonly string[];
  readonly inlinePolicies?: readonly InlinePolicy[];
  readonly permissionsBoundaryPolicyId?: string | null;
}

/** Apply a patch to whichever list holds the principal. `null` if absent. */
function mapPrincipal(state: IamState, principalId: string, update: PrincipalUpdate): IamState | null {
  if (state.users.some((user) => user.id === principalId)) {
    return {
      ...state,
      users: state.users.map((user) => (user.id === principalId ? { ...user, ...update } : user)),
    };
  }
  if (state.groups.some((group) => group.id === principalId)) {
    // Groups carry no permissions boundary, so that field is never applied here.
    const { permissionsBoundaryPolicyId: _ignored, ...groupUpdate } = update;
    void _ignored;
    return {
      ...state,
      groups: state.groups.map((group) => (group.id === principalId ? { ...group, ...groupUpdate } : group)),
    };
  }
  if (state.roles.some((role) => role.id === principalId)) {
    return {
      ...state,
      roles: state.roles.map((role) => (role.id === principalId ? { ...role, ...update } : role)),
    };
  }
  return null;
}

function principalName(state: IamState, principalId: string): string | null {
  const holder = findUser(state, principalId) ?? findGroup(state, principalId) ?? findRole(state, principalId);
  return holder?.name ?? null;
}

function principalKind(state: IamState, principalId: string): PrincipalKindName | null {
  if (findUser(state, principalId)) return 'user';
  if (findGroup(state, principalId)) return 'group';
  if (findRole(state, principalId)) return 'role';
  return null;
}

/** ARNs named by a role's trust policy. Unparseable trust policies name nothing. */
export function trustedPrincipals(role: IamRole): readonly string[] {
  const parsed = parsePolicy(role.assumeRolePolicyDocument);
  if (!parsed.ok) return [];
  const principals: string[] = [];
  for (const statement of parsed.document.statements) {
    if (statement.effect !== 'Allow') continue;
    for (const entry of statement.principals) {
      for (const value of entry.values) principals.push(value);
    }
  }
  return principals;
}

export function rolesTrusting(state: IamState, arn: string): readonly IamRole[] {
  return state.roles.filter((role) => trustedPrincipals(role).includes(arn));
}

function defaultTrustDocument(service: string): string {
  return JSON.stringify(
    {
      Version: '2012-10-17',
      Statement: [
        {
          Effect: 'Allow',
          Principal: { Service: [service] },
          Action: 'sts:AssumeRole',
        },
      ],
    },
    null,
    2,
  );
}

/* -------------------------------------------------------------------------- */
/* Users                                                                       */
/* -------------------------------------------------------------------------- */

export function createUser(
  state: IamState,
  input: { readonly name: string; readonly path?: string },
): OperationResult {
  const label = `Created user ${input.name.trim()}`;
  const problems = nameProblems(state, input.name, 'user');
  if (problems.length > 0) return rejected(state, label, problems);

  const user: IamUser = {
    id: createId('user'),
    name: input.name.trim(),
    path: input.path ?? '/',
    groupIds: [],
    attachedPolicyIds: [],
    inlinePolicies: [],
    permissionsBoundaryPolicyId: null,
    tags: [],
  };
  return applied({ ...state, users: [...state.users, user] }, label);
}

export function renameUser(state: IamState, userId: string, name: string): OperationResult {
  const user = findUser(state, userId);
  if (!user) return rejected(state, 'Renamed user', ['That user no longer exists']);
  const label = `Renamed user ${user.name} to ${name.trim()}`;
  const problems = nameProblems(state, name, 'user', userId);
  if (problems.length > 0) return rejected(state, label, problems);
  return applied(
    { ...state, users: state.users.map((entry) => (entry.id === userId ? { ...entry, name: name.trim() } : entry)) },
    label,
  );
}

export function deleteUser(
  state: IamState,
  userId: string,
  options: { readonly force?: boolean } = {},
): OperationResult {
  const user = findUser(state, userId);
  if (!user) return rejected(state, 'Deleted user', ['That user no longer exists']);
  const label = `Deleted user ${user.name}`;
  const arn = principalArn('user', user.name);
  const trusting = rolesTrusting(state, arn);

  if (trusting.length > 0 && !options.force) {
    const names = trusting.map((role) => role.name).join(', ');
    return rejected(
      state,
      label,
      [
        `This user is the only principal in the trust policy of ${names}. Deleting it leaves a trust policy that names a principal which no longer exists.`,
      ],
      { status: 'denied', confirmRequired: true },
    );
  }

  const next: IamState = {
    ...state,
    users: state.users.filter((entry) => entry.id !== userId),
  };
  return applied(
    next,
    label,
    undefined,
    trusting.length > 0
      ? [`The trust policy of ${trusting.map((role) => role.name).join(', ')} still names ${arn}.`]
      : [],
  );
}

export function addUserToGroup(state: IamState, userId: string, groupId: string): OperationResult {
  const user = findUser(state, userId);
  const group = findGroup(state, groupId);
  if (!user) return rejected(state, 'Added user to group', ['That user no longer exists']);
  if (!group) return rejected(state, 'Added user to group', ['That group no longer exists']);
  const label = `Added ${user.name} to ${group.name}`;
  if (user.groupIds.includes(groupId)) {
    return rejected(state, label, [`${user.name} is already a member of ${group.name}`]);
  }
  if (user.groupIds.length >= 10) {
    return rejected(state, label, ['IAM allows a user in at most 10 groups']);
  }
  return applied(
    {
      ...state,
      users: state.users.map((entry) =>
        entry.id === userId ? { ...entry, groupIds: [...entry.groupIds, groupId] } : entry,
      ),
    },
    label,
  );
}

export function removeUserFromGroup(state: IamState, userId: string, groupId: string): OperationResult {
  const user = findUser(state, userId);
  const group = findGroup(state, groupId);
  if (!user) return rejected(state, 'Removed user from group', ['That user no longer exists']);
  if (!group) return rejected(state, 'Removed user from group', ['That group no longer exists']);
  const label = `Removed ${user.name} from ${group.name}`;
  if (!user.groupIds.includes(groupId)) {
    return rejected(state, label, [`${user.name} is not a member of ${group.name}`]);
  }
  return applied(
    {
      ...state,
      users: state.users.map((entry) =>
        entry.id === userId
          ? { ...entry, groupIds: entry.groupIds.filter((id) => id !== groupId) }
          : entry,
      ),
    },
    label,
    `${group.name}'s policies no longer apply to ${user.name}`,
  );
}

/* -------------------------------------------------------------------------- */
/* Groups                                                                      */
/* -------------------------------------------------------------------------- */

export function createGroup(state: IamState, input: { readonly name: string }): OperationResult {
  const label = `Created group ${input.name.trim()}`;
  const problems = nameProblems(state, input.name, 'group');
  if (problems.length > 0) return rejected(state, label, problems);
  const group: IamGroup = {
    id: createId('group'),
    name: input.name.trim(),
    attachedPolicyIds: [],
    inlinePolicies: [],
  };
  return applied({ ...state, groups: [...state.groups, group] }, label);
}

export function renameGroup(state: IamState, groupId: string, name: string): OperationResult {
  const group = findGroup(state, groupId);
  if (!group) return rejected(state, 'Renamed group', ['That group no longer exists']);
  const label = `Renamed group ${group.name} to ${name.trim()}`;
  const problems = nameProblems(state, name, 'group', groupId);
  if (problems.length > 0) return rejected(state, label, problems);
  return applied(
    {
      ...state,
      groups: state.groups.map((entry) =>
        entry.id === groupId ? { ...entry, name: name.trim() } : entry,
      ),
    },
    label,
  );
}

export function deleteGroup(state: IamState, groupId: string): OperationResult {
  const group = findGroup(state, groupId);
  if (!group) return rejected(state, 'Deleted group', ['That group no longer exists']);
  const label = `Deleted group ${group.name}`;
  const members = state.users.filter((user) => user.groupIds.includes(groupId));
  if (members.length > 0) {
    return rejected(
      state,
      label,
      [
        `The group still has ${members.length} user${members.length === 1 ? '' : 's'} (${members
          .map((user) => user.name)
          .join(', ')}). Remove them from the group first.`,
      ],
      { status: 'denied' },
    );
  }
  return applied({ ...state, groups: state.groups.filter((entry) => entry.id !== groupId) }, label);
}

/* -------------------------------------------------------------------------- */
/* Roles                                                                       */
/* -------------------------------------------------------------------------- */

export function createRole(
  state: IamState,
  input: { readonly name: string; readonly trustedService?: string },
): OperationResult {
  const label = `Created role ${input.name.trim()}`;
  const problems = nameProblems(state, input.name, 'role');
  if (problems.length > 0) return rejected(state, label, problems);
  const role: IamRole = {
    id: createId('role'),
    name: input.name.trim(),
    description: 'Created in the simulator',
    attachedPolicyIds: [],
    inlinePolicies: [],
    permissionsBoundaryPolicyId: null,
    assumeRolePolicyDocument: defaultTrustDocument(input.trustedService ?? 'ec2.amazonaws.com'),
    maxSessionDurationHours: 1,
  };
  return applied({ ...state, roles: [...state.roles, role] }, label);
}

export function renameRole(state: IamState, roleId: string, name: string): OperationResult {
  const role = findRole(state, roleId);
  if (!role) return rejected(state, 'Renamed role', ['That role no longer exists']);
  const label = `Renamed role ${role.name} to ${name.trim()}`;
  const problems = nameProblems(state, name, 'role', roleId);
  if (problems.length > 0) return rejected(state, label, problems);
  return applied(
    { ...state, roles: state.roles.map((entry) => (entry.id === roleId ? { ...entry, name: name.trim() } : entry)) },
    label,
  );
}

export function deleteRole(state: IamState, roleId: string): OperationResult {
  const role = findRole(state, roleId);
  if (!role) return rejected(state, 'Deleted role', ['That role no longer exists']);
  const label = `Deleted role ${role.name}`;
  return applied({ ...state, roles: state.roles.filter((entry) => entry.id !== roleId) }, label);
}

export function updateTrustPolicy(state: IamState, roleId: string, text: string): OperationResult {
  const role = findRole(state, roleId);
  if (!role) return rejected(state, 'Updated trust policy', ['That role no longer exists']);
  const label = `Updated trust policy for ${role.name}`;
  const problems = checkPolicyText(text);
  if (problems.length > 0) return rejected(state, label, problems);

  const parsed = parsePolicy(text);
  if (!parsed.ok) return rejected(state, label, parseProblems(parsed.errors));
  const hasPrincipal = parsed.document.statements.some(
    (statement) => statement.effect === 'Allow' && statement.principals.length > 0,
  );
  if (!hasPrincipal) {
    return rejected(state, label, [
      'A trust policy needs an Allow statement with a Principal. Without one nothing can assume the role.',
    ]);
  }

  return applied(
    {
      ...state,
      roles: state.roles.map((entry) =>
        entry.id === roleId ? { ...entry, assumeRolePolicyDocument: text } : entry,
      ),
    },
    label,
  );
}

/* -------------------------------------------------------------------------- */
/* Policies                                                                    */
/* -------------------------------------------------------------------------- */

export function createPolicy(
  state: IamState,
  input: { readonly name: string; readonly document: string; readonly description?: string },
): OperationResult {
  const label = `Created policy ${input.name.trim()}`;
  const problems = [...policyNameProblems(state, input.name), ...checkPolicyText(input.document)];
  if (problems.length > 0) return rejected(state, label, problems);
  return applied(
    {
      ...state,
      policies: [
        ...state.policies,
        {
          id: createId('policy'),
          name: input.name.trim(),
          description: input.description ?? 'Created in the simulator',
          origin: 'customer-managed',
          document: input.document,
        },
      ],
    },
    label,
  );
}

export function renamePolicy(state: IamState, policyId: string, name: string): OperationResult {
  const policy = findPolicy(state, policyId);
  if (!policy) return rejected(state, 'Renamed policy', ['That policy no longer exists']);
  const label = `Renamed policy ${policy.name} to ${name.trim()}`;
  const problems = policyNameProblems(state, name, policyId);
  if (problems.length > 0) return rejected(state, label, problems);
  return applied(
    {
      ...state,
      policies: state.policies.map((entry) =>
        entry.id === policyId ? { ...entry, name: name.trim() } : entry,
      ),
    },
    label,
  );
}

/** Where a policy is attached, so deleting it can explain what would break. */
export function policyAttachments(state: IamState, policyId: string): readonly string[] {
  const holders = [...state.users, ...state.groups, ...state.roles];
  const attached: string[] = [];
  for (const holder of holders) {
    const candidate = holder as unknown as {
      name: string;
      attachedPolicyIds: readonly string[];
      permissionsBoundaryPolicyId?: string | null;
    };
    if (candidate.attachedPolicyIds.includes(policyId)) attached.push(candidate.name);
    else if (candidate.permissionsBoundaryPolicyId === policyId) attached.push(`${candidate.name} (boundary)`);
  }
  return attached;
}

export function deletePolicy(state: IamState, policyId: string, options: { readonly force?: boolean } = {}): OperationResult {
  const policy = findPolicy(state, policyId);
  if (!policy) return rejected(state, 'Deleted policy', ['That policy no longer exists']);
  const label = `Deleted policy ${policy.name}`;
  const attached = policyAttachments(state, policyId);
  if (attached.length > 0 && !options.force) {
    return rejected(
      state,
      label,
      [`${policy.name} is still attached to ${attached.join(', ')}. Detach it first, or delete it with confirmation.`],
      { status: 'denied', confirmRequired: true },
    );
  }
  return applied(
    {
      ...state,
      policies: state.policies.filter((entry) => entry.id !== policyId),
      users: state.users.map((user) => ({
        ...user,
        attachedPolicyIds: user.attachedPolicyIds.filter((id) => id !== policyId),
        permissionsBoundaryPolicyId:
          user.permissionsBoundaryPolicyId === policyId ? null : user.permissionsBoundaryPolicyId,
      })),
      groups: state.groups.map((group) => ({
        ...group,
        attachedPolicyIds: group.attachedPolicyIds.filter((id) => id !== policyId),
      })),
      roles: state.roles.map((role) => ({
        ...role,
        attachedPolicyIds: role.attachedPolicyIds.filter((id) => id !== policyId),
        permissionsBoundaryPolicyId:
          role.permissionsBoundaryPolicyId === policyId ? null : role.permissionsBoundaryPolicyId,
      })),
    },
    label,
    attached.length > 0 ? `Attachments to this policy were removed with it` : undefined,
  );
}

export function updatePolicyDocument(state: IamState, policyId: string, text: string): OperationResult {
  const policy = findPolicy(state, policyId);
  if (!policy) return rejected(state, 'Updated policy', ['That policy no longer exists']);
  const label = `Updated policy ${policy.name}`;
  const problems = checkPolicyText(text);
  if (problems.length > 0) return rejected(state, label, problems);
  return applied(
    {
      ...state,
      policies: state.policies.map((entry) =>
        entry.id === policyId ? { ...entry, document: text } : entry,
      ),
    },
    label,
  );
}

export function attachPolicy(
  state: IamState,
  input: { readonly principalId: string; readonly policyId: string },
): OperationResult {
  const principal = principalName(state, input.principalId);
  const policy = findPolicy(state, input.policyId);
  if (!principal) return rejected(state, 'Attached policy', ['That principal no longer exists']);
  if (!policy) return rejected(state, 'Attached policy', ['That policy no longer exists']);
  const label = `Attached ${policy.name} to ${principal}`;

  const holder = findUser(state, input.principalId) ?? findGroup(state, input.principalId) ?? findRole(state, input.principalId);
  if (!holder) return rejected(state, label, ['That principal no longer exists']);
  if (holder.attachedPolicyIds.includes(policy.id)) {
    return rejected(state, label, [`${policy.name} is already attached to ${principal}`]);
  }
  if (holder.attachedPolicyIds.length >= 10) {
    return rejected(state, label, ['IAM allows at most 10 managed policies on one principal']);
  }

  const next = mapPrincipal(state, input.principalId, {
    attachedPolicyIds: [...holder.attachedPolicyIds, policy.id],
  });
  if (!next) return rejected(state, label, ['That principal no longer exists']);
  return applied(next, label);
}

export function detachPolicy(
  state: IamState,
  input: { readonly principalId: string; readonly policyId: string },
): OperationResult {
  const principal = principalName(state, input.principalId);
  const policy = findPolicy(state, input.policyId);
  if (!principal) return rejected(state, 'Detached policy', ['That principal no longer exists']);
  if (!policy) return rejected(state, 'Detached policy', ['That policy no longer exists']);
  const label = `Detached ${policy.name} from ${principal}`;

  const holder = findUser(state, input.principalId) ?? findGroup(state, input.principalId) ?? findRole(state, input.principalId);
  if (!holder || !holder.attachedPolicyIds.includes(policy.id)) {
    return rejected(state, label, [`${policy.name} is not attached to ${principal}`]);
  }

  const next = mapPrincipal(state, input.principalId, {
    attachedPolicyIds: holder.attachedPolicyIds.filter((id) => id !== policy.id),
  });
  if (!next) return rejected(state, label, ['That principal no longer exists']);
  return applied(next, label);
}

export function setPermissionsBoundary(
  state: IamState,
  principalId: string,
  policyId: string,
): OperationResult {
  const principal = principalName(state, principalId);
  const policy = findPolicy(state, policyId);
  if (!principal) return rejected(state, 'Set permissions boundary', ['That principal no longer exists']);
  if (!policy) return rejected(state, 'Set permissions boundary', ['That policy no longer exists']);
  const kind = principalKind(state, principalId);
  if (kind === 'group') {
    return rejected(state, 'Set permissions boundary', ['Permissions boundaries apply to users and roles, not groups']);
  }
  const label = `Set permissions boundary ${policy.name} on ${principal}`;
  const next = mapPrincipal(state, principalId, { permissionsBoundaryPolicyId: policy.id });
  if (!next) return rejected(state, label, ['That principal no longer exists']);
  return applied(next, label);
}

export function clearPermissionsBoundary(state: IamState, principalId: string): OperationResult {
  const principal = principalName(state, principalId);
  if (!principal) return rejected(state, 'Cleared permissions boundary', ['That principal no longer exists']);
  const kind = principalKind(state, principalId);
  if (kind === 'group') {
    return rejected(state, 'Cleared permissions boundary', ['Groups have no permissions boundary']);
  }
  const label = `Cleared permissions boundary on ${principal}`;
  const next = mapPrincipal(state, principalId, { permissionsBoundaryPolicyId: null });
  if (!next) return rejected(state, label, ['That principal no longer exists']);
  return applied(next, label);
}

/* -------------------------------------------------------------------------- */
/* Inline policies                                                             */
/* -------------------------------------------------------------------------- */

export function addInlinePolicy(
  state: IamState,
  input: { readonly principalId: string; readonly name: string; readonly document: string },
): OperationResult {
  const principal = principalName(state, input.principalId);
  const label = `Added inline policy ${input.name.trim() || '(unnamed)'} to ${principal ?? 'the principal'}`;
  if (!principal) return rejected(state, label, ['That principal no longer exists']);

  const validity = validateResourceName(input.name.trim());
  if (!validity.ok) return rejected(state, label, [validity.reason]);
  const problems = checkPolicyText(input.document);
  if (problems.length > 0) return rejected(state, label, problems);

  const holder = findUser(state, input.principalId) ?? findGroup(state, input.principalId) ?? findRole(state, input.principalId);
  if (!holder) return rejected(state, label, ['That principal no longer exists']);
  if (holder.inlinePolicies.some((policy) => policy.name.toLowerCase() === input.name.trim().toLowerCase())) {
    return rejected(state, label, [`An inline policy named ${input.name.trim()} already exists on ${principal}`]);
  }

  const inline: InlinePolicy = {
    id: createId('inline'),
    name: input.name.trim(),
    document: input.document,
  };
  const next = mapPrincipal(state, input.principalId, {
    inlinePolicies: [...holder.inlinePolicies, inline],
  });
  if (!next) return rejected(state, label, ['That principal no longer exists']);
  return applied(next, label);
}

export function updateInlinePolicy(
  state: IamState,
  input: { readonly principalId: string; readonly inlinePolicyId: string; readonly document: string },
): OperationResult {
  const principal = principalName(state, input.principalId);
  const label = 'Updated inline policy';
  if (!principal) return rejected(state, label, ['That principal no longer exists']);
  const problems = checkPolicyText(input.document);
  if (problems.length > 0) return rejected(state, label, problems);

  const holder = findUser(state, input.principalId) ?? findGroup(state, input.principalId) ?? findRole(state, input.principalId);
  if (!holder) return rejected(state, label, ['That principal no longer exists']);
  const inline = holder.inlinePolicies.find((policy) => policy.id === input.inlinePolicyId);
  if (!inline) return rejected(state, label, ['That inline policy no longer exists']);

  const next = mapPrincipal(state, input.principalId, {
    inlinePolicies: holder.inlinePolicies.map((policy) =>
      policy.id === input.inlinePolicyId ? { ...policy, document: input.document } : policy,
    ),
  });
  if (!next) return rejected(state, label, ['That principal no longer exists']);
  return applied(next, `Updated inline policy ${inline.name} on ${principal}`);
}

export function removeInlinePolicy(
  state: IamState,
  input: { readonly principalId: string; readonly inlinePolicyId: string },
): OperationResult {
  const principal = principalName(state, input.principalId);
  const label = 'Removed inline policy';
  if (!principal) return rejected(state, label, ['That principal no longer exists']);
  const holder = findUser(state, input.principalId) ?? findGroup(state, input.principalId) ?? findRole(state, input.principalId);
  if (!holder) return rejected(state, label, ['That principal no longer exists']);
  const inline = holder.inlinePolicies.find((policy) => policy.id === input.inlinePolicyId);
  if (!inline) return rejected(state, label, ['That inline policy no longer exists']);

  const next = mapPrincipal(state, input.principalId, {
    inlinePolicies: holder.inlinePolicies.filter((policy) => policy.id !== input.inlinePolicyId),
  });
  if (!next) return rejected(state, label, ['That principal no longer exists']);
  return applied(next, `Removed inline policy ${inline.name} from ${principal}`);
}

/* -------------------------------------------------------------------------- */
/* The access tester                                                           */
/* -------------------------------------------------------------------------- */

export function setTestRequest(
  state: IamState,
  patch: Partial<AccessTestRequest>,
): OperationResult {
  const next: AccessTestRequest = { ...state.test, ...patch };
  const label = 'Changed the access test request';

  if (patch.action !== undefined && patch.action.trim().length === 0) {
    return rejected(state, label, ['An action is required, for example s3:GetObject']);
  }
  if (patch.principalId !== undefined && patch.principalId.trim().length === 0) {
    return rejected(state, label, ['Choose a principal to test']);
  }
  if (patch.resourceArn !== undefined && patch.resourceArn.trim().length === 0) {
    return rejected(state, label, ['A resource ARN is required']);
  }
  if (patch.sourceIp !== undefined && !/^\d{1,3}(\.\d{1,3}){3}$/.test(patch.sourceIp.trim())) {
    return rejected(state, label, ['The source IP must be an IPv4 address, for example 203.0.113.24']);
  }

  return applied({ ...state, test: next }, label, `${next.action} on ${next.resourceArn}`);
}

export function setTestCondition(
  state: IamState,
  entry: ConditionEntry,
  previousKey?: string,
): OperationResult {
  const key = entry.key.trim();
  if (key.length === 0) {
    return rejected(state, 'Changed a condition key', ['A condition key is required, for example s3:prefix']);
  }
  const without = state.test.conditionKeys.filter((condition) => condition.key !== (previousKey ?? key));
  const conditionKeys = [...without, { key, value: entry.value }];
  return applied(
    { ...state, test: { ...state.test, conditionKeys } },
    `Set condition ${key}`,
    `${key} = ${entry.value}`,
  );
}

export function removeTestCondition(state: IamState, key: string): OperationResult {
  if (!state.test.conditionKeys.some((condition) => condition.key === key)) {
    return rejected(state, 'Removed a condition key', [`No condition key ${key} is set`]);
  }
  return applied(
    {
      ...state,
      test: {
        ...state.test,
        conditionKeys: state.test.conditionKeys.filter((condition) => condition.key !== key),
      },
    },
    `Removed condition ${key}`,
  );
}

/** The ARN of the fictional account, exported for the workspace's helper text. */
export const ACCOUNT_ARN_PREFIX = `arn:aws:iam::${IAM_ACCOUNT_ID}`;
