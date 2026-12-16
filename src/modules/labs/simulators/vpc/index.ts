/**
 * Amazon VPC — simulator definition and public API.
 *
 * `registry.ts` consumes the default export; the scenario engine and the unit
 * tests consume the named exports. `Workspace` is a lazy chunk so the topology
 * canvas, the workbench kit and this simulator's UI load only when the lab is
 * opened.
 */
import { lazy } from 'react';
import { createState, migrate, SCHEMA_VERSION } from './state';
import { evaluate } from './evaluate';
import type { SimulatorDefinition } from '@simulation/types';
import type { VpcState } from './types';

export const vpcSimulator: SimulatorDefinition<VpcState> = {
  id: 'vpc',
  serviceId: 'vpc',
  libraryServiceId: 'vpc',
  schemaVersion: SCHEMA_VERSION,
  title: 'Amazon Virtual Private Cloud',
  shortTitle: 'VPC',
  tagline: 'Build a two-AZ network, route it, then read why a packet was allowed or dropped',
  description:
    'Create a VPC, carve subnets out of it, and wire route tables, an internet gateway and a NAT gateway. The connectivity test replays a real packet hop by hop: route table lookup, subnet association, internet gateway or NAT, then the security group and the stateful reply. It models IPv4 routing, public and private subnet derivation and NAT placement; it does not model VPC peering sessions, transit gateways, network ACLs or IPv6.',
  difficulty: 'intermediate',
  estimatedMinutes: 25,
  capabilities: [
    'VPC CIDR blocks',
    'Subnets',
    'Route tables',
    'Internet gateway',
    'NAT gateway',
    'Connectivity trace',
  ],
  createState,
  migrate,
  evaluate,
  Workspace: lazy(() => import('./VpcWorkspace')),
};

export default vpcSimulator;

export { createState, migrate, SCHEMA_VERSION } from './state';
export {
  evaluate,
  collectFindings,
  collectMetrics,
  simulateConnection,
  subnetAccess,
  egressDecision,
  effectiveRouteTable,
  effectiveRoutes,
  resolveSubnetRoute,
  evaluateInstanceIngress,
  estimateMonthlyCost,
  VPC_FINDING_IDS,
} from './evaluate';
export {
  addRoute,
  associateRouteTable,
  attachInternetGateway,
  createInternetGateway,
  createNatGateway,
  createRouteTable,
  createSubnet,
  createVpc,
  deleteSubnet,
  removeRoute,
  setConnectivityTest,
} from './operations';
export { validateSubnetCidr, validateVpcCidr, vpcAddressReport } from './state';
export type { VpcState, Vpc, Subnet, VpcRouteTable, VpcConnectivityTest } from './types';
