/**
 * Security Groups — simulator definition and public API.
 *
 * `registry.ts` consumes the default export; the scenario engine and the unit
 * tests consume the named exports. `Workspace` is a lazy chunk so the rule
 * editor, the topology canvas and the workbench kit load only when the lab is
 * opened.
 */
import { lazy } from 'react';
import { createState, migrate, SCHEMA_VERSION } from './state';
import { evaluate } from './evaluate';
import type { SimulatorDefinition } from '@simulation/types';
import type { SecurityGroupsState } from './types';

export const securityGroupsSimulator: SimulatorDefinition<SecurityGroupsState> = {
  id: 'security-groups',
  serviceId: 'security-groups',
  libraryServiceId: 'security-groups',
  schemaVersion: SCHEMA_VERSION,
  title: 'AWS Security Groups',
  shortTitle: 'Security Groups',
  tagline: 'Write inbound and outbound rules, then read the exact rule that allowed or denied a packet',
  description:
    'Build security groups with CIDR and group-reference rules, attach them to instances, and test a connection. The trace names every group it evaluated, the rule that decided, and explains why the reply needs no outbound rule — security groups are stateful. A safety score tracks how much of the design the internet can reach. It models IPv4 security groups only; network ACLs, prefix-list peers and IPv6 are explained but not simulated.',
  difficulty: 'foundation',
  estimatedMinutes: 20,
  capabilities: [
    'Security groups',
    'Inbound rules',
    'Outbound rules',
    'Group references',
    'Exposure scoring',
    'Connectivity trace',
  ],
  createState,
  migrate,
  evaluate,
  Workspace: lazy(() => import('./SecurityGroupsWorkspace')),
};

export default securityGroupsSimulator;

export { createState, migrate, SCHEMA_VERSION, validateRule, draftFromRule } from './state';
export {
  evaluate,
  collectFindings,
  collectMetrics,
  safetyScore,
  simulateSgConnection,
  referenceCycles,
  ruleVerdicts,
  testPacket,
  SG_VS_NACL,
  SG_VS_NACL_HEADLINE,
  SG_FINDING_IDS,
} from './evaluate';
export {
  addRule,
  attachSecurityGroup,
  createSecurityGroup,
  deleteSecurityGroup,
  detachSecurityGroup,
  removeRule,
  setConnectivityTest,
  updateRule,
} from './operations';
export type {
  SecurityGroupsState,
  SgGroup,
  SgRule,
  SgInstance,
  RuleDraft,
  SgConnectivityTest,
} from './types';
