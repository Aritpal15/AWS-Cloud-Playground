/**
 * IAM policy document parser.
 *
 * Public API:
 *  - `parsePolicy(raw)`        → `{ ok: true, policy } | { ok: false, errors }`
 *  - `parsePolicyJson(text)`   → same, for the editor's raw JSON panel
 *  - `formatParseError(error)` — `Statement 2: Resource must be a string or array of strings`
 *
 * The parser is deliberately forgiving about *shape* (single values vs arrays,
 * effect casing, condition value types) and strict about *types*: a statement
 * that cannot be evaluated produces an error naming the statement number, so the
 * UI can point at the exact line the user has to fix. Conditions are not
 * validated against a list of operators here — `conditions.ts` reports unknown
 * operators and keys at evaluation time, because an unknown operator must never
 * silently pass.
 *
 * The model keeps both the positive and the negated form of every list
 * (`actions` / `notActions`, `resources` / `notResources`, `principals` /
 * `notPrincipals`). Exactly one side is populated; the other is empty.
 */
import type { PolicyConditions } from './conditions';

export type PolicyEffect = 'Allow' | 'Deny';

/** One `Principal` / `NotPrincipal` entry, normalised to values. */
export interface PrincipalEntry {
  readonly kind: 'aws' | 'service' | 'federated' | 'canonical';
  readonly values: readonly string[];
}

export interface PolicyStatement {
  /** 1-based position in the document, matching the message the user sees. */
  readonly number: number;
  readonly sid?: string;
  readonly effect: PolicyEffect;
  /** Empty when the statement uses `NotAction`. */
  readonly actions: readonly string[];
  readonly notActions: readonly string[];
  /** Empty when the statement uses `NotResource` or is a trust policy. */
  readonly resources: readonly string[];
  readonly notResources: readonly string[];
  readonly principals: readonly PrincipalEntry[];
  readonly notPrincipals: readonly PrincipalEntry[];
  readonly conditions: PolicyConditions;
}

export interface PolicyDocument {
  readonly version?: string;
  readonly id?: string;
  readonly statements: readonly PolicyStatement[];
}

export interface PolicyParseError {
  /** `Document` or `Statement 2`. */
  readonly path: string;
  readonly message: string;
}

export type PolicyParseResult =
  | { readonly ok: true; readonly policy: PolicyDocument }
  | { readonly ok: false; readonly errors: readonly PolicyParseError[] };

const KNOWN_VERSIONS = ['2012-10-17', '2008-10-17'];
const PRINCIPAL_KINDS: Readonly<Record<string, PrincipalEntry['kind']>> = {
  aws: 'aws',
  service: 'service',
  federated: 'federated',
  canonicaluser: 'canonical',
  'canonical user': 'canonical',
};

