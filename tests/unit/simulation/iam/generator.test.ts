import { describe, expect, it } from 'vitest';
import { parsePolicy, type PolicyDocument } from '@simulation/iam/policy';
import { renderPolicy, toPolicyJson } from '@simulation/iam/generator';

function policy(raw: unknown): PolicyDocument {
  const result = parsePolicy(raw);
  if (!result.ok) throw new Error(JSON.stringify(result.errors));
  return result.policy;
}

const full = policy({
  Version: '2012-10-17',
  Statement: [
    {
      Sid: 'ReadReports',
      Effect: 'Allow',
      Action: ['s3:GetObject', 's3:ListBucket'],
      Resource: 'arn:aws:s3:::reports/*',
      Condition: { StringEquals: { 'aws:RequestedRegion': ['eu-west-1'] } },
    },
    { Effect: 'Deny', NotAction: 'iam:*', Resource: '*' },
  ],
});

describe('toPolicyJson', () => {
  it('rebuilds the AWS document shape', () => {
    const json = toPolicyJson(full);
    expect(json['Version']).toBe('2012-10-17');
    const statements = json['Statement'] as Record<string, unknown>[];
    expect(statements).toHaveLength(2);
    expect(statements[0]?.['Sid']).toBe('ReadReports');
    expect(statements[0]?.['Action']).toEqual(['s3:GetObject', 's3:ListBucket']);
    expect(statements[0]?.['Resource']).toBe('arn:aws:s3:::reports/*');
    expect(statements[1]?.['NotAction']).toBe('iam:*');
  });

  it('omits keys a statement does not use', () => {
    const json = toPolicyJson(policy({ Statement: [{ Effect: 'Allow', Action: '*', Resource: '*' }] }));
    const statement = (json['Statement'] as Record<string, unknown>[])[0];
    expect(statement).toEqual({ Effect: 'Allow', Action: '*', Resource: '*' });
    expect(json['Version']).toBeUndefined();
  });

  it('renders principals and skips Resource for a trust policy', () => {
    const trust = policy({
      Statement: [
        { Effect: 'Allow', Principal: { Service: 'lambda.amazonaws.com' }, Action: 'sts:AssumeRole' },
      ],
    });
    const statement = (toPolicyJson(trust)['Statement'] as Record<string, unknown>[])[0];
    expect(statement?.['Principal']).toEqual({ Service: 'lambda.amazonaws.com' });
    expect(statement && 'Resource' in statement).toBe(false);
  });
});

describe('renderPolicy', () => {
  it('renders indented JSON that parses back to the same policy', () => {
    const text = renderPolicy(full);
    expect(text.startsWith('{')).toBe(true);
    expect(text).toContain('\n  "Version"');
    const reparsed = parsePolicy(JSON.parse(text) as unknown);
    expect(reparsed.ok).toBe(true);
    if (!reparsed.ok) return;
    expect(reparsed.policy.statements).toHaveLength(2);
    expect(reparsed.policy.statements[0]?.actions).toEqual(['s3:GetObject', 's3:ListBucket']);
    expect(reparsed.policy.statements[0]?.conditions).toEqual(full.statements[0]?.conditions);
    expect(reparsed.policy.statements[1]?.notActions).toEqual(['iam:*']);
  });

  it('honours a custom indent', () => {
    expect(renderPolicy(full, { indent: 4 })).toContain('\n    "Version"');
    expect(renderPolicy(full, { indent: 0 })).not.toContain('\n  "Version"');
  });

  it('returns text, never markup, so a hostile resource cannot become HTML', () => {
    const hostile = policy({
      Statement: [
        { Effect: 'Allow', Action: '*', Resource: 'arn:aws:s3:::<img src=x onerror=alert(1)>/*' },
      ],
    });
    const text = renderPolicy(hostile);
    expect(typeof text).toBe('string');
    expect(text).toContain('<img src=x onerror=alert(1)>');
    expect(text).not.toContain('<b>');
    // JSON keeps the tag inert: it comes back out as a plain string value.
    const decoded = JSON.parse(text) as { Statement: { Resource: string }[] };
    expect(decoded.Statement[0]?.Resource).toContain('<img');
  });

  it('is deterministic for the same input', () => {
    expect(renderPolicy(full)).toBe(renderPolicy(full));
  });
});
