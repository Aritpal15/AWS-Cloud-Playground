/**
 * IAM request evaluation.
 *
 * Public API:
 *  - `evaluateRequest({ identityPolicies, resourcePolicy?, permissionsBoundary?,
 *    sessionPolicies?, serviceControlPolicies?, request })` → `PolicyDecision`
 *  - `evaluateStatement(statement, request, kind, label)` → `StatementVerdict`
 *  - types `AccessRequest`, `PolicyDecision`, `StatementVerdict`, `PolicySourceKind`
 *
 * Decision rules, applied in this order (AWS's documented model):
 *  1. An explicit `Deny` anywhere — SCP, identity policy, resource policy,
 *     boundary or session policy — wins over every allow.
 *  2. A permissions boundary, a session policy or an SCP must contain an
 *     explicit allow of its own. Without one the request is implicitly denied:
 *     the effective permission is the intersection of all four.
 *  3. Otherwise the request is allowed when an identity policy **or** a resource
 *     policy allows it. (Real IAM requires both sides for cross-account access
 *     and only one side within an account; this library models the same-account
 *     rule and documents it in the trace.)
 *  4. Anything left is the implicit deny.
 *
 * The trace lists every statement that was evaluated, in order, with the verdict
 * it reached and the reason — plus one gate step per boundary, session policy
 * and SCP, and a final step that names the decision.
 */
import type { TraceResult, TraceStep } from '../types';
import { evaluateConditions, type ConditionContext, type ConditionEvaluation } from './conditions';
import { actionListMatches, resourceMatches, wildcardMatch } from './matching';
import type { PolicyDocument, PolicyEffect, PolicyStatement } from './policy';

export type PolicySourceKind = 'scp' | 'identity' | 'resource' | 'boundary' | 'session';

/** The request being authorised. `action` and `resource` plus any condition context. */
export interface AccessRequest extends ConditionContext {
  readonly action: string;
  readonly resource: string;
}

/** One statement, evaluated against the request. */
export interface StatementVerdict {
  readonly policyKind: PolicySourceKind;
  /** `Identity policy 1`, `Resource policy`, `Permissions boundary`, … */
  readonly policyLabel: string;
  readonly statementNumber: number;
  readonly sid?: string;
  readonly effect: PolicyEffect;
  /** True only when action, resource, principal and conditions all matched. */
  readonly applies: boolean;
  readonly actionMatched: boolean;
  readonly resourceMatched: boolean;
  readonly principalMatched: boolean;
  readonly conditionsMatched: boolean;
  readonly conditions: ConditionEvaluation;
  readonly reason: string;
}

export type Decision = 'allowed' | 'explicitDeny' | 'implicitDeny';

export interface PolicyDecision {
  readonly decision: Decision;
  /** The statement that decided the outcome; `null` for an implicit deny. */
  readonly decisiveStatement: StatementVerdict | null;
  readonly trace: TraceResult;
  readonly verdicts: readonly StatementVerdict[];
  /** Every condition this engine could not evaluate, de-duplicated. */
  readonly unsupportedConditions: readonly string[];
}

export interface EvaluateRequestInput {
  readonly identityPolicies: readonly PolicyDocument[];
  readonly resourcePolicy?: PolicyDocument | null;
  readonly permissionsBoundary?: PolicyDocument | null;
  readonly sessionPolicies?: readonly PolicyDocument[] | null;
  readonly serviceControlPolicies?: readonly PolicyDocument[] | null;
  readonly request: AccessRequest;
}

function describeList(field: string, values: readonly string[]): string {
  if (values.length === 1) return `${field} ${values[0] ?? ''}`;
  return `${field} [${values.join(', ')}]`;
}

/** True when a resource policy's Principal matches the calling identity. */
function checkPrincipal(statement: PolicyStatement, principalArn: string | undefined): boolean {
  const matches = (values: readonly string[]): boolean =>
    principalArn !== undefined &&
    values.some((value) => value === '*' || wildcardMatch(value, principalArn));

  if (statement.notPrincipals.length > 0) {
    if (principalArn === undefined) return false;
    return !statement.notPrincipals.some((entry) => matches(entry.values));
  }
  if (statement.principals.length === 0) return true;
  return statement.principals.some((entry) => matches(entry.values));
}

