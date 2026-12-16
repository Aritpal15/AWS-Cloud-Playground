import { describe, expect, it } from 'vitest';
import {
  createState,
  principalArn,
  findPrincipal,
  listPrincipals,
} from '@modules/labs/simulators/iam/state';
import { evaluateAccess, findSampleRequest } from '@modules/labs/simulators/iam/access';
import { evaluate } from '@modules/labs/simulators/iam/evaluate';

describe('seed state', () => {
  const state = createState();

  it('contains an admin group holding AdministratorAccess', () => {
    const admin = state.groups.find((group) => group.name === 'admin');
    expect(admin).toBeDefined();
    const policy = state.policies.find((entry) => entry.id === admin?.attachedPolicyIds[0]);
    expect(policy?.name).toBe('AdministratorAccess');
  });

  it('contains a readonly user in the viewers group with ReadOnlyAccess', () => {
    const user = state.users.find((entry) => entry.name === 'readonly');
    const group = state.groups.find((entry) => entry.id === user?.groupIds[0]);
    expect(group?.name).toBe('viewers');
    const policy = state.policies.find((entry) => entry.id === group?.attachedPolicyIds[0]);
    expect(policy?.name).toBe('ReadOnlyAccess');
  });

  it('contains an app-runtime role trusted by EC2', () => {
    const role = state.roles.find((entry) => entry.name === 'app-runtime');
    expect(role?.assumeRolePolicyDocument).toContain('ec2.amazonaws.com');
  });

  it('contains a deploy role whose explicit deny shadows its allow', () => {
    const role = state.roles.find((entry) => entry.name === 'deploy');
    const attached = role?.attachedPolicyIds ?? [];
    const documents = state.policies
      .filter((policy) => attached.includes(policy.id))
      .map((policy) => policy.document)
      .join('\n');
    expect(documents).toContain('"Deny"');
    expect(documents).toContain('iam:*');
  });

  it('ships the four teaching requests', () => {
    const labels = state.sampleRequests.map((sample) => sample.label).join(' | ');
    expect(state.sampleRequests).toHaveLength(4);
    expect(labels).toMatch(/group/i);
    expect(labels).toMatch(/inline/i);
    expect(labels).toMatch(/deny/i);
    expect(labels).toMatch(/implicit/i);
  });
});

describe('principal helpers', () => {
  it('builds ARNs the way IAM does', () => {
    expect(principalArn('user', 'readonly')).toBe('arn:aws:iam::123456789012:user/readonly');
    expect(principalArn('role', 'deploy')).toBe('arn:aws:iam::123456789012:role/deploy');
    expect(principalArn('group', 'viewers')).toBe('arn:aws:iam::123456789012:group/viewers');
  });

  it('lists every principal with a display label', () => {
    const state = createState();
    const principals = listPrincipals(state);
    expect(principals.map((entry) => entry.label)).toContain('readonly (user)');
    expect(principals.map((entry) => entry.label)).toContain('deploy (role)');
    expect(findPrincipal(state, principals[0]?.id ?? '')).not.toBeNull();
  });
});

