/**
 * Elastic Load Balancing operations.
 *
 * Pure reducers with the platform's real refusals: an Application Load Balancer
 * needs two availability zones, an ALB listener has to be HTTP or HTTPS, a
 * target cannot be registered twice, and the health-check and deregistration
 * numbers have to sit in the ranges AWS accepts. Every rejection explains
 * itself and leaves the state untouched.
 */
import type { OperationStatus } from '@simulation/types';
import { createId } from '@lib/ids';
import { validateResourceName } from '@lib/ids';
import { clampNumber } from '@lib/validation';
import { findInstance, findLoadBalancer, findSubnet, findTargetGroup } from './state';
import type {
  ElbListener,
  ElbListenerRule,
  ElbSecurityGroup,
  ElbState,
  LbType,
  LoadBalancer,
  LoadBalancerProtocol,
  ElbTargetGroup,
  RegisteredTarget,
} from './types';

export interface OperationDraft {
  readonly label: string;
  readonly status: OperationStatus;
  readonly detail?: string;
}

export interface OperationResult {
  readonly state: ElbState;
  readonly ok: boolean;
  readonly record: OperationDraft;
  readonly problems: readonly string[];
  readonly confirmRequired: boolean;
}

function applied(state: ElbState, label: string, detail?: string): OperationResult {
  return {
    state,
    ok: true,
    record: detail ? { label, status: 'applied', detail } : { label, status: 'applied' },
    problems: [],
    confirmRequired: false,
  };
}

function rejected(
  state: ElbState,
  label: string,
  problems: readonly string[],
  status: OperationStatus = 'rejected',
): OperationResult {
  return {
    state,
    ok: false,
    record: { label, status, detail: problems[0] ?? 'The change was rejected' },
    problems,
    confirmRequired: false,
  };
}

function distinctAzs(state: ElbState, subnetIds: readonly string[]): readonly string[] {
  const azs = subnetIds
    .map((id) => findSubnet(state, id)?.az)
    .filter((az): az is string => typeof az === 'string');
  return [...new Set(azs)];
}

function replaceLoadBalancer(state: ElbState, next: LoadBalancer): ElbState {
  return { ...state, loadBalancers: state.loadBalancers.map((lb) => (lb.id === next.id ? next : lb)) };
}

function replaceTargetGroup(state: ElbState, next: ElbTargetGroup): ElbState {
  return { ...state, targetGroups: state.targetGroups.map((group) => (group.id === next.id ? next : group)) };
}

function replaceListener(state: ElbState, lbId: string, listenerId: string, next: ElbListener): ElbState | null {
  const lb = findLoadBalancer(state, lbId);
  if (!lb) return null;
  return replaceLoadBalancer(state, {
    ...lb,
    listeners: lb.listeners.map((listener) => (listener.id === listenerId ? next : listener)),
  });
}

/* -------------------------------------------------------------------------- */
/* Load balancers                                                              */
/* -------------------------------------------------------------------------- */

