/**
 * The Elastic Load Balancing report.
 *
 * Pure apart from `evaluatedAt` (required by `SimulationResult` and not stamped
 * by the lab shell): the same topology always produces the same findings.
 */
import { formatCount, formatPercent } from '@lib/format';
import type { Finding, Metric, Severity, SimulationResult } from '@simulation/types';
import { evaluateGroupHealth, type TargetHealth } from './health';
import { findLoadBalancer, subnetsOf } from './state';
import { distributeTraffic } from './traffic';
import type { ElbState, ElbTargetGroup, HealthConditionId, LoadBalancer } from './types';

const DOCS = {
  healthChecks: 'https://docs.aws.amazon.com/elasticloadbalancing/latest/application/target-group-health-checks.html',
  alb: 'https://docs.aws.amazon.com/elasticloadbalancing/latest/application/application-load-balancers.html',
  tls: 'https://docs.aws.amazon.com/elasticloadbalancing/latest/application/create-https-listener.html',
  deregistration: 'https://docs.aws.amazon.com/elasticloadbalancing/latest/application/load-balancer-target-groups.html',
  crossZone: 'https://docs.aws.amazon.com/elasticloadbalancing/latest/application/disable-cross-zone-load-balancing.html',
};

const OUTDATED_TLS_POLICIES: ReadonlySet<string> = new Set([
  'ELBSecurityPolicy-2015-05',
  'ELBSecurityPolicy-2015-03',
  'ELBSecurityPolicy-2016-08',
  'ELBSecurityPolicy-TLS-1-0-2015-04',
  'ELBSecurityPolicy-TLS-1-1-2017-01',
]);

function finding(
  id: string,
  area: Finding['area'],
  severity: Severity,
  title: string,
  detail: string,
  extras: Partial<Pick<Finding, 'fix' | 'resourceName' | 'evidence' | 'docsUrl'>> = {},
): Finding {
  return { id, area, severity, title, detail, ...extras };
}

function distinctAzs(state: ElbState, loadBalancer: LoadBalancer): readonly string[] {
  return [...new Set(subnetsOf(state, loadBalancer.id).map((subnet) => subnet.az))];
}

function healthLabel(condition: HealthConditionId | null): string {
  switch (condition) {
    case 'instance-running':
      return 'the instance is not running';
    case 'port-match':
      return 'the registered port does not match the target group';
    case 'route-to-load-balancer':
      return 'its subnet has no route to the load balancer';
    case 'security-group':
      return 'its security group blocks the health-check port';
    case 'success-code':
      return 'the health-check path does not return a success code';
    default:
      return 'the health check failed';
  }
}

function targetFindings(_state: ElbState, group: ElbTargetGroup, health: readonly TargetHealth[]): Finding[] {
  const findings: Finding[] = [];
  for (const entry of health) {
    if (entry.healthy) continue;
    const failed = entry.failedCondition;
    const base = `elb:${failed === 'security-group' || failed === 'route-to-load-balancer' ? 'connectivity' : 'configuration'}`;
    const suffix =
      failed === 'security-group'
        ? 'security-group-blocks-health-check'
        : failed === 'route-to-load-balancer'
          ? 'no-route-to-load-balancer'
          : failed === 'success-code'
            ? 'health-check-status-code'
            : failed === 'port-match'
              ? 'port-mismatch'
              : 'instance-not-running';

    const title =
      failed === 'security-group'
        ? `${entry.instanceName} is unreachable on the health-check port`
        : failed === 'route-to-load-balancer'
          ? `${entry.instanceName} cannot answer the health check`
          : failed === 'success-code'
            ? `${entry.instanceName} fails the health check with status ${entry.trace.summary.match(/\d{3}/)?.[0] ?? 'an error'}`
            : failed === 'port-match'
              ? `${entry.instanceName} is registered on the wrong port`
              : `${entry.instanceName} is not running`;

    findings.push(
      finding(
        `${base}:${suffix}:${group.name}:${entry.instanceName}`,
        failed === 'security-group' || failed === 'route-to-load-balancer' ? 'connectivity' : 'configuration',
        failed === 'success-code' || failed === 'instance-running' ? 'medium' : 'high',
        title,
        `${entry.trace.summary} Why it matters: an unhealthy target receives no traffic, so every failed check silently removes capacity from the target group.`,
        {
          fix:
            failed === 'security-group'
              ? `Add an inbound rule on the instance's security group for TCP ${group.healthCheck.portMode === 'override' ? group.healthCheck.port : group.port} from the load balancer's security group.`
              : failed === 'route-to-load-balancer'
                ? 'Give the target subnet a route table with a local route to the load balancer subnets.'
                : failed === 'success-code'
                  ? `Make ${group.healthCheck.path} return ${group.healthCheck.successCodes}, or widen the success codes if the app genuinely returns that status.`
                  : failed === 'port-match'
                    ? `Register the target on port ${group.port}, or change the target group's port.`
                    : 'Start the instance, or deregister it so it stops counting as capacity.',
          resourceName: entry.instanceName,
          evidence: [
            { label: 'Target group', value: group.name },
            { label: 'Health check', value: `${group.healthCheck.path} accepts ${group.healthCheck.successCodes}` },
          ],
          docsUrl: DOCS.healthChecks,
        },
      ),
    );
  }
  return findings;
}

