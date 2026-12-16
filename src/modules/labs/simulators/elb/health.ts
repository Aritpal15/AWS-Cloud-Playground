/**
 * Health-check evaluation.
 *
 * A target is healthy only when every one of these is true, in this order:
 *   1. its instance is running,
 *   2. the registered port is the port the target group serves,
 *   3. its subnet's route table reaches the load balancer subnet,
 *   4. a security group on the instance admits the health-check port from the
 *      load balancer's security group, and
 *   5. it answers the health-check path with a success code.
 *
 * Each check produces one numbered trace step, so the first failing condition
 * is always the one the summary names.
 */
import type { TraceResult, TraceStep } from '@simulation/types';
import {
  findInstance,
  findRouteTable,
  findSubnet,
  loadBalancerForGroup,
} from './state';
import { routeReachesLoadBalancer, securityGroupAllows } from './routing';
import type { ElbState, HealthConditionId, RegisteredTarget, ElbTargetGroup } from './types';

export interface TargetHealth {
  readonly targetId: string;
  readonly instanceId: string;
  readonly instanceName: string;
  readonly az: string;
  readonly port: number;
  readonly healthy: boolean;
  readonly failedCondition: HealthConditionId | null;
  readonly trace: TraceResult;
}

/** The port the load balancer connects to for the health check. */
export function healthCheckPort(group: ElbTargetGroup): number {
  return group.healthCheck.portMode === 'override' ? group.healthCheck.port : group.port;
}

/** `200`, `200-299` or `200,301,302` — the three forms the console accepts. */
export function codeIsSuccess(code: number, successCodes: string): boolean {
  return successCodes
    .split(',')
    .map((part) => part.trim())
    .filter((part) => part.length > 0)
    .some((part) => {
      const range = part.split('-');
      if (range.length === 2) {
        const low = Number(range[0]);
        const high = Number(range[1]);
        if (!Number.isFinite(low) || !Number.isFinite(high)) return false;
        return code >= Math.min(low, high) && code <= Math.max(low, high);
      }
      return Number(part) === code;
    });
}

const CONDITION_SOURCE: Readonly<Record<HealthConditionId, string>> = {
  'instance-running': 'Running state',
  'port-match': 'Registered port',
  'route-to-load-balancer': 'Route table',
  'security-group': 'Security group inbound',
  'success-code': 'Health response',
};

/** Evaluate one registered target. Pure and non-throwing. */
export function evaluateTargetHealth(
  state: ElbState,
  group: ElbTargetGroup,
  target: RegisteredTarget,
): TargetHealth {
  const steps: TraceStep[] = [];
  const push = (verdict: TraceStep['verdict'], source: string, detail: string): void => {
    steps.push({ step: steps.length + 1, verdict, source, detail });
  };

  const instance = findInstance(state, target.instanceId);
  const checkPort = healthCheckPort(group);

  const finish = (
    healthy: boolean,
    failedCondition: HealthConditionId | null,
    summary: string,
  ): TargetHealth => ({
    targetId: target.id,
    instanceId: target.instanceId,
    instanceName: instance?.name ?? target.instanceId,
    az: instance?.az ?? 'unknown',
    port: target.port,
    healthy,
    failedCondition,
    trace: { outcome: healthy ? 'allow' : 'deny', summary, steps },
  });

  /* 1 — the instance exists and is running. */
  if (!instance) {
    push('error', CONDITION_SOURCE['instance-running'], `No instance in this VPC has the id ${target.instanceId}.`);
    return finish(false, 'instance-running', `The target is registered to an instance that no longer exists, so it can never pass a health check.`);
  }
  if (!instance.running) {
    push('deny', CONDITION_SOURCE['instance-running'], `${instance.name} is stopped.`);
    return finish(
      false,
      'instance-running',
      `${instance.name} is not running, so the load balancer has nothing to connect to.`,
    );
  }
  push('allow', CONDITION_SOURCE['instance-running'], `${instance.name} is running in ${instance.az}.`);

  /* 2 — the registered port matches the port the target group serves. */
  if (target.port !== group.port) {
    push(
      'deny',
      CONDITION_SOURCE['port-match'],
      `${instance.name} is registered on port ${target.port}; the ${group.name} target group serves ${group.protocol}:${group.port}.`,
    );
    return finish(
      false,
      'port-match',
      `${instance.name} is registered on port ${target.port} but the target group serves ${group.port}, so the health check reaches the wrong port.`,
    );
  }
  push('allow', CONDITION_SOURCE['port-match'], `Registered on ${group.protocol}:${group.port}, which matches the target group.`);

  /* 3 — the target subnet has a route back to the load balancer subnet. */
  const loadBalancer = loadBalancerForGroup(state, group.id);
  if (!loadBalancer) {
    push(
      'error',
      CONDITION_SOURCE['route-to-load-balancer'],
      `No load balancer routes to the ${group.name} target group.`,
    );
    return finish(
      false,
      'route-to-load-balancer',
      `The ${group.name} target group is not attached to any listener, so nothing health checks it.`,
    );
  }
  const route = routeReachesLoadBalancer(state, loadBalancer, instance.subnetId, instance.az);
  const routeTable = findRouteTable(state, findSubnet(state, instance.subnetId)?.routeTableId ?? '');
  if (!route.reachable) {
    push('deny', `${CONDITION_SOURCE['route-to-load-balancer']} ${route.routeTableName}`, route.reason);
    return finish(
      false,
      'route-to-load-balancer',
      `${instance.name} cannot answer a health check: ${route.reason} The check needs a route back to the load balancer subnet ${route.destination}.`,
    );
  }
  push(
    'allow',
    `${CONDITION_SOURCE['route-to-load-balancer']} ${routeTable?.name ?? route.routeTableName}`,
    route.reason,
  );

  /* 4 — a security group admits the health-check port from the load balancer. */
  const access = securityGroupAllows(state, instance.securityGroupIds, loadBalancer, checkPort);
  if (!access.allowed) {
    push('deny', CONDITION_SOURCE['security-group'], access.detail);
    return finish(
      false,
      'security-group',
      `No security group on ${instance.name} allows TCP ${checkPort} from the load balancer's security group, so the health check times out and the target is marked unhealthy.`,
    );
  }
  push('allow', CONDITION_SOURCE['security-group'], access.detail);

  /* 5 — the path answers with a code inside the success range. */
  const success = codeIsSuccess(target.respondsWith, group.healthCheck.successCodes);
  if (!success) {
    push(
      'deny',
      CONDITION_SOURCE['success-code'],
      `${instance.name} answered ${target.respondsWith} on ${group.healthCheck.path}; the target group accepts ${group.healthCheck.successCodes}.`,
    );
    return finish(
      false,
      'success-code',
      `${instance.name} answered ${target.respondsWith} on ${group.healthCheck.path}, which is outside the success codes ${group.healthCheck.successCodes}.`,
    );
  }
  push(
    'allow',
    CONDITION_SOURCE['success-code'],
    `${instance.name} answered ${target.respondsWith} on ${group.healthCheck.path}, inside ${group.healthCheck.successCodes}.`,
  );

  push(
    'allow',
    'Verdict',
    `All five checks passed, so ${instance.name} is healthy and receives traffic.`,
  );
  return finish(true, null, `${instance.name} is healthy: running, reachable, allowed and answering ${target.respondsWith}.`);
}

/** Health for every registered target, in registration order. */
export function evaluateGroupHealth(state: ElbState, group: ElbTargetGroup): readonly TargetHealth[] {
  return group.targets.map((target) => evaluateTargetHealth(state, group, target));
}