export function createLoadBalancer(
  state: ElbState,
  input: {
    readonly name: string;
    readonly type: LbType;
    readonly scheme: LoadBalancer['scheme'];
    readonly subnetIds: readonly string[];
  },
): OperationResult {
  const label = `Created load balancer ${input.name.trim()}`;
  const validity = validateResourceName(input.name.trim());
  if (!validity.ok) return rejected(state, label, [validity.reason]);
  if (state.loadBalancers.some((lb) => lb.name.toLowerCase() === input.name.trim().toLowerCase())) {
    return rejected(state, label, [`A load balancer named ${input.name.trim()} already exists`]);
  }
  if (input.subnetIds.length === 0) {
    return rejected(state, label, ['A load balancer needs at least one subnet']);
  }
  const unknown = input.subnetIds.filter((id) => findSubnet(state, id) === null);
  if (unknown.length > 0) {
    return rejected(state, label, [`Unknown subnet ${unknown[0] ?? ''}`]);
  }
  const azs = distinctAzs(state, input.subnetIds);
  if (input.type === 'application' && azs.length < 2) {
    return rejected(state, label, [
      `An Application Load Balancer needs subnets in at least two availability zones; this one has ${azs.length} (${azs.join(', ') || 'none'}). Add a subnet in another AZ.`,
    ]);
  }

  const loadBalancer: LoadBalancer = {
    id: createId('lb'),
    name: input.name.trim(),
    type: input.type,
    scheme: input.scheme,
    subnetIds: input.subnetIds,
    securityGroupIds: state.securityGroups[0] ? [state.securityGroups[0].id] : [],
    listeners: [],
    crossZoneEnabled: true,
    idleTimeoutSeconds: input.type === 'network' ? 350 : 60,
  };
  return applied({ ...state, loadBalancers: [...state.loadBalancers, loadBalancer] }, label, `${azs.length} AZs`);
}

export function updateLoadBalancer(
  state: ElbState,
  lbId: string,
  patch: Partial<Pick<LoadBalancer, 'scheme' | 'subnetIds' | 'crossZoneEnabled' | 'idleTimeoutSeconds' | 'type'>>,
): OperationResult {
  const lb = findLoadBalancer(state, lbId);
  if (!lb) return rejected(state, 'Updated load balancer', ['That load balancer no longer exists']);
  const label = `Updated load balancer ${lb.name}`;

  if (patch.subnetIds) {
    if (patch.subnetIds.length === 0) {
      return rejected(state, label, ['A load balancer needs at least one subnet']);
    }
    const azs = distinctAzs(state, patch.subnetIds);
    const type = patch.type ?? lb.type;
    if (type === 'application' && azs.length < 2) {
      return rejected(state, label, [
        `An Application Load Balancer needs subnets in at least two availability zones; this change leaves ${azs.length} (${azs.join(', ') || 'none'}).`,
      ]);
    }
  }
  if (patch.idleTimeoutSeconds !== undefined) {
    if (!Number.isFinite(patch.idleTimeoutSeconds) || patch.idleTimeoutSeconds < 1 || patch.idleTimeoutSeconds > 4000) {
      return rejected(state, label, ['The idle timeout must be between 1 and 4,000 seconds']);
    }
  }
  if (patch.type === 'application' && lb.listeners.some((listener) => listener.protocol !== 'HTTP' && listener.protocol !== 'HTTPS')) {
    return rejected(state, label, [
      'An Application Load Balancer accepts HTTP and HTTPS listeners only. Delete the TCP listener first.',
    ]);
  }

  return applied(replaceLoadBalancer(state, { ...lb, ...patch }), label);
}

export function setLoadBalancerSecurityGroups(
  state: ElbState,
  lbId: string,
  securityGroupIds: readonly string[],
): OperationResult {
  const lb = findLoadBalancer(state, lbId);
  if (!lb) return rejected(state, 'Updated load balancer security groups', ['That load balancer no longer exists']);
  if (securityGroupIds.length === 0) {
    return rejected(state, 'Updated load balancer security groups', [
      'A load balancer needs at least one security group to receive traffic',
    ]);
  }
  return applied(
    replaceLoadBalancer(state, { ...lb, securityGroupIds }),
    `Updated security groups on ${lb.name}`,
    securityGroupIds.join(', '),
  );
}

/* -------------------------------------------------------------------------- */
/* Listeners and rules                                                         */
/* -------------------------------------------------------------------------- */