function groupFindings(_state: ElbState, group: ElbTargetGroup, health: readonly TargetHealth[]): Finding[] {
  const findings: Finding[] = [];
  const healthy = health.filter((entry) => entry.healthy).length;
  const total = health.length;
  const azs = [...new Set(health.map((entry) => entry.az))];

  if (total === 0) {
    findings.push(
      finding(
        `elb:availability:target-group-empty:${group.name}`,
        'availability',
        'medium',
        `The ${group.name} target group has no registered targets`,
        'Any listener rule that forwards here returns 503, because there is nowhere to send the request. Why it matters: the rule looks configured, so the outage is easy to attribute to the application instead of the empty target group.',
        {
          fix: 'Register at least two targets in different availability zones.',
          resourceName: group.name,
        },
      ),
    );
  }

  if (total > 0 && healthy === 0) {
    findings.push(
      finding(
        `elb:availability:no-healthy-targets:${group.name}`,
        'availability',
        'critical',
        `Every target in ${group.name} is unhealthy`,
        `All ${formatCount(total)} registered targets fail their health check, so the load balancer has no capacity for requests routed to this group and answers every one with 503. Why it matters: a target group with zero healthy targets is a full outage for everything behind it, even though the load balancer itself reports as active.`,
        {
          fix: 'Fix the failed health-check condition on at least one target, or register a healthy one.',
          resourceName: group.name,
          evidence: [
            { label: 'Healthy targets', value: `${formatCount(healthy)} of ${formatCount(total)}` },
            { label: 'Failed condition', value: healthLabel(health[0]?.failedCondition ?? null) },
          ],
          docsUrl: DOCS.healthChecks,
        },
      ),
    );
  } else if (healthy > 0 && healthy < total) {
    findings.push(
      finding(
        `elb:availability:partial-outage:${group.name}`,
        'availability',
        'medium',
        `${formatCount(total - healthy)} of ${formatCount(total)} ${group.name} targets are unhealthy`,
        `The group is serving traffic with reduced capacity: ${formatCount(healthy)} healthy target${healthy === 1 ? '' : 's'} carry every request routed here. Why it matters: the remaining target is a single point of failure, and one more failure takes the service down with no warning.`,
        {
          fix: 'Resolve the failed health-check conditions so a failure anywhere else still leaves capacity.',
          resourceName: group.name,
          evidence: [
            { label: 'Healthy targets', value: `${formatCount(healthy)} of ${formatCount(total)}` },
            { label: 'Availability zones', value: azs.join(', ') },
          ],
          docsUrl: DOCS.healthChecks,
        },
      ),
    );
  } else if (healthy > 0 && healthy === total) {
    findings.push(
      finding(
        `elb:availability:all-targets-healthy:${group.name}`,
        'availability',
        'good',
        `Every ${group.name} target is healthy`,
        `All ${formatCount(total)} targets pass the health check and receive traffic across ${formatCount(azs.length)} availability zone${azs.length === 1 ? '' : 's'}. Why it matters: verified health means the target group can lose a target without an outage.`,
        { resourceName: group.name },
      ),
    );
  }

  if (total >= 2 && azs.length === 1) {
    findings.push(
      finding(
        `elb:availability:single-az-target-group:${group.name}`,
        'availability',
        'high',
        `Every ${group.name} target sits in ${azs[0] ?? 'one availability zone'}`,
        `The target group spans a single availability zone, so an AZ failure removes every registered target at once. Why it matters: the load balancer distributes across AZs only if the targets are in different ones; a single-AZ target group is no more resilient than one instance.`,
        {
          fix: 'Register targets in at least two availability zones under the same load balancer.',
          resourceName: group.name,
          evidence: [{ label: 'Availability zones', value: azs.join(', ') }],
          docsUrl: DOCS.alb,
        },
      ),
    );
  }

  if (group.deregistrationDelaySeconds === 0 || (group.slowDraining && group.deregistrationDelaySeconds < 120)) {
    findings.push(
      finding(
        `elb:availability:deregistration-delay-unset:${group.name}`,
        'availability',
        'low',
        `${group.name} deregisters targets before they can drain`,
        `The deregistration delay is ${formatCount(group.deregistrationDelaySeconds)} seconds${group.slowDraining ? ', and this target group is marked as a slow-draining workload' : ''}. Connections in flight are closed instead of being allowed to finish. Why it matters: users see failed requests during every deploy, which is the most common cause of a "deploy caused errors" incident.`,
        {
          fix: 'Set the deregistration delay above the longest request the application serves (300 seconds is the AWS default).',
          resourceName: group.name,
          evidence: [{ label: 'Deregistration delay', value: `${formatCount(group.deregistrationDelaySeconds)} s` }],
          docsUrl: DOCS.deregistration,
        },
      ),
    );
  }

  return findings;
}