/** Evaluate one statement. Exported so the UI can show statement-by-statement detail. */
export function evaluateStatement(
  statement: PolicyStatement,
  request: AccessRequest,
  policyKind: PolicySourceKind,
  policyLabel: string,
): StatementVerdict {
  const conditions = evaluateConditions(statement.conditions, request);

  const actionMatched =
    statement.notActions.length > 0
      ? !actionListMatches(statement.notActions, request.action)
      : actionListMatches(statement.actions, request.action);

  const resourceMatched =
    statement.notResources.length > 0
      ? !resourceMatches(statement.notResources, request.resource)
      : statement.resources.length > 0
        ? resourceMatches(statement.resources, request.resource)
        : // A trust policy names no resource; nothing to check.
          true;

  const principalMatched = checkPrincipal(statement, request.principalArn);
  const conditionsMatched = conditions.satisfied;
  const applies = actionMatched && resourceMatched && principalMatched && conditionsMatched;

  const failures: string[] = [];
  if (!actionMatched) {
    failures.push(
      `${describeList(
        statement.notActions.length > 0 ? 'NotAction' : 'Action',
        statement.notActions.length > 0 ? statement.notActions : statement.actions,
      )} does not match ${request.action}`,
    );
  }
  if (!resourceMatched) {
    failures.push(
      `${describeList(
        statement.notResources.length > 0 ? 'NotResource' : 'Resource',
        statement.notResources.length > 0 ? statement.notResources : statement.resources,
      )} does not match ${request.resource}`,
    );
  }
  if (!principalMatched) {
    failures.push(
      request.principalArn
        ? `Principal does not include ${request.principalArn}`
        : 'the request names no principal for this resource policy to match',
    );
  }
  if (!conditionsMatched) {
    const unsupported = conditions.unsupported.length > 0 ? ` (${conditions.unsupported.join('; ')})` : '';
    failures.push(`conditions are not satisfied${unsupported}`);
  }

  const reason = applies
    ? `${statement.effect === 'Allow' ? 'Allows' : 'Denies'} ${request.action} on ${request.resource}`
    : `Does not apply: ${failures.join(', ')}`;

  return {
    policyKind,
    policyLabel,
    statementNumber: statement.number,
    sid: statement.sid,
    effect: statement.effect,
    applies,
    actionMatched,
    resourceMatched,
    principalMatched,
    conditionsMatched,
    conditions,
    reason,
  };
}

function collect(
  policies: readonly PolicyDocument[] | null | undefined,
  kind: PolicySourceKind,
  label: (index: number, policy: PolicyDocument) => string,
  request: AccessRequest,
): StatementVerdict[] {
  if (!policies) return [];
  const verdicts: StatementVerdict[] = [];
  policies.forEach((policy, index) => {
    const policyLabel = label(index, policy);
    for (const statement of policy.statements) {
      verdicts.push(evaluateStatement(statement, request, kind, policyLabel));
    }
  });
  return verdicts;
}

function allowsIn(
  verdicts: readonly StatementVerdict[],
  kind: PolicySourceKind,
): StatementVerdict | null {
  return verdicts.find((verdict) => verdict.policyKind === kind && verdict.applies && verdict.effect === 'Allow') ?? null;
}

function stepOf(verdict: StatementVerdict, index: number): TraceStep {
  const suffix = verdict.sid ? ` (${verdict.sid})` : '';
  return {
    step: index,
    verdict: verdict.applies ? (verdict.effect === 'Allow' ? 'allow' : 'deny') : 'skip',
    source: `${verdict.policyLabel} statement ${verdict.statementNumber}${suffix}`,
    detail: verdict.reason,
  };
}

function labelFor(kind: PolicySourceKind, index: number): string {
  switch (kind) {
    case 'scp':
      return `Service control policy ${index + 1}`;
    case 'identity':
      return `Identity policy ${index + 1}`;
    case 'resource':
      return 'Resource policy';
    case 'boundary':
      return 'Permissions boundary';
    case 'session':
      return `Session policy ${index + 1}`;
  }
}

