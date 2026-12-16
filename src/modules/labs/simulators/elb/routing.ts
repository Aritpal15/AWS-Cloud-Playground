/**
 * Listener routing and route-table resolution.
 *
 * Both are real evaluations, not labels: a request URL is matched against the
 * listener's rules in priority order, and a health check asks the target's route
 * table for the longest prefix that covers the load balancer subnet.
 */
import type { TraceResult, TraceStep } from '@simulation/types';
import { cidrCoveredBy, cidrContains, parseCidr } from '@simulation/net/ipv4';
import { findLoadBalancer, findRouteTable, findSubnet, findTargetGroup, loadBalancerForGroup, subnetsOf } from './state';
import type { ElbRoute, ElbRouteTable, ElbState, LoadBalancer, SampleRequest } from './types';

const ESCAPE_PATTERN = /[.+^${}()|[\]\\]/g;

function glob(pattern: string, value: string, caseInsensitive: boolean): boolean {
  let source = '';
  for (const character of pattern) {
    if (character === '*') source += '.*';
    else if (character === '?') source += '.';
    else source += character.replace(ESCAPE_PATTERN, '\\$&');
  }
  return new RegExp(`^${source}$`, caseInsensitive ? 'i' : '').test(value);
}

/**
 * ALB path patterns: `*` matches any run of characters and `?` exactly one.
 * `/api/*` matches `/api/users` and `/api/` but not `/apix/users`.
 */
export function matchPath(pattern: string, path: string): boolean {
  return glob(pattern, path, false);
}

/** Host conditions are case-insensitive and allow a leading `*.` wildcard. */
export function matchHost(pattern: string, host: string): boolean {
  return glob(pattern, host, true);
}

/**
 * Longest-prefix match against a route table. Returns the route that would be
 * used for traffic to `destination`, or `null` when nothing covers it.
 */
export function resolveRoute(routeTable: ElbRouteTable, destination: string): ElbRoute | null {
  const target = parseCidr(destination);
  if (!target) return null;
  let best: ElbRoute | null = null;
  let bestPrefix = -1;
  for (const route of routeTable.routes) {
    const block = parseCidr(route.destinationCidr);
    if (!block) continue;
    if (!cidrCoveredBy(target.text, block.text)) continue;
    if (block.prefix > bestPrefix) {
      best = route;
      bestPrefix = block.prefix;
    }
  }
  return best;
}

/**
 * True when a target's subnet has a usable route to the load balancer's subnet.
 * An explicit blackhole route covers the destination and silently drops the
 * packet, which is exactly how a health check fails in a real VPC.
 */
export function routeReachesLoadBalancer(
  state: ElbState,
  loadBalancer: LoadBalancer,
  targetSubnetId: string,
  targetAz: string,
): { reachable: boolean; routeTableName: string; destination: string; reason: string } {
  const subnet = findSubnet(state, targetSubnetId);
  if (!subnet) {
    return {
      reachable: false,
      routeTableName: 'unknown',
      destination: 'unknown',
      reason: 'The target subnet is not in this VPC.',
    };
  }
  const routeTable = findRouteTable(state, subnet.routeTableId);
  if (!routeTable) {
    return {
      reachable: false,
      routeTableName: subnet.routeTableId,
      destination: 'unknown',
      reason: `Route table ${subnet.routeTableId} does not exist.`,
    };
  }

  const lbSubnets = subnetsOf(state, loadBalancer.id);
  const preferred = lbSubnets.find((entry) => entry.az === targetAz) ?? lbSubnets[0];
  if (!preferred) {
    return {
      reachable: false,
      routeTableName: routeTable.name,
      destination: 'unknown',
      reason: 'The load balancer has no subnet to send the check from.',
    };
  }

  const route = resolveRoute(routeTable, preferred.cidr);
  if (!route) {
    return {
      reachable: false,
      routeTableName: routeTable.name,
      destination: preferred.cidr,
      reason: `Route table ${routeTable.name} has no route to ${preferred.cidr}.`,
    };
  }
  if (route.target === 'blackhole') {
    return {
      reachable: false,
      routeTableName: routeTable.name,
      destination: preferred.cidr,
      reason: `Route table ${routeTable.name} sends ${route.destinationCidr} to a blackhole.`,
    };
  }
  return {
    reachable: true,
    routeTableName: routeTable.name,
    destination: preferred.cidr,
    reason: `Route table ${routeTable.name} reaches ${preferred.cidr} through ${route.target === 'local' ? 'the local VPC route' : route.target}.`,
  };
}

