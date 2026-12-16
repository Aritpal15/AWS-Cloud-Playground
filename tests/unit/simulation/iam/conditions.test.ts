import { describe, expect, it } from 'vitest';
import {
  evaluateConditions,
  resolveConditionKey,
  type ConditionContext,
  type PolicyConditions,
} from '@simulation/iam/conditions';

const context: ConditionContext = {
  sourceIp: '10.0.4.5',
  principalArn: 'arn:aws:iam::123456789012:role/deploy',
  principalTags: { Team: 'platform', Env: 'prod' },
  requestedRegion: 'eu-west-1',
  s3Prefix: 'reports/2026/',
  s3Acl: 'private',
  ec2InstanceType: 't3.micro',
  currentTime: '2026-06-01T00:00:00Z',
};

function conditions(spec: Record<string, Record<string, unknown>>): PolicyConditions {
  const result: Record<string, Record<string, readonly string[]>> = {};
  for (const [operator, keys] of Object.entries(spec)) {
    const entry: Record<string, readonly string[]> = {};
    for (const [key, value] of Object.entries(keys)) {
      entry[key] = (Array.isArray(value) ? value : [value]).map(String);
    }
    result[operator] = entry;
  }
  return result;
}

function satisfied(spec: Record<string, Record<string, unknown>>): boolean {
  return evaluateConditions(conditions(spec), context).satisfied;
}

describe('resolveConditionKey', () => {
  it('resolves every supported key case-insensitively', () => {
    expect(resolveConditionKey('aws:SourceIp', context)).toEqual(['10.0.4.5']);
    expect(resolveConditionKey('AWS:PRINCIPALARN', context)).toEqual([
      'arn:aws:iam::123456789012:role/deploy',
    ]);
    expect(resolveConditionKey('aws:RequestedRegion', context)).toEqual(['eu-west-1']);
    expect(resolveConditionKey('s3:prefix', context)).toEqual(['reports/2026/']);
    expect(resolveConditionKey('s3:x-amz-acl', context)).toEqual(['private']);
    expect(resolveConditionKey('ec2:InstanceType', context)).toEqual(['t3.micro']);
  });

  it('resolves principal tags, including a case-insensitive tag key', () => {
    expect(resolveConditionKey('aws:PrincipalTag/Team', context)).toEqual(['platform']);
    expect(resolveConditionKey('aws:PrincipalTag/env', context)).toEqual(['prod']);
    expect(resolveConditionKey('aws:PrincipalTag/missing', context)).toEqual([]);
  });

  it('returns null for a key the engine does not know', () => {
    expect(resolveConditionKey('aws:UnknownThing', context)).toBeNull();
  });

  it('reads extra keys supplied in context.values', () => {
    const extended = { ...context, values: { 'custom:flag': ['a', 'b'] } };
    expect(resolveConditionKey('custom:flag', extended)).toEqual(['a', 'b']);
  });
});

describe('String operators', () => {
  it('StringEquals matches any policy value', () => {
    expect(satisfied({ StringEquals: { 'aws:RequestedRegion': 'eu-west-1' } })).toBe(true);
    expect(
      satisfied({ StringEquals: { 'aws:RequestedRegion': ['us-east-1', 'eu-west-1'] } }),
    ).toBe(true);
    expect(satisfied({ StringEquals: { 'aws:RequestedRegion': 'us-east-1' } })).toBe(false);
  });

  it('StringEquals is case sensitive', () => {
    expect(satisfied({ StringEquals: { 'aws:RequestedRegion': 'EU-WEST-1' } })).toBe(false);
  });

  it('StringEqualsIgnoreCase ignores case', () => {
    expect(satisfied({ StringEqualsIgnoreCase: { 'aws:RequestedRegion': 'EU-WEST-1' } })).toBe(
      true,
    );
  });

  it('StringNotEquals matches when the values differ', () => {
    expect(satisfied({ StringNotEquals: { 'aws:RequestedRegion': 'us-east-1' } })).toBe(true);
    expect(satisfied({ StringNotEquals: { 'aws:RequestedRegion': 'eu-west-1' } })).toBe(false);
  });

  it('StringLike supports * and ? wildcards', () => {
    expect(satisfied({ StringLike: { 's3:prefix': 'reports/*' } })).toBe(true);
    // 'reports/2026/' has exactly four characters between the slashes.
    expect(satisfied({ StringLike: { 's3:prefix': 'reports/????/' } })).toBe(true);
    expect(satisfied({ StringLike: { 's3:prefix': 'reports/?????/' } })).toBe(false);
    expect(satisfied({ StringLike: { 's3:prefix': 'invoices/*' } })).toBe(false);
  });
});

