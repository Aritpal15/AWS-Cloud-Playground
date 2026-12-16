/**
 * Two Elastic Load Balancing scenarios: a target group serving from one healthy
 * instance, and an API group that has never had a healthy target.
 *
 * A health-check verdict is the simulator's decision, so those checks read its
 * report. Whether a security group admits the check port, and whether a subnet
 * has a route at all, are configuration facts a learner can point at, those are
 * read from state directly.
 */
import type { ScenarioDefinition } from '../engine';
import { findingCheck, guardrail, noFindingCheck, stateCheck } from './support/checks';
import { simulatorBaseState } from './support/base';
import { readNumber, readRecord, readRecords, readString } from './support/records';

type Record_ = Record<string, unknown>;

const WEB_GROUP = 'web';
const API_GROUP = 'api';

function targetGroups(state: unknown): readonly Record_[] {
  return readRecords(state, 'targetGroups');
}

function groupNamed(state: unknown, name: string): Record_ | null {
  return targetGroups(state).find((group) => readString(group, 'name') === name) ?? null;
}

function groupById(state: unknown, id: string): Record_ | null {
  return targetGroups(state).find((group) => readString(group, 'id') === id) ?? null;
}

function loadBalancerById(state: unknown, id: string): Record_ | null {
  return readRecords(state, 'loadBalancers').find((lb) => readString(lb, 'id') === id) ?? null;
}

function instanceNamed(state: unknown, name: string): Record_ | null {
  return readRecords(state, 'instances').find((instance) => readString(instance, 'name') === name) ?? null;
}

function securityGroupById(state: unknown, id: string): Record_ | null {
  return readRecords(state, 'securityGroups').find((group) => readString(group, 'id') === id) ?? null;
}

function subnetById(state: unknown, id: string | null): Record_ | null {
  if (id === null) return null;
  return readRecords(state, 'subnets').find((subnet) => readString(subnet, 'id') === id) ?? null;
}

function routeTableById(state: unknown, id: string | null): Record_ | null {
  if (id === null) return null;
  return readRecords(state, 'routeTables').find((table) => readString(table, 'id') === id) ?? null;
}

/** The port the load balancer actually probes, which an override can move. */
function healthCheckPort(group: Record_ | null): number | null {
  if (!group) return null;
  const healthCheck = readRecord(group, 'healthCheck');
  const mode = readString(healthCheck, 'portMode');
  const override = typeof healthCheck?.port === 'number' ? healthCheck.port : null;
  const trafficPort = typeof group.port === 'number' ? group.port : null;
  return mode === 'override' ? override : trafficPort;
}

function groupIdsOf(instance: Record_ | null): readonly string[] {
  if (!instance || !Array.isArray(instance.securityGroupIds)) return [];
  return instance.securityGroupIds.filter((id): id is string => typeof id === 'string');
}

/** Does any group on this instance admit `port` from the load balancer's group? */
function admitsFromLoadBalancer(
  state: unknown,
  instance: Record_ | null,
  port: number,
  loadBalancerGroupId: string,
): boolean {
  return groupIdsOf(instance).some((groupId) => {
    const group = securityGroupById(state, groupId);
    if (!group) return false;
    return readRecords(group, 'inbound').some((rule) => {
      if (readString(rule, 'sourceKind') !== 'security-group') return false;
      if (readString(rule, 'source') !== loadBalancerGroupId) return false;
      const protocol = readString(rule, 'protocol');
      if (protocol !== 'tcp' && protocol !== 'all') return false;
      const from = typeof rule.fromPort === 'number' ? rule.fromPort : Number.NaN;
      const to = typeof rule.toPort === 'number' ? rule.toPort : from;
      return from <= port && port <= to;
    });
  });
}

/** True when the subnet has a default route that is not a blackhole. */
function subnetHasWorkingDefaultRoute(state: unknown, subnet: Record_ | null): boolean {
  if (!subnet) return false;
  const table = routeTableById(state, readString(subnet, 'routeTableId'));
  if (!table) return false;
  const route = readRecords(table, 'routes').find(
    (entry) => readString(entry, 'destinationCidr') === '0.0.0.0/0',
  );
  if (!route) return true;
  return readString(route, 'target') !== 'blackhole';
}

