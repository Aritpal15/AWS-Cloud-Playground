/**
 * Elastic Load Balancing simulator state.
 *
 * The topology is deliberately explicit rather than implied: subnets carry
 * route tables, security groups carry inbound rules, and instances carry their
 * address. Health-check evaluation needs all three, and a learner can point at
 * the exact line that fails.
 */
export type LbType = 'application' | 'network';
export type LbScheme = 'internet-facing' | 'internal';
export type LoadBalancerProtocol = 'HTTP' | 'HTTPS' | 'TCP' | 'TLS' | 'UDP';
export type TargetGroupProtocol = 'HTTP' | 'HTTPS' | 'TCP' | 'TLS' | 'UDP';

export interface ElbSubnet {
  readonly id: string;
  readonly name: string;
  readonly az: string;
  readonly cidr: string;
  /** True when the route table sends 0.0.0.0/0 to an internet gateway. */
  readonly public: boolean;
  readonly routeTableId: string;
}

export type RouteTarget = 'local' | 'igw' | 'nat' | 'blackhole';

export interface ElbRoute {
  readonly destinationCidr: string;
  readonly target: RouteTarget;
}

export interface ElbRouteTable {
  readonly id: string;
  readonly name: string;
  readonly routes: readonly ElbRoute[];
}

export interface SecurityGroupRule {
  readonly id: string;
  readonly protocol: 'tcp' | 'all';
  readonly fromPort: number;
  readonly toPort: number;
  readonly sourceKind: 'security-group' | 'cidr';
  readonly source: string;
}

export interface ElbSecurityGroup {
  readonly id: string;
  readonly name: string;
  readonly inbound: readonly SecurityGroupRule[];
}

export interface Ec2Instance {
  readonly id: string;
  readonly name: string;
  readonly az: string;
  readonly subnetId: string;
  readonly privateIp: string;
  readonly running: boolean;
  readonly securityGroupIds: readonly string[];
}

export interface HealthCheckSettings {
  readonly path: string;
  readonly intervalSeconds: number;
  readonly timeoutSeconds: number;
  readonly healthyThresholdCount: number;
  readonly unhealthyThresholdCount: number;
  /** `200`, `200-299` or a comma-separated list. */
  readonly successCodes: string;
  readonly portMode: 'traffic-port' | 'override';
  readonly port: number;
}

export interface RegisteredTarget {
  readonly id: string;
  readonly instanceId: string;
  /** The port the load balancer connects to. */
  readonly port: number;
  /** The status code this target answers a health check with. */
  readonly respondsWith: number;
}

export interface ElbTargetGroup {
  readonly id: string;
  readonly name: string;
  readonly protocol: TargetGroupProtocol;
  readonly port: number;
  readonly healthCheck: HealthCheckSettings;
  readonly deregistrationDelaySeconds: number;
  /** A workload that drains slowly needs a longer deregistration delay. */
  readonly slowDraining: boolean;
  readonly targets: readonly RegisteredTarget[];
}

export type ListenerRuleMatch = 'path' | 'host';

export interface ElbListenerRule {
  readonly id: string;
  /** Lower runs first. */
  readonly priority: number;
  readonly kind: ListenerRuleMatch;
  readonly pattern: string;
  readonly targetGroupId: string;
}

export interface ElbListener {
  readonly id: string;
  readonly protocol: LoadBalancerProtocol;
  readonly port: number;
  readonly certificateArn: string | null;
  /** e.g. `ELBSecurityPolicy-TLS13-1-2-2021-06`. */
  readonly tlsPolicy: string;
  readonly defaultTargetGroupId: string;
  readonly rules: readonly ElbListenerRule[];
}

export interface LoadBalancer {
  readonly id: string;
  readonly name: string;
  readonly type: LbType;
  readonly scheme: LbScheme;
  readonly subnetIds: readonly string[];
  readonly securityGroupIds: readonly string[];
  readonly listeners: readonly ElbListener[];
  readonly crossZoneEnabled: boolean;
  readonly idleTimeoutSeconds: number;
}

export interface SampleRequest {
  readonly host: string;
  readonly path: string;
  readonly port: number;
}

export interface ElbState {
  readonly loadBalancers: readonly LoadBalancer[];
  readonly targetGroups: readonly ElbTargetGroup[];
  readonly subnets: readonly ElbSubnet[];
  readonly routeTables: readonly ElbRouteTable[];
  readonly securityGroups: readonly ElbSecurityGroup[];
  readonly instances: readonly Ec2Instance[];
  /** Idle timeout is compared against this to find a mismatch. */
  readonly appKeepAliveSeconds: number;
  readonly sampleRequest: SampleRequest;
}

/** Every health-check condition, in evaluation order. */
export type HealthConditionId =
  | 'instance-running'
  | 'port-match'
  | 'route-to-load-balancer'
  | 'security-group'
  | 'success-code';