export function addListener(
  state: ElbState,
  lbId: string,
  input: { readonly protocol: LoadBalancerProtocol; readonly port: number; readonly targetGroupId?: string },
): OperationResult {
  const lb = findLoadBalancer(state, lbId);
  if (!lb) return rejected(state, 'Added listener', ['That load balancer no longer exists']);
  const label = `Added ${input.protocol} listener on port ${input.port}`;

  if (!Number.isInteger(input.port) || input.port < 1 || input.port > 65_535) {
    return rejected(state, label, ['A port must be between 1 and 65,535']);
  }
  if (lb.listeners.some((listener) => listener.port === input.port)) {
    return rejected(state, label, [`${lb.name} already has a listener on port ${input.port}`]);
  }
  if (lb.type === 'application' && input.protocol !== 'HTTP' && input.protocol !== 'HTTPS') {
    return rejected(state, label, [
      `An Application Load Balancer accepts HTTP or HTTPS listeners only; ${input.protocol} belongs on a Network Load Balancer.`,
    ]);
  }
  const defaultGroup = input.targetGroupId ?? state.targetGroups[0]?.id;
  if (!defaultGroup) {
    return rejected(state, label, ['Create a target group first: a listener needs a default action']);
  }

  const listener: ElbListener = {
    id: createId('listener'),
    protocol: input.protocol,
    port: input.port,
    certificateArn: null,
    tlsPolicy: 'ELBSecurityPolicy-TLS13-1-2-2021-06',
    defaultTargetGroupId: defaultGroup,
    rules: [],
  };
  return applied(replaceLoadBalancer(state, { ...lb, listeners: [...lb.listeners, listener] }), label);
}

export function updateListener(
  state: ElbState,
  lbId: string,
  listenerId: string,
  patch: Partial<Pick<ElbListener, 'protocol' | 'port' | 'certificateArn' | 'tlsPolicy' | 'defaultTargetGroupId'>>,
): OperationResult {
  const lb = findLoadBalancer(state, lbId);
  if (!lb) return rejected(state, 'Updated listener', ['That load balancer no longer exists']);
  const listener = lb.listeners.find((entry) => entry.id === listenerId);
  if (!listener) return rejected(state, 'Updated listener', ['That listener no longer exists']);
  const label = `Updated ${listener.protocol}:${listener.port} listener`;
  const protocol = patch.protocol ?? listener.protocol;

  if (lb.type === 'application' && protocol !== 'HTTP' && protocol !== 'HTTPS') {
    return rejected(state, label, [
      `An Application Load Balancer accepts HTTP or HTTPS listeners only; ${protocol} belongs on a Network Load Balancer.`,
    ]);
  }
  if (patch.port !== undefined && lb.listeners.some((entry) => entry.id !== listenerId && entry.port === patch.port)) {
    return rejected(state, label, [`${lb.name} already has a listener on port ${patch.port}`]);
  }

  const next = replaceListener(state, lbId, listenerId, { ...listener, ...patch });
  if (!next) return rejected(state, label, ['That listener no longer exists']);
  return applied(next, label);
}

export function removeListener(state: ElbState, lbId: string, listenerId: string): OperationResult {
  const lb = findLoadBalancer(state, lbId);
  if (!lb) return rejected(state, 'Deleted listener', ['That load balancer no longer exists']);
  const listener = lb.listeners.find((entry) => entry.id === listenerId);
  if (!listener) return rejected(state, 'Deleted listener', ['That listener no longer exists']);
  return applied(
    replaceLoadBalancer(state, { ...lb, listeners: lb.listeners.filter((entry) => entry.id !== listenerId) }),
    `Deleted ${listener.protocol}:${listener.port} listener`,
  );
}