/** `Statement 2: Resource must be a string or array of strings` */
export function formatParseError(error: PolicyParseError): string {
  return `${error.path}: ${error.message}`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function statementPath(number: number): string {
  return `Statement ${number}`;
}

/**
 * Reads a `string | string[]` field. Returns `null` and pushes an error when the
 * field is present but not a string or an array of strings.
 */
function readStringList(
  value: unknown,
  field: string,
  number: number,
  errors: PolicyParseError[],
): readonly string[] | null {
  const message = `${field} must be a string or array of strings`;
  if (typeof value === 'string') return value.length > 0 ? [value] : null;
  if (Array.isArray(value)) {
    if (value.length === 0) {
      errors.push({ path: statementPath(number), message: `${field} must not be empty` });
      return null;
    }
    if (!value.every((entry): entry is string => typeof entry === 'string' && entry.length > 0)) {
      errors.push({ path: statementPath(number), message });
      return null;
    }
    return value;
  }
  errors.push({ path: statementPath(number), message });
  return null;
}

function readPrincipals(
  value: unknown,
  field: string,
  number: number,
  errors: PolicyParseError[],
): readonly PrincipalEntry[] | null {
  if (value === '*') return [{ kind: 'aws', values: ['*'] }];

  if (!isRecord(value)) {
    errors.push({
      path: statementPath(number),
      message: `${field} must be "*" or an object keyed by AWS, Service, Federated or CanonicalUser`,
    });
    return null;
  }

  const entries: PrincipalEntry[] = [];
  for (const [rawKey, rawValues] of Object.entries(value)) {
    const kind = PRINCIPAL_KINDS[rawKey.toLowerCase()];
    if (!kind) {
      errors.push({
        path: statementPath(number),
        message: `${field} key "${rawKey}" must be AWS, Service, Federated or CanonicalUser`,
      });
      return null;
    }
    const values = readStringList(rawValues, `${field}.${rawKey}`, number, errors);
    if (values === null) return null;
    entries.push({ kind, values });
  }

  if (entries.length === 0) {
    errors.push({
      path: statementPath(number),
      message: `${field} must name at least one principal`,
    });
    return null;
  }
  return entries;
}

function readConditions(
  value: unknown,
  number: number,
  errors: PolicyParseError[],
): PolicyConditions | null {
  if (value === undefined) return {};

  if (!isRecord(value)) {
    errors.push({
      path: statementPath(number),
      message: 'Condition must be an object of operators',
    });
    return null;
  }

  const conditions: Record<string, Record<string, readonly string[]>> = {};
  for (const [operator, rawKeys] of Object.entries(value)) {
    if (!isRecord(rawKeys)) {
      errors.push({
        path: statementPath(number),
        message: `Condition operator ${operator} must map condition keys to values`,
      });
      return null;
    }
    const keys: Record<string, readonly string[]> = {};
    for (const [key, rawValues] of Object.entries(rawKeys)) {
      const normalised: string[] = [];
      const source = Array.isArray(rawValues) ? rawValues : [rawValues];
      const valid = source.every((entry) => {
        if (typeof entry === 'string') {
          normalised.push(entry);
          return true;
        }
        if (typeof entry === 'number' && Number.isFinite(entry)) {
          normalised.push(String(entry));
          return true;
        }
        if (typeof entry === 'boolean') {
          normalised.push(entry ? 'true' : 'false');
          return true;
        }
        return false;
      });
      if (!valid) {
        errors.push({
          path: statementPath(number),
          message: `Condition values for ${operator} must be a string, number, boolean or array of those`,
        });
        return null;
      }
      keys[key] = normalised;
    }
    conditions[operator] = keys;
  }

  return conditions;
}

function parseStatement(
  raw: unknown,
  number: number,
  errors: PolicyParseError[],
): PolicyStatement | null {
  if (!isRecord(raw)) {
    errors.push({ path: statementPath(number), message: 'Statement must be an object' });
    return null;
  }

  const before = errors.length;

  let sid: string | undefined;
  if (raw['Sid'] !== undefined) {
    if (typeof raw['Sid'] !== 'string' || !/^[A-Za-z0-9]*$/.test(raw['Sid'])) {
      errors.push({ path: statementPath(number), message: 'Sid must contain only letters and digits' });
    } else {
      sid = raw['Sid'];
    }
  }

  const rawEffect = raw['Effect'];
  const effect =
    typeof rawEffect === 'string' && /^allow$/i.test(rawEffect)
      ? 'Allow'
      : typeof rawEffect === 'string' && /^deny$/i.test(rawEffect)
        ? 'Deny'
        : null;
  if (effect === null) {
    errors.push({ path: statementPath(number), message: 'Effect must be "Allow" or "Deny"' });
  }

  const hasAction = raw['Action'] !== undefined;
  const hasNotAction = raw['NotAction'] !== undefined;
  let actions: readonly string[] = [];
  let notActions: readonly string[] = [];
  if (hasAction && hasNotAction) {
    errors.push({ path: statementPath(number), message: 'Action and NotAction cannot both be set' });
  } else if (!hasAction && !hasNotAction) {
    errors.push({ path: statementPath(number), message: 'Action or NotAction is required' });
  } else {
    const list = readStringList(
      hasAction ? raw['Action'] : raw['NotAction'],
      hasAction ? 'Action' : 'NotAction',
      number,
      errors,
    );
    if (list) {
      if (hasAction) actions = list;
      else notActions = list;
    }
  }

  const hasResource = raw['Resource'] !== undefined;
  const hasNotResource = raw['NotResource'] !== undefined;
  let resources: readonly string[] = [];
  let notResources: readonly string[] = [];
  const hasPrincipal = raw['Principal'] !== undefined || raw['NotPrincipal'] !== undefined;
  if (hasResource && hasNotResource) {
    errors.push({
      path: statementPath(number),
      message: 'Resource and NotResource cannot both be set',
    });
  } else if (!hasResource && !hasNotResource) {
    // A trust policy (AssumeRole) names a Principal and no Resource.
    if (!hasPrincipal) {
      errors.push({ path: statementPath(number), message: 'Resource or NotResource is required' });
    }
  } else {
    const list = readStringList(
      hasResource ? raw['Resource'] : raw['NotResource'],
      hasResource ? 'Resource' : 'NotResource',
      number,
      errors,
    );
    if (list) {
      if (hasResource) resources = list;
      else notResources = list;
    }
  }

  const hasNotPrincipal = raw['NotPrincipal'] !== undefined;
  let principals: readonly PrincipalEntry[] = [];
  let notPrincipals: readonly PrincipalEntry[] = [];
  if (hasPrincipal) {
    if (hasNotPrincipal && raw['Principal'] !== undefined) {
      errors.push({
        path: statementPath(number),
        message: 'Principal and NotPrincipal cannot both be set',
      });
    } else {
      const list = readPrincipals(
        hasNotPrincipal ? raw['NotPrincipal'] : raw['Principal'],
        hasNotPrincipal ? 'NotPrincipal' : 'Principal',
        number,
        errors,
      );
      if (list) {
        if (hasNotPrincipal) notPrincipals = list;
        else principals = list;
      }
    }
  }

  const conditions = readConditions(raw['Condition'], number, errors);

  if (errors.length > before || effect === null || conditions === null) return null;

  return {
    number,
    sid,
    effect,
    actions,
    notActions,
    resources,
    notResources,
    principals,
    notPrincipals,
    conditions,
  };
}

/** Parse an already-decoded policy document. Never throws. */
export function parsePolicy(raw: unknown): PolicyParseResult {
  const errors: PolicyParseError[] = [];

  if (!isRecord(raw)) {
    return {
      ok: false,
      errors: [{ path: 'Document', message: 'Policy must be a JSON object' }],
    };
  }

  let version: string | undefined;
  if (raw['Version'] !== undefined) {
    if (typeof raw['Version'] !== 'string' || !KNOWN_VERSIONS.includes(raw['Version'])) {
      errors.push({
        path: 'Document',
        message: `Version must be one of ${KNOWN_VERSIONS.map((entry) => `"${entry}"`).join(', ')}`,
      });
    } else {
      version = raw['Version'];
    }
  }

  const id = typeof raw['Id'] === 'string' ? raw['Id'] : undefined;

  const rawStatements = raw['Statement'];
  const statementList = Array.isArray(rawStatements) ? rawStatements : [rawStatements];
  if (rawStatements === undefined || rawStatements === null) {
    return {
      ok: false,
      errors: [
        ...errors,
        { path: 'Document', message: 'Statement must be an object or an array of statements' },
      ],
    };
  }
  if (!Array.isArray(rawStatements) && !isRecord(rawStatements)) {
    return {
      ok: false,
      errors: [
        ...errors,
        { path: 'Document', message: 'Statement must be an object or an array of statements' },
      ],
    };
  }
  if (Array.isArray(rawStatements) && rawStatements.length === 0) {
    return {
      ok: false,
      errors: [
        ...errors,
        { path: 'Document', message: 'Statement must contain at least one statement' },
      ],
    };
  }

  const statements: PolicyStatement[] = [];
  statementList.forEach((entry, index) => {
    const statement = parseStatement(entry, index + 1, errors);
    if (statement) statements.push(statement);
  });

  if (errors.length > 0) return { ok: false, errors };
  return { ok: true, policy: { version, id, statements } };
}

/** Parse raw JSON text (the editor's textarea). Never throws. */
export function parsePolicyJson(text: string): PolicyParseResult {
  let decoded: unknown;
  try {
    decoded = JSON.parse(text) as unknown;
  } catch (error) {
    const detail = error instanceof Error ? error.message : 'unknown error';
    return {
      ok: false,
      errors: [{ path: 'Document', message: `Policy is not valid JSON: ${detail}` }],
    };
  }
  return parsePolicy(decoded);
}