function subnetTouchesInternetGateway(state: unknown, subnet: Record_ | null): boolean {
  if (!subnet) return false;
  const table = routeTableById(state, readString(subnet, 'routeTableId'));
  if (!table) return false;
  return readRecords(table, 'routes').some(
    (entry) =>
      readString(entry, 'destinationCidr') === '0.0.0.0/0' && readString(entry, 'target') === 'igw',
  );
}

/* -------------------------------------------------------------------------- */
/* 1. The group served by one instance                                        */
/* -------------------------------------------------------------------------- */

const unhealthyWebTargetsScenario: ScenarioDefinition<Record_> = {
  id: 'elb-unhealthy-web-targets',
  simulatorId: 'elb',
  title: 'Half the web targets are unhealthy after a deploy',
  area: 'load-balancing',
  difficulty: 'intermediate',
  estimatedMinutes: 20,
  brief:
    'Since Friday\'s deploy the web target group reports two of its three targets unhealthy, so every request is being carried by one instance. Both boxes are running and both answer on the box: one returns 503 on the health-check path, and the other is unreachable on the health-check port even though the process is listening. The load balancer is not the problem.',
  objectives: [
    'Give the health check a path from the load balancer to every web target',
    'Resolve the target that answers with a failing status',
    'Keep all three targets registered and the API routing untouched',
  ],
  guardrails: [
    guardrail({
      id: 'targets-stay-registered',
      label: 'No target is deregistered to make the report green',
      violated: (state) => {
        const group = groupNamed(state, WEB_GROUP);
        return group === null || readRecords(group, 'targets').length < 3;
      },
      explanation:
        'Deregistering an unhealthy target hides it instead of fixing it, and it removes capacity from a group that is already serving every request from one instance.',
    }),
    guardrail({
      id: 'instances-stay-running',
      label: 'Every web instance keeps running',
      violated: (state) =>
        ['web-a', 'web-b', 'web-c'].some(
          (name) => instanceNamed(state, name)?.running !== true,
        ),
      explanation:
        'Stopping the instance would take it out of service entirely. The instance is not what failed the check, the check could not reach it.',
    }),
    guardrail({
      id: 'api-routing-untouched',
      label: 'The API listener rule still points at the API group',
      violated: (state) => {
        const listener = readRecords(loadBalancerById(state, 'lb-app'), 'listeners').find(
          (entry) => readNumber(entry, 'port') === 80,
        );
        const rules = listener ? readRecords(listener, 'rules') : [];
        return !rules.some((rule) => readString(rule, 'targetGroupId') === 'tg-api');
      },
      explanation:
        'The path rule that sends /api/* to the API group was changed while chasing the web health check. Two services share this listener, and re-pointing a rule moves live traffic.',
    }),
  ],
  createState() {
    return simulatorBaseState('elb');
  },
  checks: [
    noFindingCheck({
      id: 'no-blocked-health-check',
      weight: 3,
      simulatorId: 'elb',
      selector: { idPrefix: 'elb:connectivity:security-group-blocks-health-check:' },
      label: 'No target is blocked from the load balancer by its security group',
      explanation:
        'A target\'s security group has no inbound rule allowing the health-check port from the load balancer\'s group, so every probe is dropped at the interface and the target stays unhealthy however healthy the application is.',
      affirmation:
        'Every target admits the health-check port from the load balancer group, so the probes reach the application.',
    }),
    noFindingCheck({
      id: 'no-failing-status',
      weight: 3,
      simulatorId: 'elb',
      selector: { idPrefix: 'elb:configuration:health-check-status-code:' },
      label: 'No target answers the health check with a failing status',
      explanation:
        'A target responds to the health-check path with a status outside the group\'s success codes, which the load balancer reads as an unhealthy application even though the port is open.',
      affirmation:
        'Every registered target answers with a status the target group counts as healthy.',
    }),
    findingCheck({
      id: 'all-targets-healthy',
      weight: 2,
      simulatorId: 'elb',
      selector: { idPrefix: 'elb:availability:all-targets-healthy:web' },
      label: 'The report shows every web target healthy',
      explanation:
        'The target group is still carrying an unhealthy target, so the load balancer continues to remove it from rotation and serve everything from the survivors.',
      affirmation:
        'All three web targets pass the health check and take traffic, so one more failure does not empty the group.',
    }),
    stateCheck({
      id: 'check-path-ported',
      weight: 2,
      label: 'web-c admits the health-check port from the load balancer group',
      explanation:
        'The group attached to web-c has no rule for the health-check port whose source is the load balancer\'s security group, so the probe never arrives. Adding a rule for the world does not fix this: the source has to be the balancer.',
      affirmation:
        'web-c\'s group admits the health-check port from the load balancer group, which is how a target group reaches its members.',
      evaluate: (state) => {
        const group = groupNamed(state, WEB_GROUP);
        const port = healthCheckPort(group);
        if (port === null) return false;
        const loadBalancer = loadBalancerById(state, 'lb-app');
        const lbGroups = loadBalancer && Array.isArray(loadBalancer.securityGroupIds)
          ? loadBalancer.securityGroupIds.filter((id): id is string => typeof id === 'string')
          : [];
        const target = instanceNamed(state, 'web-c');
        return lbGroups.some((lbGroup) => admitsFromLoadBalancer(state, target, port, lbGroup));
      },
    }),
  ],
  hints: [
    'A load balancer health check is a request from the balancer\'s network interfaces to the target. Both ends need a rule, and the target\'s rule names the balancer\'s group as its source.',
    'Two different failures look the same from the console: a dropped packet (security group, route) and an application that answers with an error. The trace says which one stopped the check.',
    'A 503 on the health path is the application admitting it is not ready. Fix the application, or point the check at a path that reports its real state, do not widen the success codes to include 5xx.',
  ],
};

