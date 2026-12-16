import { describe, expect, it } from 'vitest';
import { parsePolicy, type PolicyDocument } from '@simulation/iam/policy';
import {
  evaluateRequest,
  evaluateStatement,
  type AccessRequest,
  type PolicyDecision,
} from '@simulation/iam/evaluate';

function policy(raw: unknown): PolicyDocument {
  const result = parsePolicy(raw);
  if (!result.ok) throw new Error(`fixture failed to parse: ${JSON.stringify(result.errors)}`);
  return result.policy;
}

const readPolicy = policy({
  Statement: [{ Sid: 'Read', Effect: 'Allow', Action: ['s3:GetObject'], Resource: 'arn:aws:s3:::reports/*' }],
});

const request: AccessRequest = {
  action: 's3:GetObject',
  resource: 'arn:aws:s3:::reports/2026/q1.csv',
  principalArn: 'arn:aws:iam::123456789012:role/analyst',
  sourceIp: '10.0.4.5',
  requestedRegion: 'eu-west-1',
};

function decide(
  input: Partial<Parameters<typeof evaluateRequest>[0]> & { request?: AccessRequest } = {},
): PolicyDecision {
  return evaluateRequest({
    identityPolicies: [readPolicy],
    request,
    ...input,
  });
}

describe('evaluateStatement', () => {
  it('explains an action and resource match', () => {
    const verdict = evaluateStatement(readPolicy.statements[0], request, 'identity', 'Identity policy 1');
    expect(verdict.applies).toBe(true);
    expect(verdict.actionMatched).toBe(true);
    expect(verdict.resourceMatched).toBe(true);
    expect(verdict.conditionsMatched).toBe(true);
    expect(verdict.reason).toContain('s3:GetObject');
  });

  it('explains an action miss', () => {
    const verdict = evaluateStatement(readPolicy.statements[0], { ...request, action: 's3:PutObject' }, 'identity', 'Identity policy 1');
    expect(verdict.applies).toBe(false);
    expect(verdict.actionMatched).toBe(false);
    expect(verdict.reason).toContain('does not match');
  });

  it('explains a resource miss', () => {
    const verdict = evaluateStatement(
      readPolicy.statements[0],
      { ...request, resource: 'arn:aws:s3:::invoices/1.pdf' },
      'identity',
      'Identity policy 1',
    );
    expect(verdict.resourceMatched).toBe(false);
    expect(verdict.applies).toBe(false);
  });
});

describe('evaluateRequest — decisions', () => {
  it('allows a request an identity statement covers', () => {
    const decision = decide();
    expect(decision.decision).toBe('allowed');
    expect(decision.decisiveStatement?.sid).toBe('Read');
    expect(decision.trace.outcome).toBe('allow');
    expect(decision.trace.summary).toContain('s3:GetObject');
  });

  it('falls through to the implicit deny when nothing matches', () => {
    const decision = decide({ request: { ...request, action: 's3:DeleteObject' } });
    expect(decision.decision).toBe('implicitDeny');
    expect(decision.decisiveStatement).toBeNull();
    expect(decision.trace.outcome).toBe('deny');
    expect(decision.trace.summary).toContain('implicit deny');
  });

  it('lets an explicit deny win over an allow in another policy', () => {
    const denyPolicy = policy({
      Statement: [
        { Sid: 'BlockPublic', Effect: 'Deny', Action: 's3:GetObject', Resource: 'arn:aws:s3:::reports/*' },
      ],
    });
    const decision = decide({ identityPolicies: [readPolicy, denyPolicy] });
    expect(decision.decision).toBe('explicitDeny');
    expect(decision.decisiveStatement?.sid).toBe('BlockPublic');
    expect(decision.trace.summary).toContain('explicit deny');
  });

  it('honours NotAction: an allow for everything except iam', () => {
    const notActionPolicy = policy({
      Statement: [{ Effect: 'Allow', NotAction: 'iam:*', Resource: '*' }],
    });
    const allowed = decide({
      identityPolicies: [notActionPolicy],
      request: { ...request, action: 's3:GetObject', resource: 'arn:aws:s3:::any' },
    });
    expect(allowed.decision).toBe('allowed');

    const denied = decide({
      identityPolicies: [notActionPolicy],
      request: { ...request, action: 'iam:CreateUser', resource: 'arn:aws:iam::1:user/x' },
    });
    expect(denied.decision).toBe('implicitDeny');
  });

  it('honours NotResource', () => {
    const notResourcePolicy = policy({
      Statement: [{ Effect: 'Allow', Action: 's3:*', NotResource: 'arn:aws:s3:::secret/*' }],
    });
    expect(
      decide({
        identityPolicies: [notResourcePolicy],
        request: { ...request, action: 's3:GetObject', resource: 'arn:aws:s3:::public/x' },
      }).decision,
    ).toBe('allowed');
    expect(
      decide({
        identityPolicies: [notResourcePolicy],
        request: { ...request, action: 's3:GetObject', resource: 'arn:aws:s3:::secret/x' },
      }).decision,
    ).toBe('implicitDeny');
  });

  it('matches actions case-insensitively through wildcards', () => {
    const wildcardPolicy = policy({
      Statement: [{ Effect: 'Allow', Action: 'S3:GET*', Resource: '*' }],
    });
    expect(
      decide({
        identityPolicies: [wildcardPolicy],
        request: { ...request, action: 's3:getobject' },
      }).decision,
    ).toBe('allowed');
  });

  it('requires conditions to match', () => {
    const conditional = policy({
      Statement: [
        {
          Effect: 'Allow',
          Action: 's3:GetObject',
          Resource: 'arn:aws:s3:::reports/*',
          Condition: { IpAddress: { 'aws:SourceIp': '10.0.0.0/8' } },
        },
      ],
    });
    expect(decide({ identityPolicies: [conditional] }).decision).toBe('allowed');
    expect(
      decide({
        identityPolicies: [conditional],
        request: { ...request, sourceIp: '198.51.100.4' },
      }).decision,
    ).toBe('implicitDeny');
  });

  it('reports an unsupported condition and never allows through it', () => {
    const odd = policy({
      Statement: [
        {
          Effect: 'Allow',
          Action: 's3:GetObject',
          Resource: '*',
          Condition: { StringGreaterThan: { 'aws:RequestedRegion': 'eu' } },
        },
      ],
    });
    const decision = decide({ identityPolicies: [odd] });
    expect(decision.decision).toBe('implicitDeny');
    expect(decision.unsupportedConditions).toContain(
      'Unsupported condition operator StringGreaterThan',
    );
    expect(decision.trace.outcome).toBe('deny');
  });
});

