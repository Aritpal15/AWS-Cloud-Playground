/**
 * IAM condition evaluation.
 *
 * Public API:
 *  - `evaluateConditions(conditions, context)` → `ConditionEvaluation`
 *  - `resolveConditionKey(key, context)`       → `string[] | null`
 *  - `CONDITION_OPERATORS`                     — the operators this engine implements
 *  - types `PolicyConditions`, `ConditionContext`, `ConditionCheck`, `ConditionEvaluation`
 *
 * Rules modelled, matching AWS's documented behaviour:
 *  - Every operator block ANDs with the others, and every condition key inside a
 *    block ANDs too.
 *  - Multiple policy values (and multiple request values) are OR'd for positive
 *    operators.
 *  - Negated operators (`StringNotEquals`, `NotIpAddress`, `ArnNotLike`) hold
 *    when the key is absent from the request — AWS documents that a missing key
 *    satisfies a negated comparison.
 *  - `Null: "true"` requires the key to be absent, `Null: "false"` requires it
 *    to be present.
 *  - An unknown operator, an unknown condition key or a value that cannot be
 *    parsed is reported in `unsupported` and makes the whole block fail. Nothing
 *    silently passes: a request is never allowed because the engine did not
 *    understand the condition.
 *
 * Supported keys: `aws:SourceIp`, `aws:PrincipalArn`, `aws:PrincipalTag/<key>`,
 * `aws:RequestedRegion`, `aws:CurrentTime`, `s3:prefix`, `s3:x-amz-acl`,
 * `ec2:InstanceType`, plus anything the caller supplies in `context.values`.
 */
import { cidrContains, parseCidr, parseIpv4 } from '../net/ipv4';
import { arnMatches, wildcardMatch } from './matching';

/** `{ StringEquals: { 'aws:SourceIp': ['10.0.0.0/8'] } }` after parsing. */
export type PolicyConditions = Readonly<
  Record<string, Readonly<Record<string, readonly string[]>>>
>;

/** The request-side values a condition is evaluated against. */
export interface ConditionContext {
  readonly sourceIp?: string;
  readonly principalArn?: string;
  readonly principalTags?: Readonly<Record<string, string>>;
  readonly requestedRegion?: string;
  readonly s3Prefix?: string;
  /** `s3:x-amz-acl`, e.g. `private`. */
  readonly s3Acl?: string;
  readonly ec2InstanceType?: string;
  /** `aws:CurrentTime` — an ISO timestamp or epoch seconds. */
  readonly currentTime?: string;
  /** Any extra key the simulator wants to expose, e.g. `s3:max-keys`. */
  readonly values?: Readonly<Record<string, string | readonly string[]>>;
}

export type ConditionOperator =
  | 'StringEquals'
  | 'StringNotEquals'
  | 'StringLike'
  | 'StringEqualsIgnoreCase'
  | 'Bool'
  | 'IpAddress'
  | 'NotIpAddress'
  | 'ArnLike'
  | 'ArnNotLike'
  | 'NumericLessThan'
  | 'DateLessThan'
  | 'Null';

export const CONDITION_OPERATORS: readonly ConditionOperator[] = [
  'StringEquals',
  'StringNotEquals',
  'StringLike',
  'StringEqualsIgnoreCase',
  'Bool',
  'IpAddress',
  'NotIpAddress',
  'ArnLike',
  'ArnNotLike',
  'NumericLessThan',
  'DateLessThan',
  'Null',
];

const NEGATED_OPERATORS = new Set<string>(['StringNotEquals', 'NotIpAddress', 'ArnNotLike']);

const SUPPORTED_OPERATORS = new Set<string>(CONDITION_OPERATORS);

const PRINCIPAL_TAG_PREFIX = 'aws:principaltag/';

/** One `operator × key` evaluation, with a reason the UI can print. */
export interface ConditionCheck {
  readonly operator: string;
  readonly key: string;
  readonly policyValues: readonly string[];
  readonly requestValues: readonly string[];
  readonly satisfied: boolean;
  /** False when the operator, key or a value could not be evaluated. */
  readonly supported: boolean;
  readonly reason: string;
}