export function addListenerRule(
  state: ElbState,
  lbId: string,
  listenerId: string,
  input: { readonly kind: 'path' | 'host'; readonly pattern: string; readonly targetGroupId: string },
): OperationResult {
  const lb = findLoadBalancer(state, lbId);
  if (!lb) return rejected(state, 'Added listener rule', ['That load balancer no longer exists']);
  const listener = lb.listeners.find((entry) => entry.id === listenerId);
  if (!listener) return rejected(state, 'Added listener rule', ['That listener no longer exists']);
  const label = `Added ${input.kind} rule ${input.pattern}`;

  if (input.pattern.trim().length === 0) {
    return rejected(state, label, [`A ${input.kind} pattern is required`]);
  }
  if (!findTargetGroup(state, input.targetGroupId)) {
    return rejected(state, label, ['That target group no longer exists']);
  }
  if (listener.rules.length >= 50) {
    return rejected(state, label, ['A listener accepts at most 50 rules']);
  }
  const priority = listener.rules.reduce((highest, rule) => Math.max(highest, rule.priority), 0) + 10;
  const rule: ElbListenerRule = {
    id: createId('rule'),
    priority,
    kind: input.kind,
    pattern: input.pattern.trim(),
    targetGroupId: input.targetGroupId,
  };
  const next = replaceListener(state, lbId, listenerId, { ...listener, rules: [...listener.rules, rule] });
  if (!next) return rejected(state, label, ['That listener no longer exists']);
  return applied(next, label, `priority ${priority}`);
}

export function updateListenerRule(
  state: ElbState,
  lbId: string,
  listenerId: string,
  ruleId: string,
  patch: Partial<Pick<ElbListenerRule, 'pattern' | 'kind' | 'targetGroupId' | 'priority'>>,
): OperationResult {
  const lb = findLoadBalancer(state, lbId);
  if (!lb) return rejected(state, 'Updated listener rule', ['That load balancer no longer exists']);
  const listener = lb.listeners.find((entry) => entry.id === listenerId);
  if (!listener) return rejected(state, 'Updated listener rule', ['That listener no longer exists']);
  const rule = listener.rules.find((entry) => entry.id === ruleId);
  if (!rule) return rejected(state, 'Updated listener rule', ['That listener rule no longer exists']);
  if (patch.pattern !== undefined && patch.pattern.trim().length === 0) {
    return rejected(state, 'Updated listener rule', ['A pattern is required']);
  }
  if (patch.priority !== undefined && listener.rules.some((entry) => entry.id !== ruleId && entry.priority === patch.priority)) {
    return rejected(state, 'Updated listener rule', [`Priority ${patch.priority} is already used on this listener`]);
  }
  const next = replaceListener(state, lbId, listenerId, {
    ...listener,
    rules: listener.rules.map((entry) => (entry.id === ruleId ? { ...entry, ...patch } : entry)),
  });
  if (!next) return rejected(state, 'Updated listener rule', ['That listener no longer exists']);
  return applied(next, `Updated ${rule.kind} rule ${rule.pattern}`);
}

export function removeListenerRule(
  state: ElbState,
  lbId: string,
  listenerId: string,
  ruleId: string,
): OperationResult {
  const lb = findLoadBalancer(state, lbId);
  if (!lb) return rejected(state, 'Deleted listener rule', ['That load balancer no longer exists']);
  const listener = lb.listeners.find((entry) => entry.id === listenerId);
  if (!listener) return rejected(state, 'Deleted listener rule', ['That listener no longer exists']);
  const rule = listener.rules.find((entry) => entry.id === ruleId);
  if (!rule) return rejected(state, 'Deleted listener rule', ['That listener rule no longer exists']);
  const next = replaceListener(state, lbId, listenerId, {
    ...listener,
    rules: listener.rules.filter((entry) => entry.id !== ruleId),
  });
  if (!next) return rejected(state, 'Deleted listener rule', ['That listener no longer exists']);
  return applied(next, `Deleted ${rule.kind} rule ${rule.pattern}`);
}

/* -------------------------------------------------------------------------- */
/* Target groups                                                               */
/* -------------------------------------------------------------------------- */

