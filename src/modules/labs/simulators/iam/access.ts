/**
 * Turning simulator state into an access decision and a readable trace.
 *
 * The engine (`./engine`) decides; this module assembles the policy set a
 * principal actually ends up with — own managed policies, inline policies,
 * inherited group policies, the permissions boundary — and renders the
 * decision as numbered steps a learner can follow.
 */
import type { TraceResult, TraceStep } from '@simulation/types';
import {
  evaluateRequest,
  parsePolicy,
  type AccessDecision,
  type PolicyLayer,
  type PolicyParseError,
  type PolicySource,
} from './engine';
import { findGroup, findPolicy, findPrincipal, findRole, findUser, IAM_ACCOUNT_ID, listPrincipals } from './state';
import type { AccessTestRequest, IamState, PrincipalRef, SampleRequest } from './types';

/* -------------------------------------------------------------------------- */
/* The actions the tester offers                                               */
/* -------------------------------------------------------------------------- */

export interface ActionOption {
  readonly action: string;
  readonly resource: string;
}

export interface ActionGroup {
  readonly service: string;
  readonly label: string;
  readonly prefix: string;
  readonly actions: readonly ActionOption[];
}

const ACCOUNT = IAM_ACCOUNT_ID;

/** A curated action list — the actions these lessons talk about, per service. */
export const ACTION_CATALOG: readonly ActionGroup[] = [
  {
    service: 's3',
    label: 'Amazon S3',
    prefix: 's3',
    actions: [
      { action: 's3:GetObject', resource: 'arn:aws:s3:::reports/q4.csv' },
      { action: 's3:PutObject', resource: 'arn:aws:s3:::home/readonly/notes.txt' },
      { action: 's3:ListBucket', resource: 'arn:aws:s3:::reports' },
      { action: 's3:DeleteObject', resource: 'arn:aws:s3:::reports/q4.csv' },
      { action: 's3:*', resource: 'arn:aws:s3:::reports/q4.csv' },
    ],
  },
  {
    service: 'ec2',
    label: 'Amazon EC2',
    prefix: 'ec2',
    actions: [
      { action: 'ec2:DescribeInstances', resource: `arn:aws:ec2:us-east-1:${ACCOUNT}:instance/*` },
      { action: 'ec2:StartInstances', resource: `arn:aws:ec2:us-east-1:${ACCOUNT}:instance/i-0abc1234` },
      { action: 'ec2:TerminateInstances', resource: `arn:aws:ec2:us-east-1:${ACCOUNT}:instance/i-0abc1234` },
      { action: 'ec2:RunInstances', resource: `arn:aws:ec2:us-east-1:${ACCOUNT}:instance/*` },
    ],
  },
  {
    service: 'iam',
    label: 'AWS Identity and Access Management',
    prefix: 'iam',
    actions: [
      { action: 'iam:GetUser', resource: `arn:aws:iam::${ACCOUNT}:user/readonly` },
      { action: 'iam:CreateUser', resource: `arn:aws:iam::${ACCOUNT}:user/new-hire` },
      { action: 'iam:AttachUserPolicy', resource: `arn:aws:iam::${ACCOUNT}:user/new-hire` },
      { action: 'iam:CreateRole', resource: `arn:aws:iam::${ACCOUNT}:role/new-role` },
      { action: 'iam:*', resource: '*' },
    ],
  },
  {
    service: 'sqs',
    label: 'Amazon SQS',
    prefix: 'sqs',
    actions: [
      { action: 'sqs:SendMessage', resource: `arn:aws:sqs:us-east-1:${ACCOUNT}:jobs` },
      { action: 'sqs:ReceiveMessage', resource: `arn:aws:sqs:us-east-1:${ACCOUNT}:jobs` },
      { action: 'sqs:DeleteQueue', resource: `arn:aws:sqs:us-east-1:${ACCOUNT}:jobs` },
    ],
  },
  {
    service: 'dynamodb',
    label: 'Amazon DynamoDB',
    prefix: 'dynamodb',
    actions: [
      { action: 'dynamodb:GetItem', resource: `arn:aws:dynamodb:us-east-1:${ACCOUNT}:table/orders` },
      { action: 'dynamodb:PutItem', resource: `arn:aws:dynamodb:us-east-1:${ACCOUNT}:table/orders` },
      { action: 'dynamodb:DeleteTable', resource: `arn:aws:dynamodb:us-east-1:${ACCOUNT}:table/orders` },
    ],
  },
  {
    service: 'logs',
    label: 'Amazon CloudWatch Logs',
    prefix: 'logs',
    actions: [
      { action: 'logs:PutLogEvents', resource: `arn:aws:logs:us-east-1:${ACCOUNT}:log-group:/aws/app:*` },
      { action: 'logs:CreateLogStream', resource: `arn:aws:logs:us-east-1:${ACCOUNT}:log-group:/aws/app:*` },
    ],
  },
];

