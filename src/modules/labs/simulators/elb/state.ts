/**
 * Elastic Load Balancing simulator state: the seeded topology and `migrate`.
 *
 * The seeded design is a working load balancer with one partial outage and one
 * fully broken target group, so the first screen has something real to explain.
 */
import { z } from 'zod';
import type { ElbState } from './types';

export const ELB_SCHEMA_VERSION = 1;

export const ACCOUNT_ID = '123456789012';

function seedState(): ElbState {
  return {
    loadBalancers: [
      {
        id: 'lb-app',
        name: 'app-alb',
        type: 'application',
        scheme: 'internet-facing',
        subnetIds: ['subnet-public-1a', 'subnet-public-1b'],
        securityGroupIds: ['sg-alb'],
        crossZoneEnabled: true,
        idleTimeoutSeconds: 60,
        listeners: [
          {
            id: 'listener-http',
            protocol: 'HTTP',
            port: 80,
            certificateArn: null,
            tlsPolicy: 'ELBSecurityPolicy-2016-08',
            defaultTargetGroupId: 'tg-web',
            rules: [
              {
                id: 'rule-api-path',
                priority: 10,
                kind: 'path',
                pattern: '/api/*',
                targetGroupId: 'tg-api',
              },
            ],
          },
          {
            id: 'listener-https',
            protocol: 'HTTPS',
            port: 443,
            certificateArn: `arn:aws:acm:us-east-1:${ACCOUNT_ID}:certificate/8f1c2f4a-example`,
            tlsPolicy: 'ELBSecurityPolicy-2015-05',
            defaultTargetGroupId: 'tg-web',
            rules: [
              {
                id: 'rule-api-host',
                priority: 20,
                kind: 'host',
                pattern: 'api.example.com',
                targetGroupId: 'tg-api',
              },
            ],
          },
        ],
      },
    ],
    targetGroups: [
      {
        id: 'tg-web',
        name: 'web',
        protocol: 'HTTP',
        port: 80,
        deregistrationDelaySeconds: 300,
        slowDraining: false,
        healthCheck: {
          path: '/healthz',
          intervalSeconds: 30,
          timeoutSeconds: 5,
          healthyThresholdCount: 2,
          unhealthyThresholdCount: 2,
          successCodes: '200',
          portMode: 'traffic-port',
          port: 80,
        },
        targets: [
          { id: 'target-web-a', instanceId: 'instance-web-a', port: 80, respondsWith: 200 },
          { id: 'target-web-b', instanceId: 'instance-web-b', port: 80, respondsWith: 503 },
          { id: 'target-web-c', instanceId: 'instance-web-c', port: 80, respondsWith: 200 },
        ],
      },
      {
        id: 'tg-api',
        name: 'api',
        protocol: 'HTTP',
        port: 80,
        deregistrationDelaySeconds: 0,
        slowDraining: true,
        healthCheck: {
          path: '/healthz',
          intervalSeconds: 30,
          timeoutSeconds: 5,
          healthyThresholdCount: 2,
          unhealthyThresholdCount: 2,
          successCodes: '200',
          portMode: 'traffic-port',
          port: 80,
        },
        targets: [{ id: 'target-api-1', instanceId: 'instance-api-1', port: 80, respondsWith: 200 }],
      },
    ],
    subnets: [
      {
        id: 'subnet-public-1a',
        name: 'public-1a',
        az: 'us-east-1a',
        cidr: '10.0.1.0/24',
        public: true,
        routeTableId: 'rtb-public',
      },
      {
        id: 'subnet-public-1b',
        name: 'public-1b',
        az: 'us-east-1b',
        cidr: '10.0.2.0/24',
        public: true,
        routeTableId: 'rtb-public',
      },
      {
        id: 'subnet-app-1a',
        name: 'app-1a',
        az: 'us-east-1a',
        cidr: '10.0.11.0/24',
        public: false,
        routeTableId: 'rtb-app',
      },
      {
        id: 'subnet-app-1b',
        name: 'app-1b',
        az: 'us-east-1b',
        cidr: '10.0.12.0/24',
        public: false,
        routeTableId: 'rtb-app',
      },
      {
        id: 'subnet-app-1c',
        name: 'app-1c isolated',
        az: 'us-east-1c',
        cidr: '10.0.13.0/24',
        public: false,
        routeTableId: 'rtb-isolated',
      },
    ],
    routeTables: [
      {
        id: 'rtb-public',
        name: 'public',
        routes: [
          { destinationCidr: '10.0.0.0/16', target: 'local' },
          { destinationCidr: '0.0.0.0/0', target: 'igw' },
        ],
      },
      {
        id: 'rtb-app',
        name: 'app',
        routes: [{ destinationCidr: '10.0.0.0/16', target: 'local' }],
      },
      {
        id: 'rtb-isolated',
        name: 'isolated',
        routes: [
          { destinationCidr: '10.0.13.0/24', target: 'local' },
          { destinationCidr: '0.0.0.0/0', target: 'blackhole' },
        ],
      },
    ],
    securityGroups: [
      {
        id: 'sg-alb',
        name: 'alb',
        inbound: [
          { id: 'sg-alb-80', protocol: 'tcp', fromPort: 80, toPort: 80, sourceKind: 'cidr', source: '0.0.0.0/0' },
          { id: 'sg-alb-443', protocol: 'tcp', fromPort: 443, toPort: 443, sourceKind: 'cidr', source: '0.0.0.0/0' },
        ],
      },
      {
        id: 'sg-web',
        name: 'web',
        inbound: [
          { id: 'sg-web-80', protocol: 'tcp', fromPort: 80, toPort: 80, sourceKind: 'security-group', source: 'sg-alb' },
          { id: 'sg-web-443', protocol: 'tcp', fromPort: 443, toPort: 443, sourceKind: 'cidr', source: '0.0.0.0/0' },
        ],
      },
      {
        id: 'sg-web-broken',
        name: 'web-broken',
        inbound: [
          { id: 'sg-web-broken-443', protocol: 'tcp', fromPort: 443, toPort: 443, sourceKind: 'cidr', source: '0.0.0.0/0' },
        ],
      },
    ],
    instances: [
      {
        id: 'instance-web-a',
        name: 'web-a',
        az: 'us-east-1a',
        subnetId: 'subnet-app-1a',
        privateIp: '10.0.11.10',
        running: true,
        securityGroupIds: ['sg-web'],
      },
      {
        id: 'instance-web-b',
        name: 'web-b',
        az: 'us-east-1b',
        subnetId: 'subnet-app-1b',
        privateIp: '10.0.12.10',
        running: true,
        securityGroupIds: ['sg-web'],
      },
      {
        id: 'instance-web-c',
        name: 'web-c',
        az: 'us-east-1b',
        subnetId: 'subnet-app-1b',
        privateIp: '10.0.12.11',
        running: true,
        securityGroupIds: ['sg-web-broken'],
      },
      {
        id: 'instance-api-1',
        name: 'api-1',
        az: 'us-east-1c',
        subnetId: 'subnet-app-1c',
        privateIp: '10.0.13.10',
        running: true,
        securityGroupIds: ['sg-web'],
      },
    ],
    appKeepAliveSeconds: 120,
    sampleRequest: { host: 'app.example.com', path: '/api/users', port: 80 },
  };
}

