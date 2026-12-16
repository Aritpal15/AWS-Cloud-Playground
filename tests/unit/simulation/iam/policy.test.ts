import { describe, expect, it } from 'vitest';
import {
  formatParseError,
  parsePolicy,
  parsePolicyJson,
  type PolicyDocument,
} from '@simulation/iam/policy';

const valid = {
  Version: '2012-10-17',
  Statement: [
    {
      Sid: 'ReadBucket',
      Effect: 'Allow',
      Action: ['s3:GetObject', 's3:ListBucket'],
      Resource: ['arn:aws:s3:::reports', 'arn:aws:s3:::reports/*'],
      Condition: { StringEquals: { 'aws:RequestedRegion': 'eu-west-1' } },
    },
  ],
};

function okOrFail(result: ReturnType<typeof parsePolicy>): PolicyDocument {
  if (!result.ok) throw new Error(`expected parse to succeed, got ${JSON.stringify(result.errors)}`);
  return result.policy;
}

function errorsOf(result: ReturnType<typeof parsePolicy>): string[] {
  if (result.ok) throw new Error('expected parse to fail');
  return result.errors.map(formatParseError);
}

describe('parsePolicy', () => {
  it('parses a statement with array forms and a condition block', () => {
    const policy = okOrFail(parsePolicy(valid));
    expect(policy.version).toBe('2012-10-17');
    expect(policy.statements).toHaveLength(1);
    const statement = policy.statements[0];
    expect(statement?.number).toBe(1);
    expect(statement?.sid).toBe('ReadBucket');
    expect(statement?.effect).toBe('Allow');
    expect(statement?.actions).toEqual(['s3:GetObject', 's3:ListBucket']);
    expect(statement?.notActions).toEqual([]);
    expect(statement?.resources).toEqual(['arn:aws:s3:::reports', 'arn:aws:s3:::reports/*']);
    expect(statement?.conditions.StringEquals?.['aws:RequestedRegion']).toEqual(['eu-west-1']);
  });

  it('accepts a single statement object and single-string Action/Resource', () => {
    const policy = okOrFail(
      parsePolicy({
        Version: '2012-10-17',
        Statement: { Effect: 'Allow', Action: 's3:GetObject', Resource: 'arn:aws:s3:::b/*' },
      }),
    );
    expect(policy.statements).toHaveLength(1);
    expect(policy.statements[0]?.actions).toEqual(['s3:GetObject']);
    expect(policy.statements[0]?.resources).toEqual(['arn:aws:s3:::b/*']);
  });

  it('normalises Effect casing but reports the canonical value', () => {
    const policy = okOrFail(
      parsePolicy({ Statement: [{ Effect: 'deny', Action: '*', Resource: '*' }] }),
    );
    expect(policy.statements[0]?.effect).toBe('Deny');
  });

  it('keeps NotAction and NotResource as empty action/resource lists', () => {
    const policy = okOrFail(
      parsePolicy({
        Statement: [{ Effect: 'Allow', NotAction: 'iam:*', NotResource: 'arn:aws:s3:::secret' }],
      }),
    );
    expect(policy.statements[0]?.notActions).toEqual(['iam:*']);
    expect(policy.statements[0]?.resources).toEqual([]);
    expect(policy.statements[0]?.notResources).toEqual(['arn:aws:s3:::secret']);
  });

  it('parses a resource policy with a Principal', () => {
    const policy = okOrFail(
      parsePolicy({
        Statement: [
          {
            Effect: 'Allow',
            Principal: { AWS: 'arn:aws:iam::123456789012:root' },
            Action: 's3:GetObject',
            Resource: 'arn:aws:s3:::b/*',
          },
        ],
      }),
    );
    const principal = policy.statements[0]?.principals[0];
    expect(principal?.kind).toBe('aws');
    expect(principal?.values).toEqual(['arn:aws:iam::123456789012:root']);
  });

  it('normalises boolean, numeric and array condition values to strings', () => {
    const policy = okOrFail(
      parsePolicy({
        Statement: [
          {
            Effect: 'Allow',
            Action: 's3:PutObject',
            Resource: '*',
            Condition: {
              Bool: { 'aws:SecureTransport': true },
              NumericLessThan: { 's3:max-keys': 10 },
              StringEquals: { 's3:prefix': ['a/', 'b/'] },
            },
          },
        ],
      }),
    );
    const conditions = policy.statements[0]?.conditions;
    expect(conditions?.Bool?.['aws:SecureTransport']).toEqual(['true']);
    expect(conditions?.NumericLessThan?.['s3:max-keys']).toEqual(['10']);
    expect(conditions?.StringEquals?.['s3:prefix']).toEqual(['a/', 'b/']);
  });

  it('allows a trust-policy statement without a Resource', () => {
    const policy = okOrFail(
      parsePolicy({
        Statement: [
          { Effect: 'Allow', Principal: { Service: 'lambda.amazonaws.com' }, Action: 'sts:AssumeRole' },
        ],
      }),
    );
    expect(policy.statements[0]?.resources).toEqual([]);
  });

  it('reports the failing statement number for a bad Resource', () => {
    const errors = errorsOf(
      parsePolicy({
        Statement: [
          { Effect: 'Allow', Action: 's3:GetObject', Resource: '*' },
          { Effect: 'Allow', Action: 's3:GetObject', Resource: 42 },
        ],
      }),
    );
    expect(errors).toEqual(['Statement 2: Resource must be a string or array of strings']);
  });

  it('rejects a policy that is not an object', () => {
    expect(errorsOf(parsePolicy('nope'))).toEqual(['Document: Policy must be a JSON object']);
    expect(errorsOf(parsePolicy(null))).toEqual(['Document: Policy must be a JSON object']);
    expect(errorsOf(parsePolicy([]))).toEqual(['Document: Policy must be a JSON object']);
  });

  it('rejects a missing Statement key and an empty statement list', () => {
    expect(errorsOf(parsePolicy({ Version: '2012-10-17' }))).toEqual([
      'Document: Statement must be an object or an array of statements',
    ]);
    expect(errorsOf(parsePolicy({ Statement: [] }))).toEqual([
      'Document: Statement must contain at least one statement',
    ]);
  });

  it('rejects a missing or invalid Effect', () => {
    expect(errorsOf(parsePolicy({ Statement: [{ Action: '*', Resource: '*' }] }))).toEqual([
      'Statement 1: Effect must be "Allow" or "Deny"',
    ]);
    expect(
      errorsOf(parsePolicy({ Statement: [{ Effect: 'Maybe', Action: '*', Resource: '*' }] })),
    ).toEqual(['Statement 1: Effect must be "Allow" or "Deny"']);
  });

  it('requires exactly one of Action / NotAction', () => {
    expect(errorsOf(parsePolicy({ Statement: [{ Effect: 'Allow', Resource: '*' }] }))).toEqual([
      'Statement 1: Action or NotAction is required',
    ]);
    expect(
      errorsOf(
        parsePolicy({
          Statement: [{ Effect: 'Allow', Action: '*', NotAction: 'iam:*', Resource: '*' }],
        }),
      ),
    ).toEqual(['Statement 1: Action and NotAction cannot both be set']);
  });

  it('requires exactly one of Resource / NotResource for identity policies', () => {
    expect(errorsOf(parsePolicy({ Statement: [{ Effect: 'Allow', Action: '*' }] }))).toEqual([
      'Statement 1: Resource or NotResource is required',
    ]);
    expect(
      errorsOf(
        parsePolicy({
          Statement: [{ Effect: 'Allow', Action: '*', Resource: '*', NotResource: 'x' }],
        }),
      ),
    ).toEqual(['Statement 1: Resource and NotResource cannot both be set']);
  });

  it('rejects a non-string inside an Action array', () => {
    expect(
      errorsOf(parsePolicy({ Statement: [{ Effect: 'Allow', Action: ['s3:GetObject', 7], Resource: '*' }] })),
    ).toEqual(['Statement 1: Action must be a string or array of strings']);
  });

  it('rejects an invalid Sid', () => {
    expect(
      errorsOf(
        parsePolicy({ Statement: [{ Sid: 'has spaces', Effect: 'Allow', Action: '*', Resource: '*' }] }),
      ),
    ).toEqual(['Statement 1: Sid must contain only letters and digits']);
  });

  it('rejects a malformed Principal and a malformed condition', () => {
    expect(
      errorsOf(
        parsePolicy({
          Statement: [{ Effect: 'Allow', Principal: ['*'], Action: '*', Resource: '*' }],
        }),
      ),
    ).toEqual([
      'Statement 1: Principal must be "*" or an object keyed by AWS, Service, Federated or CanonicalUser',
    ]);

    expect(
      errorsOf(
        parsePolicy({
          Statement: [
            {
              Effect: 'Allow',
              Action: '*',
              Resource: '*',
              Condition: { StringEquals: { 's3:prefix': { nested: true } } },
            },
          ],
        }),
      ),
    ).toEqual([
      'Statement 1: Condition values for StringEquals must be a string, number, boolean or array of those',
    ]);
  });

  it('collects every error rather than stopping at the first', () => {
    const errors = errorsOf(
      parsePolicy({
        Statement: [
          { Effect: 'Nope', Action: '*', Resource: '*' },
          { Effect: 'Allow', Action: 1, Resource: '*' },
        ],
      }),
    );
    expect(errors).toHaveLength(2);
    expect(errors[0]).toContain('Statement 1:');
    expect(errors[1]).toContain('Statement 2:');
  });
});

describe('parsePolicyJson', () => {
  it('parses valid JSON text', () => {
    const policy = okOrFail(parsePolicyJson(JSON.stringify(valid)));
    expect(policy.statements).toHaveLength(1);
  });

  it('explains invalid JSON instead of throwing', () => {
    expect(errorsOf(parsePolicyJson('{ not json'))).toHaveLength(1);
    expect(errorsOf(parsePolicyJson('{ not json'))[0]).toMatch(/^Document: Policy is not valid JSON/);
  });

  it('rejects a JSON scalar', () => {
    expect(errorsOf(parsePolicyJson('42'))).toEqual([
      'Document: Policy must be a JSON object',
    ]);
  });
});
