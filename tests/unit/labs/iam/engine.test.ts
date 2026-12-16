import { describe, expect, it } from 'vitest';
import {
  evaluateRequest,
  matchesAction,
  matchesResource,
  parsePolicy,
  serializePolicy,
  type PolicySource,
} from '@modules/labs/simulators/iam';

/** Build a policy source the way the workspace does, failing loudly on bad JSON. */
function source(id: string, name: string, json: string): PolicySource {
  const parsed = parsePolicy(json);
  if (!parsed.ok) {
    throw new Error(`test fixture ${name} does not parse: ${parsed.errors.map((e) => e.message).join('; ')}`);
  }
  return { id, name, document: parsed.document };
}

function policy(statements: string): PolicySource {
  return source('p1', 'TestPolicy', `{"Version":"2012-10-17","Statement":[${statements}]}`);
}

const baseRequest = {
  principalArn: 'arn:aws:iam::123456789012:user/readonly',
  action: 's3:GetObject',
  resourceArn: 'arn:aws:s3:::reports/q4.csv',
  context: {} as Record<string, string>,
};

describe('wildcard matching', () => {
  it('treats ? as exactly one character, never zero or two', () => {
    expect(matchesAction('s3:GetObje?t', 's3:GetObject')).toBe(true);
    expect(matchesAction('s3:GetObjec?', 's3:GetObject')).toBe(true);
    // ? needs one character, so it cannot match the empty tail.
    expect(matchesAction('s3:GetObject?', 's3:GetObject')).toBe(false);
    // …nor absorb two characters.
    expect(matchesAction('s3:GetObjec??', 's3:GetObject')).toBe(false);
  });

  it('treats * as any sequence, including none', () => {
    expect(matchesAction('s3:*', 's3:GetObject')).toBe(true);
    expect(matchesAction('*', 'iam:CreateUser')).toBe(true);
    expect(matchesAction('s3:Get*', 's3:GetObject')).toBe(true);
    expect(matchesAction('s3:Put*', 's3:GetObject')).toBe(false);
    expect(matchesAction('*Object', 's3:GetObject')).toBe(true);
  });

  it('matches action names case-insensitively, as IAM does', () => {
    expect(matchesAction('S3:GETOBJECT', 's3:getobject')).toBe(true);
  });

  it('applies ? and * to resources with ARNs kept case-sensitive', () => {
    expect(matchesResource('arn:aws:s3:::reports-?', 'arn:aws:s3:::reports-a')).toBe(true);
    expect(matchesResource('arn:aws:s3:::reports-?', 'arn:aws:s3:::reports-ab')).toBe(false);
    expect(matchesResource('arn:aws:s3:::reports/*', 'arn:aws:s3:::reports/q4.csv')).toBe(true);
    expect(matchesResource('arn:aws:s3:::reports/*', 'arn:aws:s3:::reports')).toBe(false);
    expect(matchesResource('arn:aws:s3:::Reports/*', 'arn:aws:s3:::reports/q4.csv')).toBe(false);
    expect(matchesResource('*', 'arn:aws:s3:::reports/q4.csv')).toBe(true);
  });
});

describe('parsePolicy', () => {
  it('accepts a wildcard allow document and keeps the version', () => {
    const result = parsePolicy('{"Version":"2012-10-17","Statement":[{"Effect":"Allow","Action":"s3:*","Resource":"*"}]}');
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.document.version).toBe('2012-10-17');
    expect(result.document.statements).toHaveLength(1);
    expect(result.document.statements[0]?.actions).toEqual(['s3:*']);
    expect(result.document.statements[0]?.resources).toEqual(['*']);
  });

  it('reports the statement number and the field that is wrong', () => {
    const result = parsePolicy(
      JSON.stringify({
        Version: '2012-10-17',
        Statement: [
          { Effect: 'Allow', Action: 's3:GetObject', Resource: '*' },
          { Effect: 'Permit', Action: 's3:PutObject', Resource: '*' },
        ],
      }),
    );
    expect(result.ok).toBe(false);
    if (result.ok) return;
    const error = result.errors[0];
    expect(error?.path).toBe('Statement 2');
    expect(error?.message).toContain('Effect');
  });

  it('reports a wrong Action type at its own statement number', () => {
    const result = parsePolicy(
      JSON.stringify({ Statement: [{ Effect: 'Allow', Action: 42, Resource: '*' }] }),
    );
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.errors[0]?.path).toBe('Statement 1');
    expect(result.errors[0]?.message).toMatch(/Action must be a string/i);
  });

  it('reports malformed JSON against the document rather than a statement', () => {
    const result = parsePolicy('{"Statement": [');
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.errors[0]?.path).toBe('Document');
    expect(result.errors[0]?.message).toMatch(/not valid JSON/i);
  });

  it('rejects a missing Statement list', () => {
    const result = parsePolicy('{"Version":"2012-10-17"}');
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.errors[0]?.path).toBe('Document');
    expect(result.errors[0]?.message).toMatch(/Statement/i);
  });

  it('round-trips through serializePolicy', () => {
    const first = parsePolicy(
      '{"Version":"2012-10-17","Statement":[{"Sid":"DenyIam","Effect":"Deny","Action":["iam:*"],"Resource":"*"}]}',
    );
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    const text = serializePolicy(first.document);
    expect(text).toContain('\n  ');
    const second = parsePolicy(text);
    expect(second.ok).toBe(true);
    if (!second.ok) return;
    expect(second.document).toEqual(first.document);
  });
});

