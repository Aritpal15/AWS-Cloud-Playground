/**
 * Elastic Load Balancing simulator.
 *
 * Public surface for the lab registry, the scenario engine and the unit tests:
 * the definition, the seeded state, the health-check and routing evaluations,
 * the traffic split, the report and the operations.
 */
import { lazy } from 'react';
import type { SimulatorDefinition } from '@simulation/types';
import { evaluate } from './evaluate';
import { createState, migrate, ELB_SCHEMA_VERSION } from './state';
import type { ElbState } from './types';

export const elbSimulator: SimulatorDefinition<ElbState> = {
  id: 'elb',
  serviceId: 'elb',
  schemaVersion: ELB_SCHEMA_VERSION,
  title: 'Elastic Load Balancing',
  shortTitle: 'ELB',
  tagline: 'Wire a load balancer, break a health check, and read exactly which condition failed',
  description:
    'Models Application and Network Load Balancers with subnets, route tables, security groups, listeners, path- and host-based rules, target groups and registered instances. Each target is health checked against five real conditions — running, port, route, security group and response code — and the traffic split shows which targets actually receive requests. Not modelled: Auto Scaling, WAF, connection draining internals and TLS negotiation itself.',
  difficulty: 'intermediate',
  estimatedMinutes: 25,
  capabilities: [
    'Application and Network load balancers',
    'Listeners and certificates',
    'Path and host routing rules',
    'Health-check evaluation',
    'Traffic distribution',
    'Availability-zone spread',
    'Security group reachability',
  ],
  libraryServiceId: 'elb',
  createState,
  migrate,
  evaluate,
  Workspace: lazy(() => import('./ElbWorkspace')),
};

export default elbSimulator;

export { createState, migrate, ELB_SCHEMA_VERSION, ACCOUNT_ID, findLoadBalancer, findTargetGroup, findInstance, findSubnet, findSecurityGroup, loadBalancerForGroup, subnetsOf, groupName } from './state';
export { evaluate } from './evaluate';
export {
  evaluateTargetHealth,
  evaluateGroupHealth,
  healthCheckPort,
  codeIsSuccess,
  type TargetHealth,
} from './health';
export { distributeTraffic, type TargetLoad, type TrafficSplit } from './traffic';
export {
  evaluateListenerRouting,
  matchHost,
  matchPath,
  resolveRoute,
  routeReachesLoadBalancer,
  securityGroupAllows,
  type ListenerRouting,
} from './routing';
export * from './operations';
export type {
  Ec2Instance,
  ElbListener,
  ElbListenerRule,
  ElbRoute,
  ElbRouteTable,
  ElbSecurityGroup,
  ElbState,
  ElbSubnet,
  ElbTargetGroup,
  HealthCheckSettings,
  HealthConditionId,
  LbScheme,
  LbType,
  LoadBalancer,
  LoadBalancerProtocol,
  RegisteredTarget,
  SampleRequest,
  SecurityGroupRule,
} from './types';
