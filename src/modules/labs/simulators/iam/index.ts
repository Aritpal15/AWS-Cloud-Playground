/**
 * AWS Identity and Access Management simulator.
 *
 * The public surface is re-exported here so the lab registry, the scenario
 * engine and the unit tests all read one API: the definition, the state
 * constructors, the pure report, the operations and the policy engine adapter.
 */
import { lazy } from 'react';
import type { SimulatorDefinition } from '@simulation/types';
import { evaluate } from './evaluate';
import { createState, migrate, IAM_SCHEMA_VERSION } from './state';
import type { IamState } from './types';

export const iamSimulator: SimulatorDefinition<IamState> = {
  id: 'iam',
  serviceId: 'iam',
  schemaVersion: IAM_SCHEMA_VERSION,
  title: 'AWS Identity and Access Management',
  shortTitle: 'IAM',
  tagline: 'Write a policy, run a request, and read exactly why IAM allowed or denied it',
  description:
    'Models users, groups, roles, managed and inline policies, permissions boundaries, explicit denies and the condition operators the reference library teaches. Requests are evaluated against the real decision order — explicit deny, then the boundary intersection, then the identity allow — and every outcome is explained as a numbered trace. Not modelled: identity federation, SCPs, session tags and cross-account resource policies.',
  difficulty: 'advanced',
  estimatedMinutes: 25,
  capabilities: [
    'Users, groups and roles',
    'Managed and inline policies',
    'Structured statement editor',
    'Access analyser',
    'Permissions boundaries',
    'Explicit deny precedence',
    'Least-privilege review',
  ],
  libraryServiceId: 'iam',
  createState,
  migrate,
  evaluate,
  Workspace: lazy(() => import('./IamWorkspace')),
};

export default iamSimulator;

/* The state constructors and the report. */
export { createState, migrate, IAM_SCHEMA_VERSION, IAM_ACCOUNT_ID, CONDITION_KEY_OPTIONS, principalArn, listPrincipals, findPrincipal, findUser, findGroup, findRole, findPolicy } from './state';
export { evaluate } from './evaluate';
export {
  evaluateAccess,
  resolvePrincipal,
  findSampleRequest,
  allRequests,
  ACTION_CATALOG,
  ACTION_OPTIONS,
  resourceForAction,
  serviceLabelFor,
  policyParseErrors,
  requestContext,
} from './access';
export type {
  AccessDecisiveStatement,
  AccessEvaluation,
  ActionGroup,
  ActionOption,
  PrincipalResolution,
  ResolvedPolicy,
} from './access';

/* The simulator's own operations. */
export * from './operations';

/* The policy engine adapter (shared `@simulation/iam` implementation). */
export { evaluateRequest, matchesAction, matchesResource, parsePolicy, serializePolicy, toConditionContext } from './engine';
export type {
  AccessDecision,
  AccessRequestInput,
  DecisiveStatement,
  EvaluateRequestInput,
  PolicyDocument,
  PolicyLayer,
  PolicyParseError,
  PolicySource,
  PolicyStatement,
  StatementTrace,
} from './engine';

export type {
  AccessTestRequest,
  ConditionEntry,
  IamGroup,
  IamPolicy,
  IamRole,
  IamState,
  IamUser,
  InlinePolicy,
  PrincipalKind,
  PrincipalRef,
  SampleRequest,
  Tag,
} from './types';