/** Authorise one request against the configured policy layers. */
export function evaluateRequest(input: EvaluateRequestInput): PolicyDecision {
  const { request } = input;

  const verdicts: StatementVerdict[] = [
    ...collect(input.serviceControlPolicies, 'scp', (index) => labelFor('scp', index), request),
    ...collect(input.identityPolicies, 'identity', (index) => labelFor('identity', index), request),
    ...collect(
      input.resourcePolicy ? [input.resourcePolicy] : [],
      'resource',
      () => labelFor('resource', 0),
      request,
    ),
    ...collect(
      input.permissionsBoundary ? [input.permissionsBoundary] : [],
      'boundary',
      () => labelFor('boundary', 0),
      request,
    ),
    ...collect(input.sessionPolicies, 'session', (index) => labelFor('session', index), request),
  ];

  const unsupportedConditions = [
    ...new Set(verdicts.flatMap((verdict) => verdict.conditions.unsupported)),
  ];

  const steps: TraceStep[] = verdicts.map((verdict, index) => stepOf(verdict, index + 1));
  const addStep = (verdict: TraceStep['verdict'], source: string, detail: string): void => {
    steps.push({ step: steps.length + 1, verdict, source, detail });
  };

  const explicitDeny = verdicts.find((verdict) => verdict.applies && verdict.effect === 'Deny');
  if (explicitDeny) {
    addStep(
      'deny',
      'Final decision',
      `An explicit deny always wins: ${explicitDeny.policyLabel.toLowerCase()} statement ${explicitDeny.statementNumber}${explicitDeny.sid ? ` (${explicitDeny.sid})` : ''}.`,
    );
    return {
      decision: 'explicitDeny',
      decisiveStatement: explicitDeny,
      trace: {
        outcome: 'deny',
        summary: `Denied: ${explicitDeny.policyLabel} statement ${explicitDeny.statementNumber}${explicitDeny.sid ? ` (${explicitDeny.sid})` : ''} explicitly denies ${request.action} on ${request.resource}, and an explicit deny always wins.`,
        steps,
      },
      verdicts,
      unsupportedConditions,
    };
  }

  const layers: {
    readonly kind: PolicySourceKind;
    readonly label: string;
    readonly present: boolean;
  }[] = [
    {
      kind: 'scp',
      label: 'Service control policy',
      present: (input.serviceControlPolicies?.length ?? 0) > 0,
    },
    { kind: 'boundary', label: 'Permissions boundary', present: input.permissionsBoundary != null },
    { kind: 'session', label: 'Session policy', present: (input.sessionPolicies?.length ?? 0) > 0 },
  ];

  for (const layer of layers) {
    if (!layer.present) continue;
    const allowed = allowsIn(verdicts, layer.kind);
    addStep(
      allowed ? 'allow' : 'deny',
      layer.label,
      allowed
        ? `${layer.label} allows ${request.action} on ${request.resource}, so the intersection is not blocked here.`
        : `${layer.label} contains no statement that allows ${request.action} on ${request.resource}, so the intersection with it is empty.`,
    );
    if (!allowed) {
      return {
        decision: 'implicitDeny',
        decisiveStatement: null,
        trace: {
          outcome: 'deny',
          summary: `Denied: ${layer.label} does not allow ${request.action} on ${request.resource}. Permissions are the intersection of every layer, so nothing else can widen this.`,
          steps,
        },
        verdicts,
        unsupportedConditions,
      };
    }
  }

  const identityAllow = allowsIn(verdicts, 'identity');
  const resourceAllow = allowsIn(verdicts, 'resource');
  const granted = identityAllow ?? resourceAllow;

  if (granted) {
    addStep(
      'allow',
      'Final decision',
      `${granted.policyLabel} statement ${granted.statementNumber}${granted.sid ? ` (${granted.sid})` : ''} allows the action and every required layer agrees.`,
    );
    return {
      decision: 'allowed',
      decisiveStatement: granted,
      trace: {
        outcome: 'allow',
        summary: `Allowed: ${granted.policyLabel} statement ${granted.statementNumber}${granted.sid ? ` (${granted.sid})` : ''} allows ${request.action} on ${request.resource}.`,
        steps,
      },
      verdicts,
      unsupportedConditions,
    };
  }

  const conditionNote =
    unsupportedConditions.length > 0
      ? ` Conditions that could not be evaluated: ${unsupportedConditions.join('; ')}.`
      : '';
  addStep('deny', 'Final decision', 'No statement allows the request, so the implicit deny applies.');
  return {
    decision: 'implicitDeny',
    decisiveStatement: null,
    trace: {
      outcome: 'deny',
      summary: `Denied: no statement allows ${request.action} on ${request.resource}, so the request falls through to the implicit deny.${conditionNote}`,
      steps,
    },
    verdicts,
    unsupportedConditions,
  };
}