export interface ConditionEvaluation {
  /** True only when every check is supported and satisfied. */
  readonly satisfied: boolean;
  readonly checks: readonly ConditionCheck[];
  /** Human-readable list of what this engine could not evaluate. */
  readonly unsupported: readonly string[];
}

function lookupExtraKey(
  key: string,
  values: ConditionContext['values'],
): readonly string[] | null {
  if (!values) return null;
  const normalised = key.toLowerCase();
  for (const [entryKey, entryValue] of Object.entries(values)) {
    if (entryKey.toLowerCase() !== normalised) continue;
    if (typeof entryValue === 'string') return [entryValue];
    return entryValue;
  }
  return null;
}

/**
 * Request value(s) for a condition key, or `null` when the key itself is not
 * supported. An empty array means "known key, absent from this request".
 */
export function resolveConditionKey(
  key: string,
  context: ConditionContext,
): readonly string[] | null {
  const normalised = key.trim().toLowerCase();

  switch (normalised) {
    case 'aws:sourceip':
      return context.sourceIp ? [context.sourceIp] : [];
    case 'aws:principalarn':
      return context.principalArn ? [context.principalArn] : [];
    case 'aws:requestedregion':
      return context.requestedRegion ? [context.requestedRegion] : [];
    case 'aws:currenttime':
      return context.currentTime ? [context.currentTime] : [];
    case 's3:prefix':
      return context.s3Prefix ? [context.s3Prefix] : [];
    case 's3:x-amz-acl':
      return context.s3Acl ? [context.s3Acl] : [];
    case 'ec2:instancetype':
      return context.ec2InstanceType ? [context.ec2InstanceType] : [];
    default:
      break;
  }

  if (normalised.startsWith(PRINCIPAL_TAG_PREFIX)) {
    const tagKey = key.slice(PRINCIPAL_TAG_PREFIX.length).toLowerCase();
    const tags = context.principalTags;
    if (!tags) return [];
    for (const [entryKey, entryValue] of Object.entries(tags)) {
      if (entryKey.toLowerCase() === tagKey) return [entryValue];
    }
    return [];
  }

  return lookupExtraKey(key, context.values);
}

/** Parse `10.0.0.0/8` or `10.0.0.5` into a block the CIDR helpers understand. */
function asNetwork(text: string): string | null {
  const trimmed = text.trim();
  if (trimmed.length === 0) return null;
  if (trimmed.includes('/')) return parseCidr(trimmed) ? trimmed : null;
  return parseIpv4(trimmed) ? `${trimmed}/32` : null;
}

function toEpochMillis(text: string): number | null {
  const trimmed = text.trim();
  if (trimmed.length === 0) return null;
  if (/^\d+$/.test(trimmed)) return Number(trimmed) * 1000;
  const parsed = Date.parse(trimmed);
  return Number.isNaN(parsed) ? null : parsed;
}

/**
 * Positive comparison for one policy value against one request value.
 * `null` means the pair could not be evaluated (bad CIDR, number or date).
 */
function compare(operator: string, policyValue: string, requestValue: string): boolean | null {
  switch (operator) {
    case 'StringEquals':
    case 'StringNotEquals':
      return policyValue === requestValue;
    case 'StringEqualsIgnoreCase':
      return policyValue.toLowerCase() === requestValue.toLowerCase();
    case 'StringLike':
      return wildcardMatch(policyValue, requestValue, { caseInsensitive: true });
    case 'Bool':
      return policyValue.toLowerCase() === requestValue.toLowerCase();
    case 'IpAddress':
    case 'NotIpAddress': {
      const network = asNetwork(policyValue);
      if (!network || !parseIpv4(requestValue)) return null;
      return cidrContains(network, requestValue);
    }
    case 'ArnLike':
    case 'ArnNotLike':
      return arnMatches(policyValue, requestValue);
    case 'NumericLessThan': {
      const policyNumber = Number(policyValue.trim());
      const requestNumber = Number(requestValue.trim());
      if (!Number.isFinite(policyNumber) || !Number.isFinite(requestNumber)) return null;
      if (policyValue.trim().length === 0 || requestValue.trim().length === 0) return null;
      return requestNumber < policyNumber;
    }
    case 'DateLessThan': {
      const policyTime = toEpochMillis(policyValue);
      const requestTime = toEpochMillis(requestValue);
      if (policyTime === null || requestTime === null) return null;
      return requestTime < policyTime;
    }
    default:
      return null;
  }
}