/** Every action in the catalogue, flattened, with its example ARN. */
export const ACTION_OPTIONS: readonly ActionOption[] = ACTION_CATALOG.flatMap((group) => group.actions);

export function resourceForAction(action: string): string | null {
  return ACTION_OPTIONS.find((option) => option.action === action)?.resource ?? null;
}

export function serviceLabelFor(action: string): string {
  const prefix = action.split(':')[0] ?? '';
  return ACTION_CATALOG.find((group) => group.prefix === prefix)?.label ?? prefix;
}

/* -------------------------------------------------------------------------- */
/* Policy resolution                                                           */
/* -------------------------------------------------------------------------- */

/** Parsed documents are cached by text: the same policy is evaluated many times. */
const parseCache = new Map<string, ReturnType<typeof parsePolicy>>();

function parseCached(text: string): ReturnType<typeof parsePolicy> {
  const cached = parseCache.get(text);
  if (cached) return cached;
  const result = parsePolicy(text);
  parseCache.set(text, result);
  return result;
}

export function policyParseErrors(text: string): readonly PolicyParseError[] {
  const result = parseCached(text);
  return result.ok ? [] : result.errors;
}

/** One policy document in a principal's effective set. */
export interface ResolvedPolicy {
  readonly policyId: string;
  readonly name: string;
  readonly attachment: 'managed' | 'inline' | 'group' | 'role';
  /** Set when the document arrived through a group, e.g. `viewers`. */
  readonly via?: string;
  readonly source: PolicySource;
}

export interface PrincipalResolution {
  readonly ref: PrincipalRef;
  readonly policies: readonly ResolvedPolicy[];
  readonly boundary: ResolvedPolicy | null;
  readonly trustPolicyDocument: string | null;
  readonly groupNames: readonly string[];
}

function toSource(
  policyId: string,
  name: string,
  text: string,
  attachment: ResolvedPolicy['attachment'],
  via?: string,
): ResolvedPolicy {
  const parsed = parseCached(text);
  const source: PolicySource = parsed.ok
    ? { id: policyId, name, document: parsed.document }
    : { id: policyId, name, document: { statements: [] }, parseErrors: parsed.errors };
  return via ? { policyId, name, attachment, via, source } : { policyId, name, attachment, source };
}

/** The full policy set IAM would build for this principal. */
export function resolvePrincipal(state: IamState, principalId: string): PrincipalResolution | null {
  const ref = findPrincipal(state, principalId);
  if (!ref) return null;

  const policies: ResolvedPolicy[] = [];
  const user = findUser(state, principalId);
  const group = findGroup(state, principalId);
  const role = findRole(state, principalId);

  if (user) {
    for (const policyId of user.attachedPolicyIds) {
      const policy = findPolicy(state, policyId);
      if (policy) policies.push(toSource(policy.id, policy.name, policy.document, 'managed'));
    }
    for (const inline of user.inlinePolicies) {
      policies.push(toSource(inline.id, inline.name, inline.document, 'inline'));
    }
    for (const groupId of user.groupIds) {
      const membership = findGroup(state, groupId);
      if (!membership) continue;
      for (const policyId of membership.attachedPolicyIds) {
        const policy = findPolicy(state, policyId);
        if (policy) policies.push(toSource(policy.id, policy.name, policy.document, 'group', membership.name));
      }
      for (const inline of membership.inlinePolicies) {
        policies.push(toSource(inline.id, inline.name, inline.document, 'group', membership.name));
      }
    }
  }

  if (group) {
    for (const policyId of group.attachedPolicyIds) {
      const policy = findPolicy(state, policyId);
      if (policy) policies.push(toSource(policy.id, policy.name, policy.document, 'managed'));
    }
    for (const inline of group.inlinePolicies) {
      policies.push(toSource(inline.id, inline.name, inline.document, 'inline'));
    }
  }

  if (role) {
    for (const policyId of role.attachedPolicyIds) {
      const policy = findPolicy(state, policyId);
      if (policy) policies.push(toSource(policy.id, policy.name, policy.document, 'managed'));
    }
    for (const inline of role.inlinePolicies) {
      policies.push(toSource(inline.id, inline.name, inline.document, 'inline'));
    }
  }

  const boundaryPolicyId = user?.permissionsBoundaryPolicyId ?? role?.permissionsBoundaryPolicyId ?? null;
  const boundaryPolicy = boundaryPolicyId ? findPolicy(state, boundaryPolicyId) : null;
  const boundary = boundaryPolicy
    ? toSource(boundaryPolicy.id, boundaryPolicy.name, boundaryPolicy.document, 'managed')
    : null;

  const groupNames = user
    ? user.groupIds
        .map((groupId) => findGroup(state, groupId)?.name)
        .filter((name): name is string => typeof name === 'string')
    : [];

  return {
    ref,
    policies,
    boundary,
    trustPolicyDocument: role?.assumeRolePolicyDocument ?? null,
    groupNames,
  };
}