function loadBalancerFindings(state: ElbState, loadBalancer: LoadBalancer): Finding[] {
  const findings: Finding[] = [];
  const azs = distinctAzs(state, loadBalancer);

  if (loadBalancer.type === 'application' && azs.length < 2) {
    findings.push(
      finding(
        `elb:configuration:alb-needs-two-azs:${loadBalancer.name}`,
        'configuration',
        'critical',
        `${loadBalancer.name} is attached to ${formatCount(azs.length)} availability zone${azs.length === 1 ? '' : 's'}`,
        `An Application Load Balancer requires subnets in at least two availability zones. Why it matters: with one AZ, AWS has nowhere to place the second load balancer node, so the balancer itself is a single point of failure.`,
        {
          fix: 'Attach a second subnet in a different availability zone.',
          resourceName: loadBalancer.name,
          evidence: [{ label: 'Availability zones', value: azs.join(', ') || 'none' }],
          docsUrl: DOCS.alb,
        },
      ),
    );
  }

  for (const listener of loadBalancer.listeners) {
    const needsCertificate = listener.protocol === 'HTTPS' || listener.protocol === 'TLS';
    if (needsCertificate && listener.certificateArn === null) {
      findings.push(
        finding(
          `elb:security:https-without-certificate:${loadBalancer.name}:${listener.port}`,
          'security',
          'critical',
          `The ${listener.protocol} listener on ${loadBalancer.name}:${listener.port} has no certificate`,
          `A TLS listener cannot complete a handshake without an ACM or IAM certificate, so every client connection is refused. Why it matters: the listener looks healthy in the console while the site is unreachable, and nothing encrypts in the meantime.`,
          {
            fix: 'Attach a certificate from AWS Certificate Manager to the listener.',
            resourceName: loadBalancer.name,
            evidence: [{ label: 'Listener', value: `${listener.protocol}:${listener.port}` }],
            docsUrl: DOCS.tls,
          },
        ),
      );
    }

    if (needsCertificate && OUTDATED_TLS_POLICIES.has(listener.tlsPolicy)) {
      findings.push(
        finding(
          `elb:security:outdated-tls-policy:${loadBalancer.name}:${listener.port}`,
          'security',
          'medium',
          `${listener.tlsPolicy} still negotiates TLS 1.0 and 1.1`,
          `The ${listener.protocol} listener on port ${formatCount(listener.port)} uses ${listener.tlsPolicy}, which permits the deprecated TLS 1.0 and 1.1 protocols and weak ciphers. Why it matters: those protocols are disqualified by PCI DSS and rejected by current browsers, and they expose the app to downgrade attacks.`,
          {
            fix: 'Switch to ELBSecurityPolicy-TLS13-1-2-2021-06 or the newest TLS 1.2/1.3 policy.',
            resourceName: loadBalancer.name,
            evidence: [{ label: 'TLS policy', value: listener.tlsPolicy }],
            docsUrl: DOCS.tls,
          },
        ),
      );
    }

    if (
      loadBalancer.type === 'application' &&
      listener.protocol !== 'HTTP' &&
      listener.protocol !== 'HTTPS'
    ) {
      findings.push(
        finding(
          `elb:configuration:listener-protocol-invalid:${loadBalancer.name}:${listener.port}`,
          'configuration',
          'high',
          `${loadBalancer.name} has a ${listener.protocol} listener`,
          `An Application Load Balancer understands HTTP and HTTPS only; ${listener.protocol} belongs on a Network Load Balancer. Why it matters: the listener cannot route by path or host, so every rule on it is silently ignored.`,
          {
            fix: 'Delete the listener and create an HTTP or HTTPS one, or use a Network Load Balancer.',
            resourceName: loadBalancer.name,
            evidence: [{ label: 'Listener', value: `${listener.protocol}:${listener.port}` }],
            docsUrl: DOCS.alb,
          },
        ),
      );
    }
  }

  if (loadBalancer.type === 'application' && !loadBalancer.crossZoneEnabled && azs.length > 1) {
    findings.push(
      finding(
        `elb:availability:cross-zone-disabled:${loadBalancer.name}`,
        'availability',
        'high',
        `Cross-zone load balancing is off for ${loadBalancer.name}`,
        `Each load balancer node forwards only to targets in its own availability zone, so an AZ with fewer healthy targets receives less traffic than its share and the other AZ carries it. Why it matters: uneven distribution causes hot spots during a partial outage, exactly when the extra capacity is needed.`,
        {
          fix: 'Turn cross-zone load balancing back on.',
          resourceName: loadBalancer.name,
          evidence: [{ label: 'Availability zones', value: azs.join(', ') }],
          docsUrl: DOCS.crossZone,
        },
      ),
    );
  }

  if (loadBalancer.idleTimeoutSeconds < state.appKeepAliveSeconds) {
    findings.push(
      finding(
        `elb:configuration:idle-timeout:${loadBalancer.name}`,
        'configuration',
        'low',
        `Idle timeout (${formatCount(loadBalancer.idleTimeoutSeconds)} s) is shorter than the app keep-alive (${formatCount(state.appKeepAliveSeconds)} s)`,
        `The load balancer idle timeout is ${formatCount(loadBalancer.idleTimeoutSeconds)} seconds, while the application keep-alive is ${formatCount(state.appKeepAliveSeconds)} seconds. Why it matters: the balancer can close a connection the app still believes is open, and the next request on it fails with a 502.`,
        {
          fix: 'Raise the idle timeout above the application keep-alive, or lower the keep-alive below the timeout.',
          resourceName: loadBalancer.name,
          evidence: [
            { label: 'Idle timeout', value: `${formatCount(loadBalancer.idleTimeoutSeconds)} s` },
            { label: 'App keep-alive', value: `${formatCount(state.appKeepAliveSeconds)} s` },
          ],
          docsUrl: DOCS.alb,
        },
      ),
    );
  }

  return findings;
}

