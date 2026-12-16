import { describe, expect, it } from 'vitest';
import * as net from '@simulation/net';
import * as iam from '@simulation/iam';
import * as simulation from '@simulation/evaluate';
import { createResult } from '@simulation/evaluate';

/**
 * Guard for the barrel files: `export *` silently drops a name when two modules
 * export the same identifier, which would break a simulator's import without
 * breaking any single-module test. These assertions fail loudly instead.
 */
describe('@simulation/net barrel', () => {
  it('exposes the whole network engine from one import', () => {
    for (const name of [
      'parseIpv4',
      'parseCidr',
      'cidrContains',
      'nextAvailableSubnet',
      'protocolMatches',
      'formatRule',
      'evaluateInbound',
      'evaluateOutbound',
      'evaluateSgPath',
      'evaluateNacl',
      'resolveRoute',
      'isPublicSubnet',
      'evaluateInboundFromInternet',
      'evaluateOutboundToInternet',
      'describePacket',
    ] as const) {
      expect(typeof net[name], `missing export ${name}`).toBe('function');
    }
  });

  it('works through the barrel exactly as through the module file', () => {
    expect(net.parseCidr('10.0.0.0/30')?.usableAddresses).toBe(2);
    expect(net.resolveRoute([], '10.0.0.1').matchType).toBe('none');
  });
});

describe('@simulation/iam barrel', () => {
  it('exposes the whole IAM engine from one import', () => {
    for (const name of [
      'parsePolicy',
      'parsePolicyJson',
      'wildcardMatch',
      'actionMatches',
      'resourceMatches',
      'evaluateConditions',
      'evaluateRequest',
      'renderPolicy',
    ] as const) {
      expect(typeof iam[name], `missing export ${name}`).toBe('function');
    }
  });

  it('evaluates end to end through the barrel', () => {
    const parsed = iam.parsePolicy({
      Statement: [{ Effect: 'Allow', Action: 's3:GetObject', Resource: 'arn:aws:s3:::b/*' }],
    });
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    const decision = iam.evaluateRequest({
      identityPolicies: [parsed.policy],
      request: { action: 's3:GetObject', resource: 'arn:aws:s3:::b/key.txt' },
    });
    expect(decision.decision).toBe('allowed');
    const rendered = iam.renderPolicy(parsed.policy);
    expect(JSON.parse(rendered)).toHaveProperty('Statement');
  });
});

describe('@simulation/evaluate barrel', () => {
  it('exposes the report helpers', () => {
    expect(typeof simulation.sortFindings).toBe('function');
    expect(typeof simulation.summarise).toBe('function');
    expect(typeof simulation.scoreFromFindings).toBe('function');
    expect(createResult({ headline: 'Clean', findings: [], metrics: [] }).headline).toBe('Clean');
  });
});