describe('evaluateRequest', () => {
  it('allows a request satisfied by a group policy and names it as decisive', () => {
    const groupPolicy = source(
      'pol-viewers',
      'ReadOnlyAccess',
      '{"Version":"2012-10-17","Statement":[{"Effect":"Allow","Action":["s3:Get*"],"Resource":"*"}]}',
    );
    const result = evaluateRequest({
      identityPolicies: [groupPolicy],
      resourcePolicy: null,
      permissionsBoundary: null,
      request: baseRequest,
    });
    expect(result.decision).toBe('allowed');
    expect(result.decisiveStatement?.policyName).toBe('ReadOnlyAccess');
    expect(result.decisiveStatement?.effect).toBe('Allow');
    expect(result.trace.some((step) => step.verdict === 'allow')).toBe(true);
    expect(result.statementsEvaluated).toBe(1);
  });

  it('allows a request satisfied by an inline user policy', () => {
    const inline = policy('{"Effect":"Allow","Action":"s3:GetObject","Resource":"arn:aws:s3:::reports/*"}');
    const result = evaluateRequest({
      identityPolicies: [inline],
      resourcePolicy: null,
      permissionsBoundary: null,
      request: baseRequest,
    });
    expect(result.decision).toBe('allowed');
    expect(result.decisiveStatement?.policyId).toBe('p1');
  });

  it('lets an explicit deny win over an allow from another policy', () => {
    const allow = source(
      'pol-deploy',
      'DeployAllow',
      '{"Statement":[{"Effect":"Allow","Action":["iam:*"],"Resource":"*"}]}',
    );
    const deny = source(
      'pol-deny',
      'DeployDeny',
      '{"Statement":[{"Sid":"DenyIam","Effect":"Deny","Action":["iam:*"],"Resource":"*"}]}',
    );
    const result = evaluateRequest({
      identityPolicies: [allow, deny],
      resourcePolicy: null,
      permissionsBoundary: null,
      request: { ...baseRequest, action: 'iam:CreateUser' },
    });
    expect(result.decision).toBe('explicitDeny');
    expect(result.decisiveStatement?.policyName).toBe('DeployDeny');
    expect(result.decisiveStatement?.sid).toBe('DenyIam');
    expect(result.decisiveStatement?.effect).toBe('Deny');
    expect(result.denyingStatements).toBeGreaterThan(0);
  });

  it('denies implicitly when nothing matches', () => {
    const readOnly = source(
      'pol-ro',
      'ReadOnlyAccess',
      '{"Statement":[{"Effect":"Allow","Action":["s3:Get*"],"Resource":"*"}]}',
    );
    const result = evaluateRequest({
      identityPolicies: [readOnly],
      resourcePolicy: null,
      permissionsBoundary: null,
      request: { ...baseRequest, action: 'ec2:TerminateInstances' },
    });
    expect(result.decision).toBe('implicitDeny');
    expect(result.decisiveStatement).toBeNull();
    expect(result.statementsEvaluated).toBe(1);
    expect(result.trace.every((step) => step.verdict !== 'allow')).toBe(true);
  });

  it('unions every policy source it is given', () => {
    const fromGroup = source(
      'g',
      'GroupPolicy',
      '{"Statement":[{"Effect":"Allow","Action":["s3:GetObject"],"Resource":"*"}]}',
    );
    const fromUser = source(
      'u',
      'UserPolicy',
      '{"Statement":[{"Effect":"Allow","Action":["s3:ListBucket"],"Resource":"*"}]}',
    );
    const list = evaluateRequest({
      identityPolicies: [fromGroup, fromUser],
      resourcePolicy: null,
      permissionsBoundary: null,
      request: { ...baseRequest, action: 's3:ListBucket' },
    });
    const get = evaluateRequest({
      identityPolicies: [fromGroup, fromUser],
      resourcePolicy: null,
      permissionsBoundary: null,
      request: baseRequest,
    });
    expect(list.decision).toBe('allowed');
    expect(list.decisiveStatement?.policyName).toBe('UserPolicy');
    expect(get.decision).toBe('allowed');
    expect(get.decisiveStatement?.policyName).toBe('GroupPolicy');
  });

  it('honours NotAction and NotResource', () => {
    const notAction = source(
      'na',
      'NotActionPolicy',
      '{"Statement":[{"Effect":"Allow","NotAction":["iam:*"],"Resource":"*"}]}',
    );
    const notResource = source(
      'nr',
      'NotResourcePolicy',
      '{"Statement":[{"Effect":"Allow","Action":["s3:*"],"NotResource":["arn:aws:s3:::secret/*"]}]}',
    );
    const allowed = evaluateRequest({
      identityPolicies: [notAction],
      resourcePolicy: null,
      permissionsBoundary: null,
      request: { ...baseRequest, action: 's3:GetObject' },
    });
    const excluded = evaluateRequest({
      identityPolicies: [notAction],
      resourcePolicy: null,
      permissionsBoundary: null,
      request: { ...baseRequest, action: 'iam:DeleteUser' },
    });
    const secret = evaluateRequest({
      identityPolicies: [notResource],
      resourcePolicy: null,
      permissionsBoundary: null,
      request: { ...baseRequest, resourceArn: 'arn:aws:s3:::secret/keys.txt' },
    });
    expect(allowed.decision).toBe('allowed');
    expect(excluded.decision).toBe('implicitDeny');
    expect(secret.decision).toBe('implicitDeny');
  });

  it('intersects the permissions boundary with the identity allow', () => {
    const identity = source(
      'id',
      'AppRuntime',
      '{"Statement":[{"Effect":"Allow","Action":["s3:*","sqs:*"],"Resource":"*"}]}',
    );
    const narrowBoundary = source(
      'b1',
      'NarrowBoundary',
      '{"Statement":[{"Effect":"Allow","Action":["s3:*"],"Resource":"*"}]}',
    );
    const wideBoundary = source(
      'b2',
      'WideBoundary',
      '{"Statement":[{"Effect":"Allow","Action":["*"],"Resource":"*"}]}',
    );

    const queued = evaluateRequest({
      identityPolicies: [identity],
      resourcePolicy: null,
      permissionsBoundary: narrowBoundary,
      request: {
        ...baseRequest,
        action: 'sqs:SendMessage',
        resourceArn: 'arn:aws:sqs:us-east-1:123456789012:jobs',
      },
    });
    expect(queued.decision).toBe('implicitDeny');
    expect(queued.blockedBy).toBe('permissionsBoundary');

    const object = evaluateRequest({
      identityPolicies: [identity],
      resourcePolicy: null,
      permissionsBoundary: narrowBoundary,
      request: baseRequest,
    });
    expect(object.decision).toBe('allowed');

    const wide = evaluateRequest({
      identityPolicies: [identity],
      resourcePolicy: null,
      permissionsBoundary: wideBoundary,
      request: {
        ...baseRequest,
        action: 'sqs:SendMessage',
        resourceArn: 'arn:aws:sqs:us-east-1:123456789012:jobs',
      },
    });
    expect(wide.decision).toBe('allowed');
  });

  it('lets an explicit deny in the boundary deny a request the identity allows', () => {
    const identity = source(
      'id',
      'AppRuntime',
      '{"Statement":[{"Effect":"Allow","Action":["s3:*"],"Resource":"*"}]}',
    );
    const boundary = source(
      'b',
      'Boundary',
      '{"Statement":[{"Effect":"Allow","Action":["s3:*"],"Resource":"*"},{"Effect":"Deny","Action":["s3:DeleteObject"],"Resource":"*"}]}',
    );
    const result = evaluateRequest({
      identityPolicies: [identity],
      resourcePolicy: null,
      permissionsBoundary: boundary,
      request: { ...baseRequest, action: 's3:DeleteObject' },
    });
    expect(result.decision).toBe('explicitDeny');
    expect(result.blockedBy).toBe('permissionsBoundary');
  });

  it('skips a policy that does not parse and records why', () => {
    const broken: PolicySource = {
      id: 'broken',
      name: 'BrokenPolicy',
      document: { statements: [] },
      parseErrors: [{ path: 'Statement 1', message: 'Effect must be "Allow" or "Deny"' }],
    };
    const result = evaluateRequest({
      identityPolicies: [broken],
      resourcePolicy: null,
      permissionsBoundary: null,
      request: baseRequest,
    });
    expect(result.decision).toBe('implicitDeny');
    expect(result.trace.some((step) => step.verdict === 'error')).toBe(true);
  });
});

