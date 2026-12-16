import { describe, expect, it } from 'vitest';
import { createState, migrate } from '@modules/labs/simulators/iam/state';
import {
  addInlinePolicy,
  addUserToGroup,
  attachPolicy,
  clearPermissionsBoundary,
  createGroup,
  createPolicy,
  createUser,
  deleteGroup,
  deleteUser,
  detachPolicy,
  removeInlinePolicy,
  removeUserFromGroup,
  renameUser,
  setPermissionsBoundary,
  setTestRequest,
  updatePolicyDocument,
  updateTrustPolicy,
  updateInlinePolicy,
} from '@modules/labs/simulators/iam/operations';
import { findSampleRequest, evaluateAccess } from '@modules/labs/simulators/iam/access';

const state = createState();

function groupNameOf(userId: string): string | null {
  return state.groups.find((group) => group.id === userId)?.name ?? null;
}

describe('principals', () => {
  it('creates a user with a valid name and records the operation', () => {
    const result = createUser(state, { name: 'intern' });
    expect(result.ok).toBe(true);
    expect(result.record.status).toBe('applied');
    expect(result.record.label).toBe('Created user intern');
    expect(result.state.users.map((user) => user.name)).toContain('intern');
    expect(state.users.map((user) => user.name)).not.toContain('intern');
  });

  it('rejects an empty name', () => {
    const result = createUser(state, { name: '  ' });
    expect(result.ok).toBe(false);
    expect(result.record.status).toBe('rejected');
    expect(result.problems[0]).toMatch(/name is required/i);
    expect(result.state).toBe(state);
  });

  it('rejects a duplicate name', () => {
    const result = createUser(state, { name: 'readonly' });
    expect(result.ok).toBe(false);
    expect(result.problems[0]).toMatch(/already exists/i);
  });

  it('rejects characters IAM does not allow in names', () => {
    const result = createUser(state, { name: 'bad name!' });
    expect(result.ok).toBe(false);
    expect(result.problems[0]).toMatch(/letters, digits/i);
  });

  it('renames a user without losing its groups', () => {
    const readonly = state.users.find((user) => user.name === 'readonly');
    const result = renameUser(state, readonly?.id ?? '', 'analyst');
    expect(result.ok).toBe(true);
    const renamed = result.state.users.find((user) => user.id === readonly?.id);
    expect(renamed?.name).toBe('analyst');
    expect(renamed?.groupIds).toEqual(readonly?.groupIds);
  });

  it('refuses to rename into an existing name', () => {
    const readonly = state.users.find((user) => user.name === 'readonly');
    const result = renameUser(state, readonly?.id ?? '', 'alice');
    expect(result.ok).toBe(false);
    expect(result.problems[0]).toMatch(/already exists/i);
  });
});

describe('groups', () => {
  it('refuses to delete a group that still has members', () => {
    const viewers = state.groups.find((group) => group.name === 'viewers');
    const result = deleteGroup(state, viewers?.id ?? '');
    expect(result.ok).toBe(false);
    expect(result.record.status).toBe('denied');
    expect(result.problems[0]).toMatch(/still has 1 user/i);
  });

  it('drops the group policy from evaluation once the group is empty and deleted', () => {
    const viewers = state.groups.find((group) => group.name === 'viewers');
    const readonly = state.users.find((user) => user.name === 'readonly');
    const sample = findSampleRequest(state, 'sample-group-allow');
    if (!sample) throw new Error('missing sample');

    const removed = removeUserFromGroup(state, readonly?.id ?? '', viewers?.id ?? '');
    expect(removed.ok).toBe(true);
    const deleted = deleteGroup(removed.state, viewers?.id ?? '');
    expect(deleted.ok).toBe(true);
    expect(deleted.state.groups.some((group) => group.id === viewers?.id)).toBe(false);
    expect(evaluateAccess(deleted.state, sample.request).decision).toBe('implicitDeny');
  });

  it('creates a group and rejects a duplicate one', () => {
    const created = createGroup(state, { name: 'engineers' });
    expect(created.ok).toBe(true);
    expect(created.state.groups.map((group) => group.name)).toContain('engineers');
    expect(createGroup(created.state, { name: 'engineers' }).ok).toBe(false);
  });

  it('adds a user to a group once, and refuses a second time', () => {
    const group = state.groups.find((entry) => entry.name === 'admin');
    const alice = state.users.find((user) => user.name === 'alice');
    const first = addUserToGroup(state, alice?.id ?? '', group?.id ?? '');
    expect(first.ok).toBe(false);
    expect(first.problems[0]).toMatch(/already a member/i);

    const readers = state.groups.find((entry) => entry.name === 'viewers');
    const second = addUserToGroup(state, alice?.id ?? '', readers?.id ?? '');
    expect(second.ok).toBe(true);
    const updated = second.state.users.find((user) => user.id === alice?.id);
    expect(updated?.groupIds).toContain(readers?.id);
  });
});