describe('evaluateRequest — boundary, session and SCP intersections', () => {
  const boundaryAllow = policy({
    Statement: [{ Effect: 'Allow', Action: 's3:GetObject', Resource: 'arn:aws:s3:::reports/*' }],
  });
  const boundaryOther = policy({
    Statement: [{ Effect: 'Allow', Action: 's3:PutObject', Resource: '*' }],
  });
  const scpAllow = policy({ Statement: [{ Effect: 'Allow', Action: '*', Resource: '*' }] });
  const scpNarrow = policy({
    Statement: [{ Effect: 'Allow', Action: 'ec2:*', Resource: '*' }],
  });

  it('allows when the permissions boundary also allows', () => {
    expect(decide({ permissionsBoundary: boundaryAllow }).decision).toBe('allowed');
  });

  it('denies when the permissions boundary does not allow the action', () => {
    const decision = decide({ permissionsBoundary: boundaryOther });
    expect(decision.decision).toBe('implicitDeny');
    expect(decision.trace.summary).toContain('Permissions boundary');
  });

  it('lets a deny in the permissions boundary win outright', () => {
    const denyBoundary = policy({
      Statement: [{ Effect: 'Deny', Action: 's3:*', Resource: '*' }],
    });
    const decision = decide({ permissionsBoundary: denyBoundary });
    expect(decision.decision).toBe('explicitDeny');
  });

  it('requires a session policy allow when one is supplied', () => {
    expect(decide({ sessionPolicies: [boundaryAllow] }).decision).toBe('allowed');
    const decision = decide({ sessionPolicies: [boundaryOther] });
    expect(decision.decision).toBe('implicitDeny');
    expect(decision.trace.summary).toContain('Session policy');
  });

  it('requires an SCP allow when SCPs are supplied', () => {
    expect(decide({ serviceControlPolicies: [scpAllow] }).decision).toBe('allowed');
    const decision = decide({ serviceControlPolicies: [scpNarrow] });
    expect(decision.decision).toBe('implicitDeny');
    expect(decision.trace.summary).toContain('Service control policy');
  });
});

describe('evaluateRequest — resource policies', () => {
  it('allows through a resource policy even when the identity policy is silent', () => {
    const bucketPolicy = policy({
      Statement: [
        {
          Effect: 'Allow',
          Principal: { AWS: 'arn:aws:iam::123456789012:role/analyst' },
          Action: 's3:GetObject',
          Resource: 'arn:aws:s3:::reports/*',
        },
      ],
    });
    const decision = decide({
      identityPolicies: [policy({ Statement: [{ Effect: 'Allow', Action: 'ec2:Describe*', Resource: '*' }] })],
      resourcePolicy: bucketPolicy,
    });
    expect(decision.decision).toBe('allowed');
    expect(decision.decisiveStatement?.policyKind).toBe('resource');
  });

  it('does not apply a resource policy to a different principal', () => {
    const bucketPolicy = policy({
      Statement: [
        {
          Effect: 'Allow',
          Principal: { AWS: 'arn:aws:iam::123456789012:role/someone-else' },
          Action: 's3:GetObject',
          Resource: 'arn:aws:s3:::reports/*',
        },
      ],
    });
    const decision = decide({
      identityPolicies: [],
      resourcePolicy: bucketPolicy,
    });
    expect(decision.decision).toBe('implicitDeny');
  });

  it('treats Principal "*" as a wildcard principal', () => {
    const bucketPolicy = policy({
      Statement: [
        { Effect: 'Allow', Principal: '*', Action: 's3:GetObject', Resource: 'arn:aws:s3:::reports/*' },
      ],
    });
    expect(decide({ identityPolicies: [], resourcePolicy: bucketPolicy }).decision).toBe('allowed');
  });
});

describe('evaluateRequest — trace', () => {
  it('numbers every evaluated statement and keeps them in evaluation order', () => {
    const decision = decide();
    expect(decision.trace.steps.length).toBeGreaterThan(0);
    expect(decision.trace.steps.map((step) => step.step)).toEqual(
      decision.trace.steps.map((_, index) => index + 1),
    );
    expect(decision.trace.steps[0]?.source).toContain('Identity policy 1');
    expect(decision.trace.steps[0]?.verdict).toBe('allow');
  });

  it('marks non-matching statements as skipped, never as allowed', () => {
    const decision = decide({ request: { ...request, action: 's3:PutObject' } });
    const first = decision.trace.steps[0];
    expect(first?.verdict).toBe('skip');
    expect(decision.verdicts[0]?.applies).toBe(false);
  });

  it('finishes with a decision step that names the outcome', () => {
    const decision = decide();
    const last = decision.trace.steps.at(-1);
    expect(last?.verdict).toBe('allow');
    expect(last?.source).toContain('Final decision');
  });
});