function tlsMetric(state: ElbState): string {
  const listeners = state.loadBalancers.flatMap((lb) =>
    lb.listeners.filter((listener) => listener.protocol === 'HTTPS' || listener.protocol === 'TLS'),
  );
  if (listeners.length === 0) return 'TLS · no HTTPS listener';
  const withCertificates = listeners.filter((listener) => listener.certificateArn !== null).length;
  const outdated = listeners.filter((listener) => OUTDATED_TLS_POLICIES.has(listener.tlsPolicy)).length;
  const policy = listeners[0]?.tlsPolicy ?? 'unknown';
  return `TLS · ${formatCount(withCertificates)} certificate${withCertificates === 1 ? '' : 's'} · ${policy}${
    outdated > 0 ? ' (outdated)' : ''
  }`;
}

function headlineFor(state: ElbState, health: readonly TargetHealth[]): string {
  const healthy = health.filter((entry) => entry.healthy).length;
  const total = health.length;
  if (state.loadBalancers.length === 0) {
    return 'No load balancer yet: nothing can accept a request.';
  }
  if (total === 0) {
    return 'No targets registered: every listener returns 503.';
  }
  if (healthy === total) {
    return `All ${formatCount(total)} targets are healthy and receiving traffic.`;
  }
  const firstFailure = health.find((entry) => !entry.healthy);
  return `${formatCount(total - healthy)} of ${formatCount(total)} targets are unhealthy — ${
    firstFailure ? `${firstFailure.instanceName}: ${healthLabel(firstFailure.failedCondition)}` : 'partial outage'
  }.`;
}

