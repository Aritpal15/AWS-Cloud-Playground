/**
 * Adapter over the shared IAM engine (`@simulation/iam`).
 *
 * The engine owns parsing, wildcard matching, condition operators and the
 * allow/deny/boundary decision. This module supplies the one thing the
 * simulator needs on top: attribution. The engine reports verdicts in the order
 * the policies were supplied, so this adapter maps each verdict back to the
 * `PolicySource` that produced it and returns the decisive statement with a
 * policy id and name the trace can print.
 *
 * Keeping this in one file means the workspace, the report and the tests all
 * read the same decision: there is no second policy engine in this simulator.
 */
import type { AccessRequest, ConditionContext, Decision, PolicyDocument, PolicyParseError, PolicyStatement, StatementVerdict } from '@simulation/iam';
import {
  actionMatches,
  arnMatches,
  evaluateRequest as evaluatePolicies,
  parsePolicyJson,
  renderPolicy,
} from '@simulation/iam';

export type {
  Decision,
  PolicyDocument,
  PolicyParseError,
  PolicyStatement,
  StatementVerdict,
};

export type PolicyEffect = 'Allow' | 'Deny';

/** Parse text from the policy editor. Errors name the statement and the field. */
export function parsePolicy(
  text: string,
): { readonly ok: true; readonly document: PolicyDocument } | { readonly ok: false; readonly errors: readonly PolicyParseError[] } {
  const result = parsePolicyJson(text);
  return result.ok ? { ok: true, document: result.policy } : { ok: false, errors: result.errors };
}

/** Pretty JSON for the "view document" panel. Always text, never markup. */
export function serializePolicy(document: PolicyDocument): string {
  return renderPolicy(document);
}

/** Action names are case-insensitive; `?` is exactly one character. */
export function matchesAction(pattern: string, action: string): boolean {
  return actionMatches(pattern, action);
}

/** ARNs are case-sensitive; `*` and `?` are the only wildcards. */
export function matchesResource(pattern: string, arn: string): boolean {
  return arnMatches(pattern, arn);
}

/* -------------------------------------------------------------------------- */
/* Attribution                                                                 */
/* -------------------------------------------------------------------------- */

/** One evaluable policy document, whatever attached it. */
export interface PolicySource {
  readonly id: string;
  readonly name: string;
  readonly document: PolicyDocument;
  /** Set when the stored text did not parse: the policy is skipped and said so. */
  readonly parseErrors?: readonly PolicyParseError[];
}

export type PolicyLayer = 'identity' | 'resourcePolicy' | 'permissionsBoundary';

export interface DecisiveStatement {
  readonly policyId: string;
  readonly policyName: string;
  readonly layer: PolicyLayer;
  readonly statementIndex: number;
  readonly sid: string | null;
  readonly effect: PolicyEffect;
}

export interface StatementTrace {
  readonly policyId: string;
  readonly policyName: string;
  readonly layer: PolicyLayer;
  readonly statementIndex: number;
  readonly sid: string | null;
  readonly effect: PolicyEffect;
  readonly verdict: 'allow' | 'deny' | 'skip' | 'error';
  readonly reason: string;
}

export interface AccessDecision {
  readonly decision: Decision;
  readonly decisiveStatement: DecisiveStatement | null;
  readonly blockedBy: PolicyLayer | null;
  readonly trace: readonly StatementTrace[];
  readonly statementsEvaluated: number;
  readonly denyingStatements: number;
  /** Statements whose condition an operator or key this engine cannot answer. */
  readonly unsupportedConditions: readonly string[];
}

export interface AccessRequestInput {
  readonly principalArn: string;
  readonly action: string;
  readonly resourceArn: string;
  readonly context: Readonly<Record<string, string>>;
}

export interface EvaluateRequestInput {
  readonly identityPolicies: readonly PolicySource[];
  readonly resourcePolicy?: PolicySource | null;
  readonly permissionsBoundary?: PolicySource | null;
  readonly request: AccessRequestInput;
}

/** Split a flat condition map into the engine's typed context. */
export function toConditionContext(context: Readonly<Record<string, string>>): ConditionContext {
  const values: Record<string, string> = {};
  const principalTags: Record<string, string> = {};
  let sourceIp: string | undefined;
  let principalArn: string | undefined;
  let requestedRegion: string | undefined;
  let currentTime: string | undefined;
  let s3Prefix: string | undefined;
  let ec2InstanceType: string | undefined;

  for (const [rawKey, value] of Object.entries(context)) {
    const key = rawKey.toLowerCase();
    switch (key) {
      case 'aws:sourceip':
        sourceIp = value;
        break;
      case 'aws:principalarn':
        principalArn = value;
        break;
      case 'aws:requestedregion':
        requestedRegion = value;
        break;
      case 'aws:currenttime':
        currentTime = value;
        break;
      case 's3:prefix':
        s3Prefix = value;
        break;
      case 'ec2:instancetype':
        ec2InstanceType = value;
        break;
      default: {
        if (key.startsWith('aws:principaltag/')) {
          principalTags[rawKey.slice('aws:PrincipalTag/'.length)] = value;
        } else {
          values[rawKey] = value;
        }
      }
    }
  }

  const request: ConditionContext = {
    ...(sourceIp === undefined ? {} : { sourceIp }),
    ...(principalArn === undefined ? {} : { principalArn }),
    ...(requestedRegion === undefined ? {} : { requestedRegion }),
    ...(currentTime === undefined ? {} : { currentTime }),
    ...(s3Prefix === undefined ? {} : { s3Prefix }),
    ...(ec2InstanceType === undefined ? {} : { ec2InstanceType }),
    ...(Object.keys(principalTags).length > 0 ? { principalTags } : {}),
    ...(Object.keys(values).length > 0 ? { values } : {}),
  };
  return request;
}