/* -------------------------------------------------------------------------- */
/* Evaluation                                                                  */
/* -------------------------------------------------------------------------- */

export interface AccessDecisiveStatement {
  readonly policyId: string;
  readonly policyName: string;
  readonly statementIndex: number;
  readonly sid: string | null;
  readonly effect: 'Allow' | 'Deny';
  readonly layer: PolicyLayer;
  readonly attachment: 'managed' | 'inline' | 'group' | 'role';
  readonly via?: string;
}

export interface AccessEvaluation {
  readonly request: AccessTestRequest;
  readonly decision: 'allowed' | 'explicitDeny' | 'implicitDeny';
  readonly decisiveStatement: AccessDecisiveStatement | null;
  readonly blockedBy: PolicyLayer | null;
  readonly trace: TraceResult;
  readonly statementsEvaluated: number;
  readonly denyingStatements: number;
  /** Policies whose statement applied (used for unused-policy analysis). */
  readonly matchedPolicyIds: readonly string[];
  readonly principal: PrincipalRef | null;
  readonly policyCount: number;
}

/** Build the condition context the engine sees for a request. */
export function requestContext(state: AccessTestRequest): Record<string, string> {
  const context: Record<string, string> = {
    'aws:SourceIp': state.sourceIp,
    'aws:RequestedRegion': state.requestedRegion,
    'aws:CurrentTime': '2026-12-07T00:00:00Z',
  };
  for (const entry of state.conditionKeys) {
    if (entry.key.trim().length === 0) continue;
    context[entry.key] = entry.value;
  }
  return context;
}

function statementLabel(policyName: string, attachment: ResolvedPolicy['attachment'], via: string | undefined, index: number, sid: string | null): string {
  const viaText = via ? ` via group ${via}` : '';
  const attachmentText = attachment === 'inline' ? ' · inline' : '';
  const sidText = sid ? ` (${sid})` : '';
  return `${policyName}${attachmentText}${viaText} · statement ${index}${sidText}`;
}

function enrichDecision(
  decision: AccessDecision,
  resolution: PrincipalResolution,
): AccessDecisiveStatement | null {
  const decisive = decision.decisiveStatement;
  if (!decisive) return null;
  const pool = [...resolution.policies, ...(resolution.boundary ? [resolution.boundary] : [])];
  const match = pool.find((candidate) => candidate.policyId === decisive.policyId);
  return {
    policyId: decisive.policyId,
    policyName: decisive.policyName,
    statementIndex: decisive.statementIndex,
    sid: decisive.sid,
    effect: decisive.effect,
    layer: decisive.layer,
    attachment: match?.attachment ?? 'managed',
    ...(match?.via ? { via: match.via } : {}),
  };
}

function decisionSummary(
  decision: AccessDecision,
  request: AccessTestRequest,
  principalLabel: string,
  decisive: AccessDecisiveStatement | null,
  boundaryName: string | null,
): string {
  if (decision.decision === 'allowed' && decisive) {
    return `Allowed: ${decisive.policyName} statement ${decisive.statementIndex} allows ${request.action} on ${request.resourceArn} for ${principalLabel}.`;
  }
  if (decision.decision === 'explicitDeny' && decisive) {
    return `Explicit deny: ${decisive.policyName} statement ${decisive.statementIndex} denies ${request.action} for ${principalLabel}. An explicit deny always wins, even when another policy allows the same action.`;
  }
  if (decision.blockedBy === 'permissionsBoundary' && boundaryName) {
    return `Implicit deny: the permissions boundary ${boundaryName} does not allow ${request.action}, so the identity permission cannot be used.`;
  }
  return `Implicit deny: no statement in the ${decision.statementsEvaluated} evaluated statements allows ${request.action} on ${request.resourceArn} for ${principalLabel}. Nothing was denied explicitly, so the default deny applies.`;
}

/**
 * Evaluate one request against the account and return both the decision and
 * the numbered trace the inspector renders.
 */
