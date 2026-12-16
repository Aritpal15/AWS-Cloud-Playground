import { describe, expect, it } from 'vitest';
import {
  actionListMatches,
  actionMatches,
  anyWildcardMatch,
  arnMatches,
  arnMatchesSegments,
  arnSegments,
  resourceMatches,
  wildcardMatch,
} from '@simulation/iam/matching';

describe('wildcardMatch', () => {
  it('matches everything with a bare star', () => {
    expect(wildcardMatch('*', 'anything')).toBe(true);
    expect(wildcardMatch('*', '')).toBe(true);
  });

  it('anchors the pattern at both ends', () => {
    expect(wildcardMatch('Get', 'GetObject')).toBe(false);
    expect(wildcardMatch('Get*', 'GetObject')).toBe(true);
    expect(wildcardMatch('*Object', 'GetObject')).toBe(true);
    expect(wildcardMatch('*Object*', 'GetObjectTagging')).toBe(true);
    expect(wildcardMatch('*ject*', 'GetObjectTagging')).toBe(true);
  });

  it('treats ? as exactly one character', () => {
    expect(wildcardMatch('a?c', 'abc')).toBe(true);
    expect(wildcardMatch('a?c', 'ac')).toBe(false);
    expect(wildcardMatch('a?c', 'abbc')).toBe(false);
    expect(wildcardMatch('bucke?', 'bucket')).toBe(true);
    expect(wildcardMatch('bucke?', 'bucket2')).toBe(false);
    expect(wildcardMatch('????', 'abcd')).toBe(true);
    expect(wildcardMatch('????', 'abcde')).toBe(false);
  });

  it('combines * and ? in one pattern', () => {
    expect(wildcardMatch('*-???-*', 'abc-123-def')).toBe(true);
    expect(wildcardMatch('*-???-*', 'abc-12-def')).toBe(false);
  });

  it('escapes regex punctuation so it matches literally', () => {
    expect(wildcardMatch('a.c', 'abc')).toBe(false);
    expect(wildcardMatch('a.c', 'a.c')).toBe(true);
    expect(wildcardMatch('(x)', '(x)')).toBe(true);
    expect(wildcardMatch('[a]', 'a')).toBe(false);
    expect(wildcardMatch('a+b', 'aab')).toBe(false);
  });

  it('supports case-insensitive matching on request', () => {
    expect(wildcardMatch('get*', 'GETOBJECT', { caseInsensitive: true })).toBe(true);
    expect(wildcardMatch('get*', 'GETOBJECT')).toBe(false);
  });

  it('does not let ? match across zero characters even with multibyte text', () => {
    expect(wildcardMatch('é?', 'éx')).toBe(true);
  });
});

describe('actionMatches', () => {
  it('matches actions case-insensitively', () => {
    expect(actionMatches('s3:GetObject', 's3:getobject')).toBe(true);
    expect(actionMatches('S3:GET*', 's3:GetObject')).toBe(true);
    expect(actionMatches('s3:*', 's3:PutBucketPolicy')).toBe(true);
    expect(actionMatches('s3:*', 'iam:PassRole')).toBe(false);
  });

  it('honours ? semantics in actions too', () => {
    expect(actionMatches('s3:GetObjec?', 's3:GetObject')).toBe(true);
    expect(actionMatches('s3:GetObjec?', 's3:GetObjects')).toBe(false);
  });

  it('ORs a whole action list', () => {
    expect(actionListMatches(['ec2:Describe*', 's3:Get*'], 's3:getobject')).toBe(true);
    expect(actionListMatches(['ec2:Describe*'], 's3:GetObject')).toBe(false);
    expect(actionListMatches([], 's3:GetObject')).toBe(false);
  });
});

describe('resourceMatches', () => {
  it('matches an exact ARN and a wildcard ARN', () => {
    expect(resourceMatches(['arn:aws:s3:::reports'], 'arn:aws:s3:::reports')).toBe(true);
    expect(resourceMatches(['arn:aws:s3:::reports/*'], 'arn:aws:s3:::reports/2026/q1.csv')).toBe(
      true,
    );
  });

  it('is case-sensitive, unlike actions', () => {
    expect(resourceMatches(['arn:aws:s3:::Reports/*'], 'arn:aws:s3:::reports/x.csv')).toBe(false);
  });

  it('lets * match any resource', () => {
    expect(resourceMatches(['*'], 'arn:aws:s3:::anything/at/all')).toBe(true);
  });

  it('ORs a pattern list and treats an empty list as no match', () => {
    expect(resourceMatches(['arn:aws:s3:::a/*', 'arn:aws:s3:::b/*'], 'arn:aws:s3:::b/x')).toBe(
      true,
    );
    expect(resourceMatches([], 'arn:aws:s3:::b/x')).toBe(false);
  });
});

describe('ARN helpers', () => {
  it('splits an ARN into six segments, keeping colons in the resource', () => {
    expect(arnSegments('arn:aws:s3:::reports')).toEqual(['arn', 'aws', 's3', '', '', 'reports']);
    expect(arnSegments('arn:aws:logs:eu-west-1:123456789012:log-group:/aws/x:*')).toEqual([
      'arn',
      'aws',
      'logs',
      'eu-west-1',
      '123456789012',
      'log-group:/aws/x:*',
    ]);
  });

  it('matches an ARN with wildcards', () => {
    expect(arnMatches('arn:aws:iam::*:role/*', 'arn:aws:iam::123456789012:role/deploy')).toBe(
      true,
    );
    expect(arnMatches('arn:aws:iam::123456789012:role/*', 'arn:aws:iam::9:role/x')).toBe(false);
  });

  it('matches segment by segment so a wildcard cannot jump partitions', () => {
    expect(
      arnMatchesSegments(
        'arn:aws:iam::*:role/*',
        'arn:aws:iam::123456789012:role/deploy',
      ),
    ).toBe(true);
    expect(
      arnMatchesSegments('arn:aws-cn:iam::*:role/*', 'arn:aws:iam::123456789012:role/deploy'),
    ).toBe(false);
    expect(arnMatchesSegments('arn:aws:iam::*:role/*', 'arn:aws:iam::1:user/x')).toBe(false);
  });

  it('handles a wildly different ARN shape without throwing', () => {
    expect(arnMatchesSegments('arn:aws:iam::*:role/*', 'not-an-arn')).toBe(false);
    expect(arnSegments('not-an-arn')).toEqual(['not-an-arn']);
  });
});

describe('anyWildcardMatch', () => {
  it('returns false for an empty pattern list', () => {
    expect(anyWildcardMatch([], 'x')).toBe(false);
    expect(anyWildcardMatch(['a*'], 'abc')).toBe(true);
  });
});