export function updateTargetGroup(
  state: ElbState,
  groupId: string,
  patch: Partial<Pick<ElbTargetGroup, 'deregistrationDelaySeconds' | 'slowDraining' | 'protocol' | 'port'>>,
): OperationResult {
  const group = findTargetGroup(state, groupId);
  if (!group) return rejected(state, 'Updated target group', ['That target group no longer exists']);
  const label = `Updated target group ${group.name}`;

  if (patch.deregistrationDelaySeconds !== undefined) {
    const delay = patch.deregistrationDelaySeconds;
    if (!Number.isInteger(delay) || delay < 0 || delay > 3600) {
      return rejected(state, label, ['The deregistration delay must be between 0 and 3,600 seconds']);
    }
  }
  if (patch.port !== undefined && (!Number.isInteger(patch.port) || patch.port < 1 || patch.port > 65_535)) {
    return rejected(state, label, ['A port must be between 1 and 65,535']);
  }
  return applied(replaceTargetGroup(state, { ...group, ...patch }), label);
}

export function updateHealthCheck(
  state: ElbState,
  groupId: string,
  patch: Partial<ElbTargetGroup['healthCheck']>,
): OperationResult {
  const group = findTargetGroup(state, groupId);
  if (!group) return rejected(state, 'Updated health check', ['That target group no longer exists']);
  const label = `Updated health check for ${group.name}`;
  const next = { ...group.healthCheck, ...patch };

  if (!Number.isInteger(next.healthyThresholdCount) || next.healthyThresholdCount < 2 || next.healthyThresholdCount > 10) {
    return rejected(state, label, ['The healthy threshold must be between 2 and 10 successful checks']);
  }
  if (!Number.isInteger(next.unhealthyThresholdCount) || next.unhealthyThresholdCount < 2 || next.unhealthyThresholdCount > 10) {
    return rejected(state, label, ['The unhealthy threshold must be between 2 and 10 failed checks']);
  }
  if (!Number.isInteger(next.intervalSeconds) || next.intervalSeconds < 5 || next.intervalSeconds > 300) {
    return rejected(state, label, ['The interval must be between 5 and 300 seconds']);
  }
  if (!Number.isInteger(next.timeoutSeconds) || next.timeoutSeconds < 2 || next.timeoutSeconds > 120) {
    return rejected(state, label, ['The timeout must be between 2 and 120 seconds']);
  }
  if (next.timeoutSeconds >= next.intervalSeconds) {
    return rejected(state, label, ['The timeout must be shorter than the interval, or every check overlaps the next']);
  }
  if (!/^\d{3}(-\d{3})?(,\d{3}(-\d{3})?)*$/.test(next.successCodes.replace(/\s/g, ''))) {
    return rejected(state, label, ['Success codes must look like 200, 200-299 or a comma-separated list']);
  }
  if (next.path.trim().length === 0 || !next.path.trim().startsWith('/')) {
    return rejected(state, label, ['The health-check path must start with /']);
  }
  if (!Number.isInteger(next.port) || next.port < 1 || next.port > 65_535) {
    return rejected(state, label, ['A port must be between 1 and 65,535']);
  }

  return applied(replaceTargetGroup(state, { ...group, healthCheck: next }), label);
}

export function registerTarget(
  state: ElbState,
  groupId: string,
  input: { readonly instanceId: string; readonly port: number; readonly respondsWith: number },
): OperationResult {
  const group = findTargetGroup(state, groupId);
  if (!group) return rejected(state, 'Registered target', ['That target group no longer exists']);
  const instance = findInstance(state, input.instanceId);
  if (!instance) return rejected(state, 'Registered target', ['That instance no longer exists']);
  const label = `Registered ${instance.name} in ${group.name}`;

  if (group.targets.some((target) => target.instanceId === input.instanceId && target.port === input.port)) {
    return rejected(state, label, [`${instance.name} is already registered on port ${input.port}`]);
  }
  if (!Number.isInteger(input.port) || input.port < 1 || input.port > 65_535) {
    return rejected(state, label, ['A port must be between 1 and 65,535']);
  }
  if (!Number.isInteger(input.respondsWith) || input.respondsWith < 100 || input.respondsWith > 599) {
    return rejected(state, label, ['The simulated status code must be between 100 and 599']);
  }
  return applied(
    replaceTargetGroup(state, {
      ...group,
      targets: [
        ...group.targets,
        {
          id: createId('target'),
          instanceId: input.instanceId,
          port: input.port,
          respondsWith: input.respondsWith,
        },
      ],
    }),
    label,
  );
}