function layerForKind(kind: StatementVerdict['policyKind']): PolicyLayer {
  if (kind === 'boundary') return 'permissionsBoundary';
  if (kind === 'resource') return 'resourcePolicy';
  return 'identity';
}

/** Verdicts are emitted per policy, in the order the policies were supplied. */
function attribute(
  sources: readonly PolicySource[],
  kind: 'identity' | 'resource' | 'boundary',
  verdicts: readonly StatementVerdict[],
): readonly { source: PolicySource; verdict: StatementVerdict }[] {
  const ofKind = verdicts.filter((verdict) => verdict.policyKind === kind);
  const attributed: { source: PolicySource; verdict: StatementVerdict }[] = [];
  let cursor = 0;
  for (const source of sources) {
    for (const statement of source.document.statements) {
      const verdict = ofKind[cursor];
      cursor += 1;
      if (!verdict) break;
      if (verdict.statementNumber !== statement.number) continue;
      attributed.push({ source, verdict });
    }
  }
  return attributed;
}

/**
 * Evaluate one request. Delegates the decision to the shared engine and returns
 * it with per-statement attribution and the layer that blocked the request.
 */
export function evaluateRequest(input: EvaluateRequestInput): AccessDecision {
  const identitySources = input.identityPolicies.filter((source) => (source.parseErrors?.length ?? 0) === 0);
  const resourceSource = input.resourcePolicy && (input.resourcePolicy.parseErrors?.length ?? 0) === 0 ? input.resourcePolicy : null;
  const boundarySource =
    input.permissionsBoundary && (input.permissionsBoundary.parseErrors?.length ?? 0) === 0
      ? input.permissionsBoundary
      : null;

  const request: AccessRequest = {
    ...toConditionContext(input.request.context),
    principalArn: input.request.principalArn,
    action: input.request.action,
    resource: input.request.resourceArn,
  };

  const decision = evaluatePolicies({
    identityPolicies: identitySources.map((source) => source.document),
    resourcePolicy: resourceSource?.document ?? null,
    permissionsBoundary: boundarySource?.document ?? null,
    request,
  });

  const trace: StatementTrace[] = [];
  const pushParseFailures = (source: PolicySource | null, layer: PolicyLayer): void => {
    if (!source?.parseErrors?.length) return;
    const first = source.parseErrors[0];
    trace.push({
      policyId: source.id,
      policyName: source.name,
      layer,
      statementIndex: 0,
      sid: null,
      effect: 'Allow',
      verdict: 'error',
      reason: `${source.name} does not parse (${first?.path ?? 'Document'}: ${first?.message ?? 'invalid policy'}), so it grants nothing`,
    });
  };

  const identityAttributed = attribute(identitySources, 'identity', decision.verdicts);
  for (const source of input.identityPolicies) pushParseFailures(source, 'identity');

  const mapped: { entry: { source: PolicySource; verdict: StatementVerdict }; layer: PolicyLayer }[] = [
    ...identityAttributed.map((entry) => ({ entry, layer: 'identity' as const })),
    ...attribute(resourceSource ? [resourceSource] : [], 'resource', decision.verdicts).map((entry) => ({
      entry,
      layer: 'resourcePolicy' as const,
    })),
    ...attribute(boundarySource ? [boundarySource] : [], 'boundary', decision.verdicts).map((entry) => ({
      entry,
      layer: 'permissionsBoundary' as const,
    })),
  ];

  for (const { entry, layer } of mapped) {
    const { source, verdict } = entry;
    trace.push({
      policyId: source.id,
      policyName: source.name,
      layer,
      statementIndex: verdict.statementNumber,
      sid: verdict.sid ?? null,
      effect: verdict.effect,
      verdict: verdict.applies ? (verdict.effect === 'Allow' ? 'allow' : 'deny') : 'skip',
      reason: verdict.reason,
    });
  }

  pushParseFailures(resourceSource, 'resourcePolicy');
  pushParseFailures(boundarySource, 'permissionsBoundary');

  const decisive = decision.decisiveStatement;
  let decisiveStatement: DecisiveStatement | null = null;
  if (decisive) {
    const match = mapped.find((candidate) => candidate.entry.verdict === decisive);
    if (match) {
      decisiveStatement = {
        policyId: match.entry.source.id,
        policyName: match.entry.source.name,
        layer: layerForKind(decisive.policyKind),
        statementIndex: decisive.statementNumber,
        sid: decisive.sid ?? null,
        effect: decisive.effect,
      };
    }
  }

  let blockedBy: PolicyLayer | null = null;
  if (decision.decision === 'explicitDeny' && decisive) {
    blockedBy = layerForKind(decisive.policyKind);
  } else if (decision.decision === 'implicitDeny' && input.permissionsBoundary) {
    const boundaryAllows = mapped.some(
      (candidate) =>
        candidate.layer === 'permissionsBoundary' &&
        candidate.entry.verdict.applies &&
        candidate.entry.verdict.effect === 'Allow',
    );
    if (!boundaryAllows) blockedBy = 'permissionsBoundary';
  }

  return {
    decision: decision.decision,
    decisiveStatement,
    blockedBy,
    trace,
    statementsEvaluated: decision.verdicts.length,
    denyingStatements: decision.verdicts.filter((verdict) => verdict.effect === 'Deny').length,
    unsupportedConditions: decision.unsupportedConditions,
  };
}