describe('Bool', () => {
  it('compares booleans case-insensitively', () => {
    const ctx = { ...context, values: { 'aws:SecureTransport': 'TRUE' } };
    expect(
      evaluateConditions(conditions({ Bool: { 'aws:SecureTransport': 'true' } }), ctx).satisfied,
    ).toBe(true);
    expect(
      evaluateConditions(conditions({ Bool: { 'aws:SecureTransport': 'false' } }), ctx).satisfied,
    ).toBe(false);
  });
});

describe('IP operators', () => {
  it('IpAddress accepts a CIDR and a bare address', () => {
    expect(satisfied({ IpAddress: { 'aws:SourceIp': '10.0.0.0/16' } })).toBe(true);
    expect(satisfied({ IpAddress: { 'aws:SourceIp': '10.0.4.5' } })).toBe(true);
    expect(satisfied({ IpAddress: { 'aws:SourceIp': '192.168.0.0/16' } })).toBe(false);
    expect(satisfied({ IpAddress: { 'aws:SourceIp': ['192.168.0.0/16', '10.0.0.0/8'] } })).toBe(
      true,
    );
  });

  it('NotIpAddress matches every range that does not contain the address', () => {
    expect(satisfied({ NotIpAddress: { 'aws:SourceIp': '192.168.0.0/16' } })).toBe(true);
    expect(satisfied({ NotIpAddress: { 'aws:SourceIp': '10.0.0.0/8' } })).toBe(false);
  });

  it('reports an unparseable CIDR as unsupported rather than passing', () => {
    const result = evaluateConditions(
      conditions({ IpAddress: { 'aws:SourceIp': 'not-a-cidr' } }),
      context,
    );
    expect(result.satisfied).toBe(false);
    expect(result.unsupported.some((entry) => entry.includes('IpAddress'))).toBe(true);
  });
});

describe('ARN operators', () => {
  it('ArnLike matches wildcard ARNs', () => {
    expect(
      satisfied({
        ArnLike: { 'aws:PrincipalArn': 'arn:aws:iam::123456789012:role/*' },
      }),
    ).toBe(true);
    expect(
      satisfied({ ArnLike: { 'aws:PrincipalArn': 'arn:aws:iam::999999999999:role/*' } }),
    ).toBe(false);
  });

  it('ArnNotLike inverts the match', () => {
    expect(
      satisfied({ ArnNotLike: { 'aws:PrincipalArn': 'arn:aws:iam::999999999999:role/*' } }),
    ).toBe(true);
    expect(
      satisfied({ ArnNotLike: { 'aws:PrincipalArn': 'arn:aws:iam::123456789012:role/*' } }),
    ).toBe(false);
  });
});

describe('Numeric and date operators', () => {
  it('NumericLessThan compares numbers', () => {
    const ctx = { ...context, values: { 's3:max-keys': '50' } };
    expect(
      evaluateConditions(conditions({ NumericLessThan: { 's3:max-keys': '100' } }), ctx).satisfied,
    ).toBe(true);
    expect(
      evaluateConditions(conditions({ NumericLessThan: { 's3:max-keys': '10' } }), ctx).satisfied,
    ).toBe(false);
  });

  it('reports a non-numeric value as unsupported', () => {
    const result = evaluateConditions(
      conditions({ NumericLessThan: { 'ec2:InstanceType': '100' } }),
      context,
    );
    expect(result.satisfied).toBe(false);
    expect(result.unsupported.some((entry) => entry.includes('ec2:InstanceType'))).toBe(true);
  });

  it('DateLessThan compares ISO timestamps and epoch seconds', () => {
    expect(
      satisfied({ DateLessThan: { 'aws:CurrentTime': '2027-01-01T00:00:00Z' } }),
    ).toBe(true);
    expect(
      satisfied({ DateLessThan: { 'aws:CurrentTime': '2026-01-01T00:00:00Z' } }),
    ).toBe(false);
    const epoch = { ...context, currentTime: String(Date.UTC(2026, 5, 1) / 1000) };
    expect(
      evaluateConditions(
        conditions({ DateLessThan: { 'aws:CurrentTime': String(Date.UTC(2027, 0, 1) / 1000) } }),
        epoch,
      ).satisfied,
    ).toBe(true);
  });
});