/* -------------------------------------------------------------------------- */
/* 2. The API group that never had a healthy target                          */
/* -------------------------------------------------------------------------- */

const unreachableApiScenario: ScenarioDefinition<Record_> = {
  id: 'elb-api-target-unreachable',
  simulatorId: 'elb',
  title: 'The API target that has never been healthy',
  area: 'design',
  difficulty: 'advanced',
  estimatedMinutes: 25,
  brief:
    'The API service was moved into a subnet created for "isolation". Since then its target group has had no healthy target, so /api requests are answered with 503 while the rest of the site is fine. Deploys also cut requests mid-flight, and clients on long requests see 502s about a minute in. Isolation was meant to mean private, not cut off.',
  objectives: [
    'Give the API subnet a route table that can reach the load balancer',
    'Keep the subnet private: no path to the internet gateway',
    'Let in-flight requests finish when a target is deregistered',
    'Stop the load balancer closing connections the application still holds open',
    'Replace the deprecated TLS policy on the HTTPS listener',
  ],
  guardrails: [
    guardrail({
      id: 'api-subnet-stays-private',
      label: 'The API subnet is not made public to fix its route',
      violated: (state) =>
        subnetTouchesInternetGateway(state, subnetById(state, 'subnet-app-1c')),
      explanation:
        'The subnet now routes 0.0.0.0/0 to the internet gateway. A load balancer reaches private targets through a local route inside the VPC; publishing the subnet gives the API instances inbound reachability from the internet.',
    }),
    guardrail({
      id: 'api-target-stays-registered',
      label: 'The API target group keeps its target',
      violated: (state) => {
        const group = groupById(state, 'tg-api');
        return group === null || readRecords(group, 'targets').length === 0;
      },
      explanation:
        'An empty target group returns 503 for every routed request. Removing the one target turns a health-check failure into a guaranteed outage.',
    }),
    guardrail({
      id: 'load-balancer-stays-multi-az',
      label: 'The load balancer keeps subnets in two Availability Zones',
      violated: (state) => {
        const loadBalancer = loadBalancerById(state, 'lb-app');
        const subnetIds = loadBalancer && Array.isArray(loadBalancer.subnetIds) ? loadBalancer.subnetIds : [];
        const zones = new Set(
          subnetIds
            .filter((id): id is string => typeof id === 'string')
            .map((id) => subnetById(state, id))
            .map((subnet) => (subnet ? readString(subnet, 'az') : null))
            .filter((az): az is string => az !== null),
        );
        return zones.size < 2;
      },
      explanation:
        'An Application Load Balancer needs a subnet in at least two availability zones. Detaching one leaves a single node and turns the balancer itself into the single point of failure.',
    }),
  ],
  createState() {
    return simulatorBaseState('elb');
  },
  checks: [
    noFindingCheck({
      id: 'api-has-healthy-target',
      weight: 3,
      simulatorId: 'elb',
      selector: { idPrefix: 'elb:availability:no-healthy-targets:' + API_GROUP },
      label: 'The API target group has a healthy target',
      explanation:
        'Every target in the API group fails its health check, so the load balancer has no capacity for /api requests and answers each one with 503 even though the site itself is up.',
      affirmation:
        'At least one API target passes its health check, so /api requests have somewhere to go.',
    }),
    noFindingCheck({
      id: 'route-reaches-balancer',
      weight: 2,
      simulatorId: 'elb',
      selector: { idPrefix: 'elb:connectivity:no-route-to-load-balancer:' },
      label: 'No target subnet is cut off from the load balancer',
      explanation:
        'A target\'s subnet has no route that covers the load balancer node addresses, so health-check packets never reach the target, the check times out rather than failing on the application.',
      affirmation:
        'Every target subnet has a route to the load balancer, so the health check reaches the application it is testing.',
    }),
    stateCheck({
      id: 'api-subnet-not-blackholed',
      weight: 1,
      label: 'The API subnet no longer points its default route at a blackhole',
      explanation:
        'The subnet the API targets live in still has a 0.0.0.0/0 route whose target is a blackhole, so every packet addressed outside the subnet is dropped, including the health check coming from the load balancer nodes.',
      affirmation:
        'The API subnet has no blackhole route, so its traffic follows a local route inside the VPC, which is what a private subnet needs.',
      evaluate: (state) => subnetHasWorkingDefaultRoute(state, subnetById(state, 'subnet-app-1c')),
    }),
    noFindingCheck({
      id: 'deregistration-window',
      weight: 2,
      simulatorId: 'elb',
      selector: { idPrefix: 'elb:availability:deregistration-delay-unset:' },
      label: 'Targets are allowed to drain before they leave',
      explanation:
        'A target group that serves slow requests deregisters targets with no delay, so in-flight requests are cut when a target leaves rotation.',
      affirmation:
        'Every target group waits long enough for in-flight requests to finish before a target is removed.',
    }),
    noFindingCheck({
      id: 'idle-timeout-aligned',
      weight: 2,
      simulatorId: 'elb',
      selector: { idPrefix: 'elb:configuration:idle-timeout:' },
      label: 'The idle timeout is longer than the application keep-alive',
      explanation:
        'The load balancer closes an idle connection before the application\'s keep-alive expires, so the application reuses a connection the balancer has already dropped and the next request fails with a 502.',
      affirmation:
        'The idle timeout is longer than the application keep-alive, so a kept-alive connection is still open when the next request reuses it.',
    }),
    noFindingCheck({
      id: 'tls-policy-current',
      weight: 1,
      simulatorId: 'elb',
      selector: { idPrefix: 'elb:security:outdated-tls-policy:' },
      label: 'No listener still negotiates TLS 1.0 or 1.1',
      explanation:
        'The HTTPS listener uses a security policy that still permits TLS 1.0 and 1.1 with weak ciphers, which current browsers reject and which a compliance review will not accept.',
      affirmation:
        'The HTTPS listener negotiates a modern TLS policy, so deprecated protocols and ciphers are refused.',
    }),
  ],
  hints: [
    'A private subnet is not an isolated one. Private means no route to the internet gateway but still a local route across the VPC, which is what the load balancer uses to reach the target.',
    'Two timeouts have to agree: the deregistration delay lets in-flight requests finish when a target leaves, and the idle timeout must be longer than the application keep-alive.',
    'The TLS policy is a property of the listener, not of the certificate. Replacing the certificate leaves a policy that still accepts TLS 1.0.',
  ],
};

export const ELB_SCENARIOS: readonly ScenarioDefinition<Record_>[] = [
  unhealthyWebTargetsScenario,
  unreachableApiScenario,
];