export function createState(): ElbState {
  return seedState();
}

/* -------------------------------------------------------------------------- */
/* Lookups                                                                     */
/* -------------------------------------------------------------------------- */

export function findLoadBalancer(state: ElbState, id: string) {
  return state.loadBalancers.find((entry) => entry.id === id) ?? null;
}

export function findTargetGroup(state: ElbState, id: string) {
  return state.targetGroups.find((entry) => entry.id === id) ?? null;
}

export function findSubnet(state: ElbState, id: string) {
  return state.subnets.find((entry) => entry.id === id) ?? null;
}

export function findRouteTable(state: ElbState, id: string) {
  return state.routeTables.find((entry) => entry.id === id) ?? null;
}

export function findInstance(state: ElbState, id: string) {
  return state.instances.find((entry) => entry.id === id) ?? null;
}

export function findSecurityGroup(state: ElbState, id: string) {
  return state.securityGroups.find((entry) => entry.id === id) ?? null;
}

/** The load balancer a target group is wired to, if any. */
export function loadBalancerForGroup(state: ElbState, groupId: string) {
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

export function subnetsOf(state: ElbState, lbId: string) {
  const lb = findLoadBalancer(state, lbId);
  if (!lb) return [];
  return lb.subnetIds
    .map((id) => findSubnet(state, id))
    .filter((subnet): subnet is NonNullable<typeof subnet> => subnet !== null);
}

export function groupName(state: ElbState, groupId: string): string {
  return findTargetGroup(state, groupId)?.name ?? groupId;
}

/* -------------------------------------------------------------------------- */
/* Migration                                                                   */
/* -------------------------------------------------------------------------- */

const routeSchema = z.object({
  destinationCidr: z.string(),
  target: z.enum(['local', 'igw', 'nat', 'blackhole']),
});

const routeTableSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  routes: z.array(routeSchema).default([]),
});

const subnetSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  az: z.string().min(1),
  cidr: z.string().min(1),
  public: z.boolean().default(false),
  routeTableId: z.string().min(1),
});

const ruleSchema = z.object({
  id: z.string().min(1),
  protocol: z.enum(['tcp', 'all']),
  fromPort: z.number().int().min(0).max(65_535),
  toPort: z.number().int().min(0).max(65_535),
  sourceKind: z.enum(['security-group', 'cidr']),
  source: z.string().min(1),
});

const securityGroupSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  inbound: z.array(ruleSchema).default([]),
});

const instanceSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  az: z.string().min(1),
  subnetId: z.string().min(1),
  privateIp: z.string().min(1),
  running: z.boolean(),
  securityGroupIds: z.array(z.string()).default([]),
});

const healthCheckSchema = z.object({
  path: z.string().default('/'),
  intervalSeconds: z.number().int().min(5).max(300).default(30),
  timeoutSeconds: z.number().int().min(2).max(120).default(5),
  healthyThresholdCount: z.number().int().min(2).max(10).default(2),
  unhealthyThresholdCount: z.number().int().min(2).max(10).default(2),
  successCodes: z.string().default('200'),
  portMode: z.enum(['traffic-port', 'override']).default('traffic-port'),
  port: z.number().int().min(1).max(65_535).default(80),
});

const targetSchema = z.object({
  id: z.string().min(1),
  instanceId: z.string().min(1),
  port: z.number().int().min(1).max(65_535),
  respondsWith: z.number().int().min(100).max(599).default(200),
});

const targetGroupSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  protocol: z.enum(['HTTP', 'HTTPS', 'TCP', 'TLS', 'UDP']),
  port: z.number().int().min(1).max(65_535),
  healthCheck: healthCheckSchema,
  deregistrationDelaySeconds: z.number().int().min(0).max(3600).default(300),
  slowDraining: z.boolean().default(false),
  targets: z.array(targetSchema).default([]),
});

const listenerRuleSchema = z.object({
  id: z.string().min(1),
  priority: z.number().int().min(1).max(50_000),
  kind: z.enum(['path', 'host']),
  pattern: z.string().min(1),
  targetGroupId: z.string().min(1),
});

const listenerSchema = z.object({
  id: z.string().min(1),
  protocol: z.enum(['HTTP', 'HTTPS', 'TCP', 'TLS', 'UDP']),
  port: z.number().int().min(1).max(65_535),
  certificateArn: z.string().nullable().default(null),
  tlsPolicy: z.string().default('ELBSecurityPolicy-2016-08'),
  defaultTargetGroupId: z.string().min(1),
  rules: z.array(listenerRuleSchema).default([]),
});

const loadBalancerSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  type: z.enum(['application', 'network']),
  scheme: z.enum(['internet-facing', 'internal']),
  subnetIds: z.array(z.string()).min(1),
  securityGroupIds: z.array(z.string()).default([]),
  listeners: z.array(listenerSchema).default([]),
  crossZoneEnabled: z.boolean().default(true),
  idleTimeoutSeconds: z.number().int().min(1).max(4000).default(60),
});

const sampleRequestSchema = z.object({
  host: z.string().min(1).default('app.example.com'),
  path: z.string().min(1).default('/'),
  port: z.number().int().min(1).max(65_535).default(80),
});

const stateSchema = z.object({
  loadBalancers: z.array(loadBalancerSchema),
  targetGroups: z.array(targetGroupSchema),
  subnets: z.array(subnetSchema),
  routeTables: z.array(routeTableSchema),
  securityGroups: z.array(securityGroupSchema),
  instances: z.array(instanceSchema),
  appKeepAliveSeconds: z.number().int().min(1).max(4000).default(120),
  sampleRequest: sampleRequestSchema.optional(),
});

/** Validate untrusted persisted data; `null` means the shell offers a reset. */
export function migrate(raw: unknown, fromVersion: number): ElbState | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const parsed = stateSchema.safeParse(raw);
  if (!parsed.success) return null;
  const data = parsed.data;
  void fromVersion;
  return {
    loadBalancers: data.loadBalancers,
    targetGroups: data.targetGroups,
    subnets: data.subnets,
    routeTables: data.routeTables,
    securityGroups: data.securityGroups,
    instances: data.instances,
    appKeepAliveSeconds: data.appKeepAliveSeconds,
    sampleRequest: data.sampleRequest ?? { host: 'app.example.com', path: '/', port: 80 },
  };
}