function checkCondition(
  operator: string,
  key: string,
  policyValues: readonly string[],
  context: ConditionContext,
  unsupported: string[],
): ConditionCheck {
  const requestValues = resolveConditionKey(key, context);

  if (!SUPPORTED_OPERATORS.has(operator)) {
    unsupported.push(`Unsupported condition operator ${operator}`);
    return {
      operator,
      key,
      policyValues,
      requestValues: [],
      satisfied: false,
      supported: false,
      reason: `${operator} is not supported by this simulator, so the condition cannot pass`,
    };
  }

  if (requestValues === null) {
    unsupported.push(`Unknown condition key ${key}`);
    return {
      operator,
      key,
      policyValues,
      requestValues: [],
      satisfied: false,
      supported: false,
      reason: `${key} is not a condition key this simulator can resolve, so the condition cannot pass`,
    };
  }

  const absent = requestValues.length === 0;

  if (operator === 'Null') {
    const wantsAbsent = policyValues.some((value) => value.trim().toLowerCase() === 'true');
    const wantsPresent = policyValues.some((value) => value.trim().toLowerCase() === 'false');
    const satisfied = (wantsAbsent && absent) || (wantsPresent && !absent);
    return {
      operator,
      key,
      policyValues,
      requestValues,
      satisfied,
      supported: true,
      reason: satisfied
        ? `${key} ${absent ? 'is absent' : 'is present'}, which is what Null requires`
        : `${key} ${absent ? 'is absent' : 'is present'}, which Null rejects`,
    };
  }

  const negated = NEGATED_OPERATORS.has(operator);
  if (absent) {
    return {
      operator,
      key,
      policyValues,
      requestValues,
      satisfied: negated,
      supported: true,
      reason: negated
        ? `${key} is not in the request, and a negated operator holds when the key is absent`
        : `the request has no ${key}, so ${operator} cannot match`,
    };
  }

  let sawUnsupported = false;
  const pairs: { policyValue: string; requestValue: string; matched: boolean }[] = [];
  for (const requestValue of requestValues) {
    for (const policyValue of policyValues) {
      const matched = compare(operator, policyValue, requestValue);
      if (matched === null) {
        sawUnsupported = true;
        continue;
      }
      pairs.push({ policyValue, requestValue, matched });
    }
  }

  if (sawUnsupported) {
    unsupported.push(`${operator} cannot compare ${key} with ${policyValues.join(', ')}`);
    return {
      operator,
      key,
      policyValues,
      requestValues,
      satisfied: false,
      supported: false,
      reason: `${operator} cannot parse ${key}="${requestValues.join(', ')}" against ${policyValues.join(', ')}`,
    };
  }

  const anyMatch = pairs.some((pair) => pair.matched);
  const satisfied = negated ? !anyMatch : anyMatch;
  const sample = pairs[0];
  const detail = sample
    ? `${key}="${sample.requestValue}" ${sample.matched ? 'matches' : 'does not match'} ${sample.policyValue}`
    : `${key} has no comparable values`;

  return {
    operator,
    key,
    policyValues,
    requestValues,
    satisfied,
    supported: true,
    reason: satisfied ? `${operator}: ${detail}` : `${operator} fails: ${detail}`,
  };
}

/** Evaluate a whole condition block. An absent block is satisfied. */
export function evaluateConditions(
  conditions: PolicyConditions | undefined | null,
  context: ConditionContext,
): ConditionEvaluation {
  const checks: ConditionCheck[] = [];
  const unsupported: string[] = [];

  if (!conditions) return { satisfied: true, checks, unsupported };

  for (const [operator, keys] of Object.entries(conditions)) {
    for (const [key, policyValues] of Object.entries(keys)) {
      checks.push(checkCondition(operator, key, policyValues, context, unsupported));
    }
  }

  return {
    satisfied: unsupported.length === 0 && checks.every((check) => check.satisfied),
    checks,
    unsupported,
  };
}