describe('user deletion guard', () => {
  it('asks for confirmation when the user is named in a role trust policy', () => {
    const readonly = state.users.find((user) => user.name === 'readonly');
    const blocked = deleteUser(state, readonly?.id ?? '');
    expect(blocked.ok).toBe(false);
    expect(blocked.confirmRequired).toBe(true);
    expect(blocked.record.status).toBe('denied');
    expect(blocked.problems[0]).toMatch(/trust policy/i);

    const forced = deleteUser(state, readonly?.id ?? '', { force: true });
    expect(forced.ok).toBe(true);
    expect(forced.state.users.some((user) => user.id === readonly?.id)).toBe(false);
    expect(forced.warnings[0]).toMatch(/trust policy/i);
  });

  it('deletes an unrelated user without confirmation', () => {
    const alice = state.users.find((user) => user.name === 'alice');
    const result = deleteUser(state, alice?.id ?? '');
    expect(result.ok).toBe(true);
    expect(result.confirmRequired).toBe(false);
  });
});

describe('attachments', () => {
  it('attaches and detaches a managed policy', () => {
    const readonly = state.users.find((user) => user.name === 'readonly');
    const extra = state.policies.find((policy) => policy.name === 'AppS3Read');
    const attached = attachPolicy(state, {
      principalId: readonly?.id ?? '',
      policyId: extra?.id ?? '',
    });
    expect(attached.ok).toBe(true);
    const user = attached.state.users.find((entry) => entry.id === readonly?.id);
    expect(user?.attachedPolicyIds).toContain(extra?.id);

    const duplicate = attachPolicy(attached.state, {
      principalId: readonly?.id ?? '',
      policyId: extra?.id ?? '',
    });
    expect(duplicate.ok).toBe(false);
    expect(duplicate.problems[0]).toMatch(/already attached/i);

    const detached = detachPolicy(attached.state, {
      principalId: readonly?.id ?? '',
      policyId: extra?.id ?? '',
    });
    expect(detached.ok).toBe(true);
    const after = detached.state.users.find((entry) => entry.id === readonly?.id);
    expect(after?.attachedPolicyIds).not.toContain(extra?.id);
  });

  it('attaches a policy to a group and a role', () => {
    const group = state.groups.find((entry) => entry.name === 'viewers');
    const extra = state.policies.find((policy) => policy.name === 'AppS3Read');
    const toGroup = attachPolicy(state, { principalId: group?.id ?? '', policyId: extra?.id ?? '' });
    expect(toGroup.ok).toBe(true);
    const role = state.roles.find((entry) => entry.name === 'deploy');
    const toRole = attachPolicy(state, { principalId: role?.id ?? '', policyId: extra?.id ?? '' });
    expect(toRole.ok).toBe(true);
    expect(groupNameOf(group?.id ?? '')).toBe('viewers');
  });

  it('sets and clears a permissions boundary', () => {
    const deploy = state.roles.find((entry) => entry.name === 'deploy');
    const boundary = state.policies.find((policy) => policy.name === 'RuntimeBoundary');
    const set = setPermissionsBoundary(state, deploy?.id ?? '', boundary?.id ?? '');
    expect(set.ok).toBe(true);
    const role = set.state.roles.find((entry) => entry.id === deploy?.id);
    expect(role?.permissionsBoundaryPolicyId).toBe(boundary?.id);

    const cleared = clearPermissionsBoundary(set.state, deploy?.id ?? '');
    expect(cleared.ok).toBe(true);
    expect(cleared.state.roles.find((entry) => entry.id === deploy?.id)?.permissionsBoundaryPolicyId).toBeNull();
  });

  it('adds, edits and removes an inline policy', () => {
    const readonly = state.users.find((user) => user.name === 'readonly');
    const added = addInlinePolicy(state, {
      principalId: readonly?.id ?? '',
      name: 'inline-logs',
      document: JSON.stringify({
        Statement: [{ Effect: 'Allow', Action: 'logs:*', Resource: '*' }],
      }),
    });
    expect(added.ok).toBe(true);
    const user = added.state.users.find((entry) => entry.id === readonly?.id);
    const inline = user?.inlinePolicies.find((entry) => entry.name === 'inline-logs');
    expect(inline).toBeDefined();

    const edited = updateInlinePolicy(added.state, {
      principalId: readonly?.id ?? '',
      inlinePolicyId: inline?.id ?? '',
      document: JSON.stringify({
        Statement: [{ Effect: 'Allow', Action: 'logs:PutLogEvents', Resource: '*' }],
      }),
    });
    expect(edited.ok).toBe(true);

    const removed = removeInlinePolicy(edited.state, {
      principalId: readonly?.id ?? '',
      inlinePolicyId: inline?.id ?? '',
    });
    expect(removed.ok).toBe(true);
    expect(
      removed.state.users
        .find((entry) => entry.id === readonly?.id)
        ?.inlinePolicies.some((entry) => entry.id === inline?.id),
    ).toBe(false);
  });
});