describe('access evaluation', () => {
  it('allows an S3 read through the viewers group policy', () => {
    const state = createState();
    const sample = findSampleRequest(state, 'sample-group-allow');
    expect(sample).not.toBeNull();
    if (!sample) return;

    const result = evaluateAccess(state, sample.request);
    expect(result.decision).toBe('allowed');
    expect(result.decisiveStatement?.policyName).toBe('ReadOnlyAccess');
    expect(result.decisiveStatement?.layer).toBe('identity');
    expect(result.trace.outcome).toBe('allow');
    expect(result.trace.steps.some((step) => step.detail.includes('viewers'))).toBe(true);
    expect(result.trace.steps[0]?.source).toBe('Principal');
  });

  it('allows an S3 write through the inline user policy', () => {
    const state = createState();
    const sample = findSampleRequest(state, 'sample-inline-allow');
    if (!sample) throw new Error('missing sample');
    const result = evaluateAccess(state, sample.request);
    expect(result.decision).toBe('allowed');
    expect(result.decisiveStatement?.attachment).toBe('inline');
    expect(result.decisiveStatement?.policyName).toBe('inline-home-write');
  });

  it('lets the deploy role explicit deny beat its own allow', () => {
    const state = createState();
    const sample = findSampleRequest(state, 'sample-explicit-deny');
    if (!sample) throw new Error('missing sample');
    const result = evaluateAccess(state, sample.request);
    expect(result.decision).toBe('explicitDeny');
    expect(result.decisiveStatement?.policyName).toBe('DenyIamAdministration');
    expect(result.trace.outcome).toBe('deny');
    const verdicts = result.trace.steps.map((step) => step.verdict);
    expect(verdicts).toContain('allow');
    expect(verdicts).toContain('deny');
    expect(result.trace.summary).toMatch(/explicit deny/i);
    expect(result.denyingStatements).toBeGreaterThan(0);
  });

  it('denies implicitly when no statement matches', () => {
    const state = createState();
    const sample = findSampleRequest(state, 'sample-implicit-deny');
    if (!sample) throw new Error('missing sample');
    const result = evaluateAccess(state, sample.request);
    expect(result.decision).toBe('implicitDeny');
    expect(result.decisiveStatement).toBeNull();
    expect(result.trace.outcome).toBe('deny');
    expect(result.trace.summary).toMatch(/implicit deny/i);
    expect(result.trace.steps.every((step) => step.verdict !== 'allow')).toBe(true);
  });

  it('removes a group policy from evaluation when the group is deleted', () => {
    const state = createState();
    const sample = findSampleRequest(state, 'sample-group-allow');
    if (!sample) throw new Error('missing sample');
    const withoutViewers = {
      ...state,
      groups: state.groups.filter((group) => group.name !== 'viewers'),
      users: state.users.map((user) =>
        user.name === 'readonly' ? { ...user, groupIds: [] } : user,
      ),
    };
    expect(evaluateAccess(withoutViewers, sample.request).decision).toBe('implicitDeny');
    expect(evaluateAccess(state, sample.request).decision).toBe('allowed');
  });

  it('bounds a role by its permissions boundary', () => {
    const state = createState();
    const runtime = state.roles.find((role) => role.name === 'app-runtime');
    expect(runtime?.permissionsBoundaryPolicyId).not.toBeNull();

    const allowed = evaluateAccess(state, {
      principalId: runtime?.id ?? '',
      action: 's3:GetObject',
      resourceArn: 'arn:aws:s3:::app-assets/logo.png',
      sourceIp: '203.0.113.24',
      requestedRegion: 'us-east-1',
      conditionKeys: [],
    });
    expect(allowed.decision).toBe('allowed');

    const blocked = evaluateAccess(state, {
      principalId: runtime?.id ?? '',
      action: 'sqs:SendMessage',
      resourceArn: 'arn:aws:sqs:us-east-1:123456789012:jobs',
      sourceIp: '203.0.113.24',
      requestedRegion: 'us-east-1',
      conditionKeys: [],
    });
    expect(blocked.decision).toBe('implicitDeny');
    expect(blocked.blockedBy).toBe('permissionsBoundary');
    expect(blocked.trace.summary).toMatch(/boundary/i);
  });

  it('passes the requested region into condition evaluation', () => {
    const state = createState();
    const role = state.roles.find((entry) => entry.name === 'app-runtime');
    const inVirginia = evaluateAccess(state, {
      principalId: role?.id ?? '',
      action: 's3:GetObject',
      resourceArn: 'arn:aws:s3:::app-assets/logo.png',
      sourceIp: '203.0.113.24',
      requestedRegion: 'us-east-1',
      conditionKeys: [],
    });
    const inIreland = evaluateAccess(state, {
      principalId: role?.id ?? '',
      action: 's3:GetObject',
      resourceArn: 'arn:aws:s3:::app-assets/logo.png',
      sourceIp: '203.0.113.24',
      requestedRegion: 'eu-west-1',
      conditionKeys: [],
    });
    expect(inVirginia.decision).toBe('allowed');
    expect(inIreland.decision).toBe('implicitDeny');
  });

  it('reports an unknown principal instead of throwing', () => {
    const state = createState();
    const result = evaluateAccess(state, {
      principalId: 'does-not-exist',
      action: 's3:GetObject',
      resourceArn: 'arn:aws:s3:::reports/q4.csv',
      sourceIp: '203.0.113.24',
      requestedRegion: 'us-east-1',
      conditionKeys: [],
    });
    expect(result.decision).toBe('implicitDeny');
    expect(result.trace.steps[0]?.verdict).toBe('error');
  });
});

