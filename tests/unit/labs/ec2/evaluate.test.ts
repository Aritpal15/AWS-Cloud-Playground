import { describe, expect, it } from 'vitest';
import { evaluate } from '@modules/labs/simulators/ec2/evaluate';
import { createState } from '@modules/labs/simulators/ec2/state';
import { formatUsd } from '@lib/format';
import {
  findingById,
  makeInstance,
  makeState,
  makeVolume,
  metricById,
  stateWith,
} from './fixtures';

describe('evaluate · seeded state', () => {
  it('finds the unencrypted root volume, the missing profile and the open SSH rule', () => {
    const result = evaluate(createState());

    expect(findingById(result, 'ec2:unencrypted-volume:web-2-root')?.severity).toBe('high');
    expect(findingById(result, 'ec2:no-iam-profile:web-2')?.severity).toBe('medium');
    expect(findingById(result, 'ec2:public-open-sg:web-2')?.severity).toBe('high');
    expect(findingById(result, 'ec2:monitoring-off:web-2')?.severity).toBe('medium');
  });

  it('finds the stopped instance that still pays for storage', () => {
    const finding = findingById(evaluate(createState()), 'ec2:stopped-ebs:batch-worker');

    expect(finding).toBeDefined();
    expect(finding?.detail).toContain('EBS');
    expect(finding?.severity).toBe('low');
  });

  it('finds the orphaned volume left behind by a terminated instance', () => {
    const finding = findingById(evaluate(createState()), 'ec2:orphaned-volume:db-legacy-data');

    expect(finding?.severity).toBe('high');
    expect(finding?.detail).toContain('terminated');
  });

  it('flags gp2 and the temporary instance whose volume outlives it', () => {
    const result = evaluate(createState());

    expect(findingById(result, 'ec2:gp2-volume:web-2-uploads')?.severity).toBe('medium');
    expect(findingById(result, 'ec2:delete-on-termination:batch-worker-st1')?.severity).toBe(
      'medium',
    );
  });

  it('confirms the multi-AZ spread and keeps terminated instances as history', () => {
    const result = evaluate(createState());

    expect(findingById(result, 'ec2:multi-az:account')?.severity).toBe('good');
    expect(findingById(result, 'ec2:terminated-history:account')?.severity).toBe('info');
    expect(result.findings.some((finding) => finding.id === 'ec2:single-az:account')).toBe(false);
  });

  it('is deterministic across calls and stamps a readable timestamp', () => {
    const state = createState();
    const first = evaluate(state);
    const second = evaluate(state);

    expect(second.headline).toBe(first.headline);
    expect(second.findings).toEqual(first.findings);
    expect(second.metrics).toEqual(first.metrics);
    expect(Number.isNaN(Date.parse(first.evaluatedAt))).toBe(false);
    expect(new Set(first.findings.map((finding) => finding.id)).size).toBe(first.findings.length);
  });
});

describe('evaluate · availability', () => {
  it('flags every live instance sitting in one availability zone', () => {
    const state = makeState({
      instances: [
        makeInstance({ id: 'i-1', name: 'api-1' }),
        makeInstance({ id: 'i-2', name: 'api-2' }),
      ],
      volumes: [],
    });

    const finding = findingById(evaluate(state), 'ec2:single-az:account');

    expect(finding?.severity).toBe('high');
    expect(finding?.detail).toContain('us-east-1a');
    expect(finding?.detail).toContain('single point of failure');
  });

  it('does not count terminated instances when it measures the spread', () => {
    const state = makeState({
      instances: [
        makeInstance({ id: 'i-1', name: 'api-1', availabilityZone: 'us-east-1a' }),
        makeInstance({
          id: 'i-2',
          name: 'api-2',
          availabilityZone: 'us-east-1b',
          state: 'terminated',
          publicIp: null,
        }),
      ],
      volumes: [],
    });

    expect(findingById(evaluate(state), 'ec2:single-az:account')).toBeDefined();
  });
});

describe('evaluate · security and configuration', () => {
  it('clears the encryption finding once every volume is encrypted', () => {
    const unencrypted = stateWith(makeInstance(), makeVolume({ encrypted: false }));
    expect(findingById(evaluate(unencrypted), 'ec2:unencrypted-volume:fixture-root')).toBeDefined();

    const encrypted = stateWith(makeInstance(), makeVolume({ encrypted: true }));
    expect(
      evaluate(encrypted).findings.some((finding) => finding.id === 'ec2:unencrypted-volume:fixture-root'),
    ).toBe(false);
  });

  it('flags a database workload running on a general-purpose burstable type', () => {
    const bad = stateWith(makeInstance({ workload: 'database', instanceType: 't3.medium' }));
    expect(findingById(evaluate(bad), 'ec2:type-mismatch:fixture-web')?.severity).toBe('medium');

    const good = stateWith(makeInstance({ workload: 'database', instanceType: 'r7i.large' }));
    expect(
      evaluate(good).findings.some((finding) => finding.id === 'ec2:type-mismatch:fixture-web'),
    ).toBe(false);
  });

  it('flags detailed monitoring only for production-tagged instances', () => {
    const production = stateWith(makeInstance({ detailedMonitoring: false }));
    expect(findingById(evaluate(production), 'ec2:monitoring-off:fixture-web')).toBeDefined();

    const development = stateWith(
      makeInstance({ detailedMonitoring: false, tags: [{ key: 'env', value: 'dev' }] }),
    );
    expect(
      evaluate(development).findings.some((finding) => finding.id === 'ec2:monitoring-off:fixture-web'),
    ).toBe(false);
  });

  it('does not flag an open security group when the instance has no public address', () => {
    const state = stateWith(
      makeInstance({ securityGroupIds: ['sg-open'], publicIp: null, state: 'stopped' }),
    );

    expect(
      evaluate(state).findings.some((finding) => finding.id === 'ec2:public-open-sg:fixture-web'),
    ).toBe(false);
  });
});

describe('evaluate · metrics', () => {
  it('shows the monthly estimate with the hours assumption in the hint', () => {
    const result = evaluate(createState());
    const metric = metricById(result, 'ec2:cost:monthly');

    expect(metric?.value.startsWith('$')).toBe(true);
    expect(metric?.hint).toContain('730');
    expect(result.headline).toContain('instance');
  });

  it('reports zero dollars and an empty-account finding on a blank account', () => {
    const result = evaluate(makeState());

    expect(metricById(result, 'ec2:cost:monthly')?.value).toBe(formatUsd(0));
    expect(findingById(result, 'ec2:no-instances:account')?.severity).toBe('info');
  });
});