describe('condition evaluation', () => {
  const request = {
    principalArn: 'arn:aws:iam::123456789012:role/app-runtime',
    action: 's3:GetObject',
    resourceArn: 'arn:aws:s3:::reports/q4.csv',
    context: {
      'aws:SourceIp': '203.0.113.24',
      'aws:RequestedRegion': 'us-east-1',
      'aws:PrincipalArn': 'arn:aws:iam::123456789012:role/app-runtime',
      'aws:PrincipalTag/team': 'payments',
      'aws:CurrentTime': '2026-12-07T00:00:00Z',
      's3:prefix': 'reports/quarterly',
      'ec2:InstanceType': 'm5.large',
      'aws:SecureTransport': 'true',
    } as Record<string, string>,
  };

  function evaluateWithCondition(condition: Record<string, Record<string, string | string[]>>) {
    const policySource = source(
      'c',
      'ConditionPolicy',
      JSON.stringify({
        Version: '2012-10-17',
        Statement: [
          {
            Effect: 'Allow',
            Action: ['s3:GetObject'],
            Resource: ['*'],
            Condition: condition,
          },
        ],
      }),
    );
    return evaluateRequest({
      identityPolicies: [policySource],
      resourcePolicy: null,
      permissionsBoundary: null,
      request,
    });
  }

  it('StringEquals matches an exact value and rejects a different one', () => {
    expect(evaluateWithCondition({ StringEquals: { 'aws:RequestedRegion': 'us-east-1' } }).decision).toBe(
      'allowed',
    );
    expect(
      evaluateWithCondition({ StringEquals: { 'aws:RequestedRegion': 'eu-west-1' } }).decision,
    ).toBe('implicitDeny');
  });

  it('StringNotEquals rejects the excluded value', () => {
    expect(
      evaluateWithCondition({ StringNotEquals: { 'aws:RequestedRegion': 'us-east-1' } }).decision,
    ).toBe('implicitDeny');
    expect(
      evaluateWithCondition({ StringNotEquals: { 'aws:RequestedRegion': 'eu-west-1' } }).decision,
    ).toBe('allowed');
  });

  it('StringLike honours the wildcards', () => {
    expect(evaluateWithCondition({ StringLike: { 's3:prefix': 'reports/*' } }).decision).toBe('allowed');
    expect(evaluateWithCondition({ StringLike: { 's3:prefix': 'invoices/?' } }).decision).toBe(
      'implicitDeny',
    );
  });

  it('StringEqualsIgnoreCase ignores case', () => {
    expect(
      evaluateWithCondition({ StringEqualsIgnoreCase: { 'aws:PrincipalTag/team': 'PayMents' } }).decision,
    ).toBe('allowed');
  });

  it('Bool compares boolean strings', () => {
    expect(evaluateWithCondition({ Bool: { 'aws:SecureTransport': 'true' } }).decision).toBe('allowed');
    expect(evaluateWithCondition({ Bool: { 'aws:SecureTransport': 'false' } }).decision).toBe(
      'implicitDeny',
    );
  });

  it('IpAddress and NotIpAddress test the source address against CIDRs', () => {
    expect(evaluateWithCondition({ IpAddress: { 'aws:SourceIp': '203.0.113.0/24' } }).decision).toBe(
      'allowed',
    );
    expect(evaluateWithCondition({ IpAddress: { 'aws:SourceIp': '198.51.100.0/24' } }).decision).toBe(
      'implicitDeny',
    );
    expect(
      evaluateWithCondition({ NotIpAddress: { 'aws:SourceIp': '198.51.100.0/24' } }).decision,
    ).toBe('allowed');
  });

  it('ArnLike and ArnNotLike match principal and resource ARNs', () => {
    expect(
      evaluateWithCondition({ ArnLike: { 'aws:PrincipalArn': 'arn:aws:iam::*:role/app-*' } }).decision,
    ).toBe('allowed');
    expect(
      evaluateWithCondition({ ArnNotLike: { 'aws:PrincipalArn': 'arn:aws:iam::*:role/app-*' } }).decision,
    ).toBe('implicitDeny');
  });

  it('NumericLessThan compares numbers, not strings', () => {
    const numeric = source(
      'n',
      'NumericPolicy',
      JSON.stringify({
        Version: '2012-10-17',
        Statement: [
          {
            Effect: 'Allow',
            Action: ['s3:GetObject'],
            Resource: ['*'],
            Condition: { NumericLessThan: { 'aws:PrincipalTag/limit': '10' } },
          },
        ],
      }),
    );
    const low = evaluateRequest({
      identityPolicies: [numeric],
      resourcePolicy: null,
      permissionsBoundary: null,
      request: { ...request, context: { ...request.context, 'aws:PrincipalTag/limit': '9' } },
    });
    const high = evaluateRequest({
      identityPolicies: [numeric],
      resourcePolicy: null,
      permissionsBoundary: null,
      request: { ...request, context: { ...request.context, 'aws:PrincipalTag/limit': '10' } },
    });
    // "10" < "9" as text, so a string comparison would wrongly allow this.
    expect(low.decision).toBe('allowed');
    expect(high.decision).toBe('implicitDeny');
  });

  it('DateLessThan compares against the request clock', () => {
    expect(
      evaluateWithCondition({ DateLessThan: { 'aws:CurrentTime': '2027-01-01T00:00:00Z' } }).decision,
    ).toBe('allowed');
    expect(
      evaluateWithCondition({ DateLessThan: { 'aws:CurrentTime': '2026-01-01T00:00:00Z' } }).decision,
    ).toBe('implicitDeny');
  });

  it('Null asserts absence, and fails when the key is present', () => {
    expect(evaluateWithCondition({ Null: { 'aws:PrincipalTag/never-set': 'true' } }).decision).toBe(
      'allowed',
    );
    expect(evaluateWithCondition({ Null: { 'aws:PrincipalTag/team': 'true' } }).decision).toBe(
      'implicitDeny',
    );
  });

  it('treats an unsupported key as an unsatisfied condition and reports it', () => {
    const result = evaluateWithCondition({ StringEquals: { 'aws:MultiFactorAuthPresent': 'true' } });
    expect(result.decision).toBe('implicitDeny');
    expect(result.trace[0]?.reason).toMatch(/not satisfied|Unknown condition key/i);
    expect(result.unsupportedConditions.join(' ')).toMatch(/aws:MultiFactorAuthPresent/);
  });

  it('fails a statement whose condition operator the engine cannot evaluate', () => {
    const parsed = parsePolicy(
      JSON.stringify({
        Statement: [
          {
            Effect: 'Allow',
            Action: 's3:*',
            Resource: '*',
            Condition: { StringSortOfEquals: { 's3:prefix': 'a' } },
          },
        ],
      }),
    );
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    const result = evaluateRequest({
      identityPolicies: [{ id: 'op', name: 'OperatorPolicy', document: parsed.document }],
      resourcePolicy: null,
      permissionsBoundary: null,
      request,
    });
    expect(result.decision).toBe('implicitDeny');
    expect(result.unsupportedConditions.join(' ')).toMatch(/StringSortOfEquals/);
  });

  it('requires every key in a condition block to be satisfied', () => {
    expect(
      evaluateWithCondition({
        StringEquals: { 'aws:RequestedRegion': 'us-east-1', 'ec2:InstanceType': 't3.micro' },
      }).decision,
    ).toBe('implicitDeny');
  });
});