/** Does a rule in the given security groups admit this port from the load balancer? */
export function securityGroupAllows(
  state: ElbState,
  instanceSecurityGroupIds: readonly string[],
  loadBalancer: LoadBalancer,
  port: number,
): { allowed: boolean; detail: string } {
  const lbSubnetCidrs = subnetsOf(state, loadBalancer.id).map((subnet) => subnet.cidr);
  const reasons: string[] = [];

  for (const groupId of instanceSecurityGroupIds) {
    const group = state.securityGroups.find((entry) => entry.id === groupId);
    if (!group) continue;
    for (const rule of group.inbound) {
      const portCovered =
        rule.protocol === 'all'
          ? true
          : Math.min(rule.fromPort, rule.toPort) <= port && port <= Math.max(rule.fromPort, rule.toPort);
      if (!portCovered) continue;

      const peerCovered =
        rule.sourceKind === 'security-group'
          ? loadBalancer.securityGroupIds.includes(rule.source)
          : lbSubnetCidrs.some((cidr) => cidrContains(rule.source, cidr.split('/')[0] ?? ''));
      if (peerCovered) {
        return {
          allowed: true,
          detail: `${group.name} allows ${rule.protocol.toUpperCase()} ${port} from ${rule.source}.`,
        };
      }
      reasons.push(`${group.name} allows port ${port} only from ${rule.source}.`);
    }
  }

  const detail =
    reasons.length > 0
      ? `No rule allows TCP ${port} from the load balancer (${loadBalancer.securityGroupIds.join(', ')}). ${reasons[0] ?? ''}`.trim()
      : `No security group on the target allows TCP ${port} from the load balancer (${loadBalancer.securityGroupIds.join(', ')}).`;
  return { allowed: false, detail };
}

export interface ListenerRouting {
  readonly listenerId: string;
  readonly listenerPort: number;
  readonly matchedRuleId: string | null;
  readonly targetGroupId: string;
  readonly targetGroupName: string;
  readonly trace: TraceResult;
}

/**
 * Which target group does this request land on? Rules are evaluated in
 * priority order, first match wins, and the listener's default action handles
 * everything else.
 */
export function evaluateListenerRouting(
  state: ElbState,
  loadBalancerId: string,
  request: SampleRequest,
): ListenerRouting | null {
  const loadBalancer = findLoadBalancer(state, loadBalancerId);
  if (!loadBalancer) return null;
  const listener = loadBalancer.listeners.find((entry) => entry.port === request.port) ?? null;
  if (!listener) return null;

  const steps: TraceStep[] = [];
  const push = (verdict: TraceStep['verdict'], source: string, detail: string): void => {
    steps.push({ step: steps.length + 1, verdict, source, detail });
  };

  push(
    'skip',
    `Listener ${listener.protocol}:${listener.port}`,
    `Evaluating ${listener.rules.length} rule${listener.rules.length === 1 ? '' : 's'} for ${request.host}${request.path}.`,
  );

  const rules = [...listener.rules].sort((a, b) => a.priority - b.priority);
  for (const rule of rules) {
    const matched =
      rule.kind === 'path' ? matchPath(rule.pattern, request.path) : matchHost(rule.pattern, request.host);
    const group = findTargetGroup(state, rule.targetGroupId);
    push(
      matched ? 'allow' : 'skip',
      `Rule ${rule.priority} · ${rule.kind} ${rule.pattern}`,
      matched
        ? `${request.host}${request.path} matches ${rule.kind} ${rule.pattern}, so it is forwarded to ${group?.name ?? 'a missing target group'}.`
        : `${rule.kind === 'path' ? request.path : request.host} does not match ${rule.pattern}.`,
    );
    if (matched) {
      const targetGroupId = rule.targetGroupId;
      push('allow', 'Final decision', `Priority ${rule.priority} wins; the request goes to the ${group?.name ?? targetGroupId} target group.`);
      return {
        listenerId: listener.id,
        listenerPort: listener.port,
        matchedRuleId: rule.id,
        targetGroupId,
        targetGroupName: group?.name ?? targetGroupId,
        trace: {
          outcome: 'allow',
          summary: `${request.host}${request.path} matched rule ${rule.priority} (${rule.kind} ${rule.pattern}) and is forwarded to the ${group?.name ?? targetGroupId} target group.`,
          steps,
        },
      };
    }
  }

  const defaultGroup = findTargetGroup(state, listener.defaultTargetGroupId);
  push(
    'allow',
    'Default action',
    `No rule matched, so the default action forwards to ${defaultGroup?.name ?? listener.defaultTargetGroupId}.`,
  );
  return {
    listenerId: listener.id,
    listenerPort: listener.port,
    matchedRuleId: null,
    targetGroupId: listener.defaultTargetGroupId,
    targetGroupName: defaultGroup?.name ?? listener.defaultTargetGroupId,
    trace: {
      outcome: 'allow',
      summary: `No rule matched ${request.host}${request.path}, so the listener's default action forwards to the ${defaultGroup?.name ?? listener.defaultTargetGroupId} target group.`,
      steps,
    },
  };
}

/** The load balancer that serves a target group, for the inspector. */
export function loadBalancerForTargetGroup(state: ElbState, groupId: string) {
  return loadBalancerForGroup(state, groupId);
}