describe('report', () => {
  it('is deterministic for the same state', () => {
    const state = createState();
    const first = evaluate(state);
    const second = evaluate(state);
    expect(first.findings).toEqual(second.findings);
    expect(first.metrics).toEqual(second.metrics);
    expect(first.headline).toBe(second.headline);
  });

  it('flags AdministratorAccess as a wildcard grant', () => {
    const report = evaluate(createState());
    const finding = report.findings.find((entry) => entry.id.startsWith('iam:security:wildcard-admin'));
    expect(finding).toBeDefined();
    expect(finding?.severity).toBe('critical');
    expect(finding?.detail).toMatch(/every action/i);
  });

  it('flags the privileged deploy role for having no permissions boundary', () => {
    const report = evaluate(createState());
    const finding = report.findings.find((entry) => entry.id.startsWith('iam:security:missing-boundary'));
    expect(finding).toBeDefined();
    expect(finding?.resourceName).toBe('deploy');
    expect(finding?.fix).toMatch(/boundary/i);
  });

  it('notes the explicit deny that shadows the deploy allow', () => {
    const report = evaluate(createState());
    const finding = report.findings.find((entry) => entry.id.startsWith('iam:permission:explicit-deny'));
    expect(finding).toBeDefined();
    expect(finding?.evidence?.some((item) => item.value.includes('DenyIamAdministration'))).toBe(true);
  });

  it('reports metrics that match the seeded account', () => {
    const report = evaluate(createState());
    const metrics = new Map(report.metrics.map((metric) => [metric.id, metric.value]));
    expect(metrics.get('principals')).toBe('6');
    expect(metrics.get('statements-evaluated')).toBeTruthy();
    expect(metrics.get('denying-statements')).toBe('1');
    expect(metrics.get('last-decision')).toMatch(/allow/i);
  });

  it('flags a policy document that does not parse, with its statement index', () => {
    const state = createState();
    const broken = {
      ...state,
      policies: state.policies.map((policy) =>
        policy.name === 'ReadOnlyAccess'
          ? {
              ...policy,
              document: JSON.stringify({
                Statement: [{ Effect: 'Sometimes', Action: 's3:Get*', Resource: '*' }],
              }),
            }
          : policy,
      ),
    };
    const finding = evaluate(broken).findings.find((entry) =>
      entry.id.startsWith('iam:configuration:policy-parse-error'),
    );
    expect(finding).toBeDefined();
    expect(finding?.detail).toMatch(/statement 1/);
    expect(finding?.detail).toMatch(/Effect/);
  });

  it('flags an open trust policy on a role', () => {
    const state = createState();
    const open = {
      ...state,
      roles: state.roles.map((role) =>
        role.name === 'deploy'
          ? {
              ...role,
              assumeRolePolicyDocument: JSON.stringify({
                Version: '2012-10-17',
                Statement: [{ Effect: 'Allow', Principal: { AWS: '*' }, Action: 'sts:AssumeRole' }],
              }),
            }
          : role,
      ),
    };
    const finding = evaluate(open).findings.find((entry) =>
      entry.id.startsWith('iam:security:open-trust-policy'),
    );
    expect(finding).toBeDefined();
    expect(finding?.severity).toBe('critical');
  });

  it('flags an attached policy that no sampled request ever matched', () => {
    const state = createState();
    const readonly = state.users.find((user) => user.name === 'readonly');
    const appS3Read = state.policies.find((policy) => policy.name === 'AppS3Read');
    expect(readonly).toBeDefined();
    expect(appS3Read).toBeDefined();
    const withUnused = {
      ...state,
      users: state.users.map((user) =>
        user.id === readonly?.id
          ? { ...user, attachedPolicyIds: [...user.attachedPolicyIds, appS3Read?.id ?? ''] }
          : user,
      ),
    };
    const finding = evaluate(withUnused).findings.find((entry) =>
      entry.id.startsWith('iam:permission:unused-policy'),
    );
    expect(finding).toBeDefined();
    expect(finding?.resourceName).toBe('AppS3Read');
  });

  it('flags a wildcard allow on a shared service action', () => {
    const state = createState();
    const wildcard = {
      ...state,
      policies: state.policies.map((policy) =>
        policy.name === 'AppS3Read'
          ? {
              ...policy,
              document: JSON.stringify({
                Statement: [{ Effect: 'Allow', Action: 's3:*', Resource: '*' }],
              }),
            }
          : policy,
      ),
    };
    const finding = evaluate(wildcard).findings.find((entry) =>
      entry.id.startsWith('iam:security:service-wildcard'),
    );
    expect(finding).toBeDefined();
    expect(finding?.severity).toBe('high');
  });

  it('reports a user with no policies as implicitly denied for everything', () => {
    const state = createState();
    const bare = {
      ...state,
      users: [
        ...state.users,
        {
          id: 'user-bare',
          name: 'intern',
          path: '/',
          groupIds: [],
          attachedPolicyIds: [],
          inlinePolicies: [],
          permissionsBoundaryPolicyId: null,
          tags: [],
        },
      ],
    };
    const finding = evaluate(bare).findings.find((entry) =>
      entry.id.startsWith('iam:permission:no-policy'),
    );
    expect(finding).toBeDefined();
    expect(finding?.detail).toMatch(/implicitly denied/i);
  });
});