export function evaluateAccess(state: IamState, request: AccessTestRequest): AccessEvaluation {
  const resolution = resolvePrincipal(state, request.principalId);
  if (!resolution) {
    const steps: TraceStep[] = [
      {
        step: 1,
        verdict: 'error',
        source: 'Principal',
        detail: `No principal with id ${request.principalId} exists any more, so there is nothing to evaluate.`,
      },
    ];
    return {
      request,
      decision: 'implicitDeny',
      decisiveStatement: null,
      blockedBy: null,
      trace: {
        outcome: 'deny',
        summary: 'Implicit deny: the request names a principal that does not exist in this account.',
        steps,
      },
      statementsEvaluated: 0,
      denyingStatements: 0,
      matchedPolicyIds: [],
      principal: null,
      policyCount: 0,
    };
  }

  const decision = evaluateRequest({
    identityPolicies: resolution.policies.map((policy) => policy.source),
    permissionsBoundary: resolution.boundary?.source ?? null,
    request: {
      principalArn: resolution.ref.arn,
      action: request.action,
      resourceArn: request.resourceArn,
      context: requestContext(request),
    },
  });

  const decisive = enrichDecision(decision, resolution);
  const bySource = new Map(
    [...resolution.policies, ...(resolution.boundary ? [resolution.boundary] : [])].map((policy) => [
      policy.policyId,
      policy,
    ]),
  );

  const steps: TraceStep[] = [];
  let stepNumber = 1;
  const push = (verdict: TraceStep['verdict'], source: string, detail: string): void => {
    steps.push({ step: stepNumber, verdict, source, detail });
    stepNumber += 1;
  };

  const groupText =
    resolution.groupNames.length > 0
      ? ` in ${resolution.groupNames.length} group${resolution.groupNames.length === 1 ? '' : 's'} (${resolution.groupNames.join(', ')})`
      : '';
  push(
    'skip',
    'Principal',
    `${resolution.ref.name} is a ${resolution.ref.kind}${groupText}; ${resolution.policies.length} policy document${
      resolution.policies.length === 1 ? '' : 's'
    } in scope${resolution.boundary ? ` plus the boundary ${resolution.boundary.name}` : ''}.`,
  );

  for (const entry of decision.trace) {
    const resolved = bySource.get(entry.policyId);
    if (entry.verdict === 'error') {
      push('error', `${entry.policyName}`, entry.reason);
      continue;
    }
    push(
      entry.verdict,
      statementLabel(entry.policyName, resolved?.attachment ?? 'managed', resolved?.via, entry.statementIndex, entry.sid),
      entry.reason,
    );
  }

  if (resolution.boundary) {
    const boundaryOutcome =
      decision.blockedBy === 'permissionsBoundary'
        ? 'does not allow this request, and a boundary can only narrow a permission, never grant one'
        : 'allows this request, so the boundary is satisfied';
    push(
      decision.blockedBy === 'permissionsBoundary' ? 'deny' : 'allow',
      `Permissions boundary ${resolution.boundary.name}`,
      `The permissions boundary ${boundaryOutcome}.`,
    );
  }

  push(
    decision.decision === 'allowed' ? 'allow' : 'deny',
    'Decision',
    decisionSummary(decision, request, resolution.ref.name, decisive, resolution.boundary?.name ?? null),
  );

  const matchedPolicyIds = Array.from(
    new Set(
      decision.trace
        .filter((entry) => entry.verdict === 'allow' || entry.verdict === 'deny')
        .map((entry) => entry.policyId),
    ),
  );

  return {
    request,
    decision: decision.decision,
    decisiveStatement: decisive,
    blockedBy: decision.blockedBy,
    trace: {
      outcome: decision.decision === 'allowed' ? 'allow' : 'deny',
      summary: decisionSummary(decision, request, resolution.ref.name, decisive, resolution.boundary?.name ?? null),
      steps,
    },
    statementsEvaluated: decision.statementsEvaluated,
    denyingStatements: decision.denyingStatements,
    matchedPolicyIds,
    principal: resolution.ref,
    policyCount: resolution.policies.length,
  };
}

export function findSampleRequest(state: IamState, id: string): SampleRequest | null {
  return state.sampleRequests.find((sample) => sample.id === id) ?? null;
}

/** Every request the simulator can replay: the tester's request plus the samples. */
export function allRequests(
  state: IamState,
): readonly { readonly id: string; readonly label: string; readonly request: AccessTestRequest }[] {
  return [
    { id: 'test', label: 'Access tester', request: state.test },
    ...state.sampleRequests.map((sample) => ({ id: sample.id, label: sample.label, request: sample.request })),
  ];
}

export function principalOptions(state: IamState): readonly PrincipalRef[] {
  return listPrincipals(state);
}