describe('Null', () => {
  it('Null "true" requires the key to be absent', () => {
    expect(satisfied({ Null: { 's3:x-amz-acl': 'false' } })).toBe(true);
    expect(satisfied({ Null: { 's3:x-amz-acl': 'true' } })).toBe(false);
    expect(satisfied({ Null: { 'aws:NoSuchKey': 'true' } })).toBe(false);
  });
});

describe('missing keys and unsupported input', () => {
  it('never lets an unsupported operator pass', () => {
    const result = evaluateConditions(
      conditions({ StringGreaterThan: { 'aws:RequestedRegion': 'eu' } }),
      context,
    );
    expect(result.satisfied).toBe(false);
    expect(result.unsupported).toContain(
      'Unsupported condition operator StringGreaterThan',
    );
  });

  it('never lets an unknown condition key pass', () => {
    const result = evaluateConditions(
      conditions({ StringEquals: { 'aws:SomethingElsesIp': '1.2.3.4' } }),
      context,
    );
    expect(result.satisfied).toBe(false);
    expect(result.unsupported.some((entry) => entry.includes('aws:SomethingElsesIp'))).toBe(true);
  });

  it('fails a positive operator when the request has no value for the key', () => {
    const sparse: ConditionContext = {};
    const result = evaluateConditions(
      conditions({ StringEquals: { 'aws:RequestedRegion': 'eu-west-1' } }),
      sparse,
    );
    expect(result.satisfied).toBe(false);
    expect(result.checks[0]?.reason).toContain('aws:RequestedRegion');
    expect(result.unsupported).toHaveLength(0);
  });

  it('honours the documented negated-operator rule for a missing key', () => {
    const sparse: ConditionContext = {};
    expect(
      evaluateConditions(
        conditions({ StringNotEquals: { 'aws:RequestedRegion': 'eu-west-1' } }),
        sparse,
      ).satisfied,
    ).toBe(true);
    expect(
      evaluateConditions(
        conditions({ NotIpAddress: { 'aws:SourceIp': '10.0.0.0/8' } }),
        sparse,
      ).satisfied,
    ).toBe(true);
    expect(
      evaluateConditions(
        conditions({ ArnNotLike: { 'aws:PrincipalArn': 'arn:aws:iam::1:role/*' } }),
        sparse,
      ).satisfied,
    ).toBe(true);
  });

  it('ANDs every operator and every key', () => {
    expect(
      satisfied({
        StringEquals: { 'aws:RequestedRegion': 'eu-west-1' },
        IpAddress: { 'aws:SourceIp': '10.0.0.0/8' },
      }),
    ).toBe(true);
    expect(
      satisfied({
        StringEquals: { 'aws:RequestedRegion': 'eu-west-1' },
        IpAddress: { 'aws:SourceIp': '192.168.0.0/16' },
      }),
    ).toBe(false);
    expect(
      satisfied({
        StringEquals: { 'aws:RequestedRegion': 'eu-west-1', 'ec2:InstanceType': 'm5.large' },
      }),
    ).toBe(false);
  });

  it('treats an absent condition block as satisfied', () => {
    const result = evaluateConditions(undefined, context);
    expect(result.satisfied).toBe(true);
    expect(result.checks).toHaveLength(0);
    expect(result.unsupported).toHaveLength(0);
  });
});

describe('principal tags', () => {
  it('evaluates aws:PrincipalTag conditions', () => {
    expect(satisfied({ StringEquals: { 'aws:PrincipalTag/Team': 'platform' } })).toBe(true);
    expect(satisfied({ StringEquals: { 'aws:PrincipalTag/Team': 'payments' } })).toBe(false);
  });
});