export function updateTarget(
  state: ElbState,
  groupId: string,
  targetId: string,
  patch: Partial<Pick<RegisteredTarget, 'respondsWith' | 'port'>>,
): OperationResult {
  const group = findTargetGroup(state, groupId);
  if (!group) return rejected(state, 'Updated target', ['That target group no longer exists']);
  const target = group.targets.find((entry) => entry.id === targetId);
  if (!target) return rejected(state, 'Updated target', ['That target is no longer registered']);
  const instance = findInstance(state, target.instanceId);
  if (patch.respondsWith !== undefined && (!Number.isInteger(patch.respondsWith) || patch.respondsWith < 100 || patch.respondsWith > 599)) {
    return rejected(state, 'Updated target', ['The simulated status code must be between 100 and 599']);
  }
  if (patch.port !== undefined && (!Number.isInteger(patch.port) || patch.port < 1 || patch.port > 65_535)) {
    return rejected(state, 'Updated target', ['A port must be between 1 and 65,535']);
  }
  return applied(
    replaceTargetGroup(state, {
      ...group,
      targets: group.targets.map((entry) => (entry.id === targetId ? { ...entry, ...patch } : entry)),
    }),
    `Updated ${instance?.name ?? targetId} in ${group.name}`,
    patch.respondsWith === undefined ? undefined : `answers ${patch.respondsWith}`,
  );
}

export function deregisterTarget(state: ElbState, groupId: string, targetId: string): OperationResult {
  const group = findTargetGroup(state, groupId);
  if (!group) return rejected(state, 'Deregistered target', ['That target group no longer exists']);
  const target = group.targets.find((entry) => entry.id === targetId);
  if (!target) return rejected(state, 'Deregistered target', ['That target is no longer registered']);
  const instance = findInstance(state, target.instanceId);
  return applied(
    replaceTargetGroup(state, { ...group, targets: group.targets.filter((entry) => entry.id !== targetId) }),
    `Deregistered ${instance?.name ?? targetId} from ${group.name}`,
  );
}

/* -------------------------------------------------------------------------- */
/* Instances, subnets and security groups                                      */
/* -------------------------------------------------------------------------- */

export function updateInstance(
  state: ElbState,
  instanceId: string,
  patch: { readonly running?: boolean; readonly securityGroupIds?: readonly string[]; readonly subnetId?: string },
): OperationResult {
  const instance = findInstance(state, instanceId);
  if (!instance) return rejected(state, 'Updated instance', ['That instance no longer exists']);
  const subnet = patch.subnetId ? findSubnet(state, patch.subnetId) : null;
  if (patch.subnetId && !subnet) return rejected(state, 'Updated instance', ['That subnet no longer exists']);
  const next = {
    ...instance,
    ...patch,
    ...(subnet ? { az: subnet.az } : {}),
  };
  return applied(
    { ...state, instances: state.instances.map((entry) => (entry.id === instanceId ? next : entry)) },
    `Updated ${instance.name}`,
    [
      patch.running === undefined ? null : `running ${patch.running ? 'yes' : 'no'}`,
      subnet ? `subnet ${subnet.name}` : null,
      patch.securityGroupIds ? `security groups ${patch.securityGroupIds.join(', ')}` : null,
    ]
      .filter((part): part is string => part !== null)
      .join(', ') || undefined,
  );
}