describe('policies', () => {
  it('rejects saving a policy whose JSON does not parse, and names the statement', () => {
    const policy = state.policies.find((entry) => entry.name === 'ReadOnlyAccess');
    const result = updatePolicyDocument(
      state,
      policy?.id ?? '',
      JSON.stringify({ Statement: [{ Effect: 'Nope', Action: 's3:*', Resource: '*' }] }),
    );
    expect(result.ok).toBe(false);
    expect(result.record.status).toBe('rejected');
    expect(result.problems[0]).toMatch(/statement 1/);
    expect(result.problems[0]).toMatch(/Effect/);
    expect(result.state).toBe(state);
  });

  it('saves valid policy text', () => {
    const policy = state.policies.find((entry) => entry.name === 'AppS3Read');
    const text = JSON.stringify({
      Version: '2012-10-17',
      Statement: [{ Effect: 'Allow', Action: ['s3:ListBucket'], Resource: ['arn:aws:s3:::app-assets'] }],
    });
    const result = updatePolicyDocument(state, policy?.id ?? '', text);
    expect(result.ok).toBe(true);
    expect(result.state.policies.find((entry) => entry.id === policy?.id)?.document).toBe(text);
  });

  it('creates a customer-managed policy and rejects a bad name', () => {
    const created = createPolicy(state, {
      name: 'S3ListOnly',
      document: JSON.stringify({ Statement: [{ Effect: 'Allow', Action: 's3:ListBucket', Resource: '*' }] }),
    });
    expect(created.ok).toBe(true);
    expect(created.state.policies.map((policy) => policy.name)).toContain('S3ListOnly');
    expect(
      createPolicy(created.state, { name: 'S3ListOnly', document: '{"Statement":[]}' }).ok,
    ).toBe(false);
    expect(createPolicy(state, { name: 'bad!', document: '{"Statement":[]}' }).ok).toBe(false);
  });

  it('rejects an invalid trust policy but accepts a valid one', () => {
    const role = state.roles.find((entry) => entry.name === 'app-runtime');
    const bad = updateTrustPolicy(
      state,
      role?.id ?? '',
      '{"Statement":[{"Effect":"Allow","Action":"sts:AssumeRole","Resource":"*"}]}',
    );
    expect(bad.ok).toBe(false);
    expect(bad.problems[0]).toMatch(/Principal/);

    const good = updateTrustPolicy(
      state,
      role?.id ?? '',
      JSON.stringify({
        Version: '2012-10-17',
        Statement: [
          { Effect: 'Allow', Principal: { Service: ['lambda.amazonaws.com'] }, Action: 'sts:AssumeRole' },
        ],
      }),
    );
    expect(good.ok).toBe(true);
    expect(good.state.roles.find((entry) => entry.id === role?.id)?.assumeRolePolicyDocument).toContain(
      'lambda.amazonaws.com',
    );
  });
});

describe('test request', () => {
  it('updates the request in parts', () => {
    const updated = setTestRequest(state, { action: 's3:ListBucket', requestedRegion: 'eu-west-1' });
    expect(updated.ok).toBe(true);
    expect(updated.state.test.action).toBe('s3:ListBucket');
    expect(updated.state.test.requestedRegion).toBe('eu-west-1');
    expect(updated.state.test.resourceArn).toBe(state.test.resourceArn);
  });

  it('rejects an empty action', () => {
    const updated = setTestRequest(state, { action: '   ' });
    expect(updated.ok).toBe(false);
    expect(updated.problems[0]).toMatch(/action/i);
  });
});

describe('migrate', () => {
  it('round-trips the seeded state', () => {
    const seeded = createState();
    expect(migrate(seeded, 1)).toEqual(seeded);
  });

  it('rejects untrusted shapes instead of throwing', () => {
    expect(migrate(null, 1)).toBeNull();
    expect(migrate('state', 1)).toBeNull();
    expect(migrate([], 1)).toBeNull();
    expect(migrate({ users: 'nope' }, 1)).toBeNull();
    expect(migrate({ users: [], groups: [], roles: [], policies: [], test: 5 }, 1)).toBeNull();
  });

  it('fills the request defaults when an older save has none', () => {
    const migrated = migrate(
      { schemaVersion: 1, users: [], groups: [], roles: [], policies: [] },
      0,
    );
    expect(migrated).not.toBeNull();
    expect(migrated?.sampleRequests.length).toBe(4);
    expect(migrated?.test.action).toBeTruthy();
  });
});