/** Build the whole report. Never throws. */
export function evaluate(state: ElbState): SimulationResult {
  const health = state.targetGroups.flatMap((group) => evaluateGroupHealth(state, group));
  const findings: readonly Finding[] = [
    ...state.loadBalancers.flatMap((loadBalancer) => loadBalancerFindings(state, loadBalancer)),
    ...state.targetGroups.flatMap((group) =>
      groupFindings(
        state,
        group,
        health.filter((entry) => group.targets.some((target) => target.id === entry.targetId)),
      ),
    ),
    ...state.targetGroups.flatMap((group) =>
      targetFindings(
        state,
        group,
        health.filter((entry) => group.targets.some((target) => target.id === entry.targetId)),
      ),
    ),
  ];

  const totalTargets = health.length;
  const healthyTargets = health.filter((entry) => entry.healthy).length;
  const azs = [...new Set(health.map((entry) => entry.az))];
  const primaryGroup = state.targetGroups[0];
  const split = primaryGroup ? distributeTraffic(state, primaryGroup, 100) : null;

  const metrics: readonly Metric[] = [
    {
      id: 'healthy-targets',
      label: 'Healthy targets',
      value: `${formatCount(healthyTargets)}/${formatCount(totalTargets)} · ${
        totalTargets === 0 ? '0%' : formatPercent(healthyTargets / totalTargets)
      }`,
      hint: 'across every target group',
    },
    {
      id: 'az-spread',
      label: 'Availability zones',
      value: `${formatCount(azs.length)} AZ${azs.length === 1 ? '' : 's'}`,
      hint: azs.join(', ') || 'no targets',
    },
    {
      id: 'requests-per-target',
      label: 'Requests per target',
      value:
        split && split.perTarget.length > 0
          ? split.perTarget.map((entry) => formatCount(entry.requests)).join(' / ')
          : 'no targets',
      hint: split ? `${primaryGroup?.name ?? ''} · ${formatCount(split.totalRequests)} requests, cross-zone ${
        split.crossZone ? 'on' : 'off'
      }` : undefined,
    },
    {
      id: 'tls',
      label: 'TLS',
      value: tlsMetric(state),
      hint: 'listeners that terminate TLS',
    },
    {
      id: 'target-groups',
      label: 'Target groups',
      value: formatCount(state.targetGroups.length),
      hint: `${formatCount(state.loadBalancers.length)} load balancer${state.loadBalancers.length === 1 ? '' : 's'}`,
    },
  ];

  return {
    headline: headlineFor(state, health),
    findings,
    metrics,
    evaluatedAt: new Date().toISOString(),
  };
}

/** The load balancer a group is attached to, for the inspector summary. */
export function attachedLoadBalancer(state: ElbState, groupId: string) {
  return (
    state.loadBalancers.find((lb) =>
      lb.listeners.some(
        (listener) =>
          listener.defaultTargetGroupId === groupId ||
          listener.rules.some((rule) => rule.targetGroupId === groupId),
      ),
    ) ?? null
  );
}

export { findLoadBalancer };