export function setSubnetRouteTable(state: ElbState, subnetId: string, routeTableId: string): OperationResult {
  const subnet = findSubnet(state, subnetId);
  if (!subnet) return rejected(state, 'Changed subnet route table', ['That subnet no longer exists']);
  if (!state.routeTables.some((table) => table.id === routeTableId)) {
    return rejected(state, 'Changed subnet route table', ['That route table no longer exists']);
  }
  return applied(
    {
      ...state,
      subnets: state.subnets.map((entry) => (entry.id === subnetId ? { ...entry, routeTableId } : entry)),
    },
    `Changed the route table of ${subnet.name}`,
    routeTableId,
  );
}

export function updateSecurityGroup(
  state: ElbState,
  securityGroupId: string,
  inbound: ElbSecurityGroup['inbound'],
): OperationResult {
  if (!state.securityGroups.some((group) => group.id === securityGroupId)) {
    return rejected(state, 'Updated security group', ['That security group no longer exists']);
  }
  return applied(
    {
      ...state,
      securityGroups: state.securityGroups.map((group) =>
        group.id === securityGroupId ? { ...group, inbound } : group,
      ),
    },
    'Updated security group rules',
  );
}

/** Add or remove the inbound rule that lets the load balancer run its health check. */
export function toggleHealthCheckAccess(
  state: ElbState,
  securityGroupId: string,
  loadBalancerId: string,
  port: number,
): OperationResult {
  const group = state.securityGroups.find((entry) => entry.id === securityGroupId);
  const loadBalancer = findLoadBalancer(state, loadBalancerId);
  if (!group) return rejected(state, 'Updated security group', ['That security group no longer exists']);
  if (!loadBalancer) return rejected(state, 'Updated security group', ['That load balancer no longer exists']);
  const loadBalancerGroup = loadBalancer.securityGroupIds[0] ?? '';

  const existing = group.inbound.find(
    (rule) =>
      rule.sourceKind === 'security-group' &&
      rule.source === loadBalancerGroup &&
      rule.fromPort <= port &&
      port <= rule.toPort,
  );
  const inbound = existing
    ? group.inbound.filter((rule) => rule.id !== existing.id)
    : [
        ...group.inbound,
        {
          id: createId('sg-rule'),
          protocol: 'tcp' as const,
          fromPort: clampNumber(port, 1, 65_535),
          toPort: clampNumber(port, 1, 65_535),
          sourceKind: 'security-group' as const,
          source: loadBalancerGroup,
        },
      ];
  return applied(
    {
      ...state,
      securityGroups: state.securityGroups.map((entry) =>
        entry.id === securityGroupId ? { ...entry, inbound } : entry,
      ),
    },
    existing
      ? `${group.name} no longer allows TCP ${port} from the load balancer`
      : `${group.name} now allows TCP ${port} from the load balancer`,
  );
}

export function setSampleRequest(
  state: ElbState,
  patch: Partial<ElbState['sampleRequest']>,
): OperationResult {
  const next = { ...state.sampleRequest, ...patch };
  const label = 'Changed the sample request';
  if (patch.host !== undefined && patch.host.trim().length === 0) {
    return rejected(state, label, ['A host name is required, for example app.example.com']);
  }
  if (patch.path !== undefined && !patch.path.trim().startsWith('/')) {
    return rejected(state, label, ['The path must start with /']);
  }
  if (patch.port !== undefined && (!Number.isInteger(patch.port) || patch.port < 1 || patch.port > 65_535)) {
    return rejected(state, label, ['A port must be between 1 and 65,535']);
  }
  return applied({ ...state, sampleRequest: next }, label, `${next.host}:${next.port}${next.path}`);
}

export function setAppKeepAlive(state: ElbState, seconds: number): OperationResult {
  if (!Number.isInteger(seconds) || seconds < 1 || seconds > 4000) {
    return rejected(state, 'Changed the application keep-alive', [
      'The keep-alive must be between 1 and 4,000 seconds',
    ]);
  }
  return applied({ ...state, appKeepAliveSeconds: seconds }, 'Changed the application keep-alive', `${seconds} s`);
}

