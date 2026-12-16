import { describe, expect, it } from 'vitest';
import { createState } from '@modules/labs/simulators/elb/state';
import { evaluateTargetHealth, healthCheckPort } from '@modules/labs/simulators/elb/health';
import type { ElbState, ElbTargetGroup } from '@modules/labs/simulators/elb/types';

function group(state: ElbState, name: string): ElbTargetGroup {
  const found = state.targetGroups.find((entry) => entry.name === name);
  if (!found) throw new Error(`missing target group ${name}`);
  return found;
}

/** Copy the state with one target group replaced. */
function withGroup(state: ElbState, next: ElbTargetGroup): ElbState {
  return { ...state, targetGroups: state.targetGroups.map((entry) => (entry.id === next.id ? next : entry)) };
}

function targetByName(state: ElbState, groupName: string, instanceName: string) {
  const tg = group(state, groupName);
  const instance = state.instances.find((entry) => entry.name === instanceName);
  const target = tg.targets.find((entry) => entry.instanceId === instance?.id);
  if (!target) throw new Error(`missing target ${instanceName}`);
  return { tg, target, instance };
}

describe('health check port', () => {
  it('uses the traffic port unless the health check overrides it', () => {
    const state = createState();
    const tg = group(state, 'web');
    expect(healthCheckPort(tg)).toBe(tg.port);
    const overridden = withGroup(state, {
      ...tg,
      healthCheck: { ...tg.healthCheck, portMode: 'override', port: 8080 },
    });
    expect(healthCheckPort(group(overridden, 'web'))).toBe(8080);
  });
});

describe('health check evaluation', () => {
  it('marks a running target with an allowed port and a 200 response healthy', () => {
    const state = createState();
    const { tg, target } = targetByName(state, 'web', 'web-a');
    const result = evaluateTargetHealth(state, tg, target);
    expect(result.healthy).toBe(true);
    expect(result.failedCondition).toBeNull();
    expect(result.trace.outcome).toBe('allow');
    expect(result.trace.steps.some((step) => step.verdict === 'allow')).toBe(true);
    expect(result.trace.summary).toMatch(/healthy/i);
  });

  it('fails a target whose instance is stopped', () => {
    const state = createState();
    const stopped: ElbState = {
      ...state,
      instances: state.instances.map((instance) =>
        instance.name === 'web-a' ? { ...instance, running: false } : instance,
      ),
    };
    const { tg, target } = targetByName(stopped, 'web', 'web-a');
    const result = evaluateTargetHealth(stopped, tg, target);
    expect(result.healthy).toBe(false);
    expect(result.failedCondition).toBe('instance-running');
    expect(result.trace.outcome).toBe('deny');
    expect(result.trace.summary).toMatch(/stopped|not running/i);
  });

  it('fails a target registered on a port the target group does not serve', () => {
    const state = createState();
    const { tg, target } = targetByName(state, 'web', 'web-a');
    const mismatch = withGroup(state, {
      ...tg,
      targets: tg.targets.map((entry) => (entry.id === target.id ? { ...entry, port: 8080 } : entry)),
    });
    const nextTarget = group(mismatch, 'web').targets.find((entry) => entry.id === target.id);
    if (!nextTarget) throw new Error('target lost');
    const result = evaluateTargetHealth(mismatch, group(mismatch, 'web'), nextTarget);
    expect(result.healthy).toBe(false);
    expect(result.failedCondition).toBe('port-match');
    expect(result.trace.steps[1]?.source).toMatch(/port/i);
  });

  it('fails a target whose subnet has no route back to the load balancer', () => {
    const state = createState();
    const { tg, target } = targetByName(state, 'api', 'api-1');
    const result = evaluateTargetHealth(state, tg, target);
    expect(result.healthy).toBe(false);
    expect(result.failedCondition).toBe('route-to-load-balancer');
    expect(result.trace.summary).toMatch(/route/i);
  });

  it('fails a target whose security group blocks the health-check port', () => {
    const state = createState();
    const { tg, target } = targetByName(state, 'web', 'web-c');
    const result = evaluateTargetHealth(state, tg, target);
    expect(result.healthy).toBe(false);
    expect(result.failedCondition).toBe('security-group');
    expect(result.trace.summary).toMatch(/security group/i);
  });

  it('fails a target that returns a status code outside the success range', () => {
    const state = createState();
    const { tg, target } = targetByName(state, 'web', 'web-b');
    const result = evaluateTargetHealth(state, tg, target);
    expect(result.healthy).toBe(false);
    expect(result.failedCondition).toBe('success-code');
    expect(result.trace.summary).toMatch(/503/);
  });

  it('accepts any code inside a success range', () => {
    const state = createState();
    const { tg, target } = targetByName(state, 'web', 'web-b');
    const ranged = withGroup(state, {
      ...tg,
      healthCheck: { ...tg.healthCheck, successCodes: '200-599' },
      targets: tg.targets.map((entry) => (entry.id === target.id ? { ...entry, respondsWith: 503 } : entry)),
    });
    const updated = group(ranged, 'web');
    const nextTarget = updated.targets.find((entry) => entry.id === target.id);
    if (!nextTarget) throw new Error('target lost');
    const result = evaluateTargetHealth(ranged, updated, nextTarget);
    // 503 is inside 200-599, so the response no longer fails the check.
    expect(result.healthy).toBe(true);
    expect(result.failedCondition).toBeNull();
  });

  it('explains which condition failed and never throws on a missing instance', () => {
    const state = createState();
    const tg = group(state, 'web');
    const orphan = withGroup(state, {
      ...tg,
      targets: [...tg.targets, { id: 'target-orphan', instanceId: 'instance-gone', port: tg.port, respondsWith: 200 }],
    });
    const brokenTarget = group(orphan, 'web').targets.find((entry) => entry.id === 'target-orphan');
    if (!brokenTarget) throw new Error('target lost');
    const result = evaluateTargetHealth(orphan, group(orphan, 'web'), brokenTarget);
    expect(result.healthy).toBe(false);
    expect(result.failedCondition).toBe('instance-running');
    expect(result.trace.steps[0]?.verdict).toBe('error');
  });
});
