/**
 * Policy rendering for the "view document" panel.
 *
 * Public API:
 *  - `toPolicyJson(policy)`              → a plain object in AWS's document shape
 *  - `renderPolicy(policy, options?)`    → pretty-printed JSON text
 *
 * The renderer's job is to turn the evaluated model back into the exact JSON a
 * learner would paste into the AWS console. It returns a **string** and a plain
 * object only: callers render it with a text node (`CodeBlock`/`JsonViewer`), so
 * nothing here can ever become markup and there is no `dangerouslySetInnerHTML`
 * anywhere in the flow.
 *
 * Single-value fields are rendered as strings, multi-value fields as arrays —
 * matching the AWS console's own output.
 */
import type {
  PolicyDocument,
  PolicyStatement,
  PrincipalEntry,
} from './policy';

/** `Principal` / `NotPrincipal` back to its AWS object shape. */
function principalsToJson(entries: readonly PrincipalEntry[]): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const entry of entries) {
    const key =
      entry.kind === 'aws'
        ? 'AWS'
        : entry.kind === 'service'
          ? 'Service'
          : entry.kind === 'federated'
            ? 'Federated'
            : 'CanonicalUser';
    out[key] = entry.values.length === 1 ? entry.values[0] : [...entry.values];
  }
  return out;
}

function listToJson(values: readonly string[]): string | string[] {
  return values.length === 1 ? (values[0] ?? '') : [...values];
}

function statementToJson(statement: PolicyStatement): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (statement.sid) out['Sid'] = statement.sid;
  out['Effect'] = statement.effect;

  if (statement.notActions.length > 0) out['NotAction'] = listToJson(statement.notActions);
  else if (statement.actions.length > 0) out['Action'] = listToJson(statement.actions);

  if (statement.notPrincipals.length > 0) {
    out['NotPrincipal'] = principalsToJson(statement.notPrincipals);
  } else if (statement.principals.length > 0) {
    out['Principal'] = principalsToJson(statement.principals);
  }

  if (statement.notResources.length > 0) out['NotResource'] = listToJson(statement.notResources);
  else if (statement.resources.length > 0) out['Resource'] = listToJson(statement.resources);

  const conditions: Record<string, Record<string, string | string[]>> = {};
  for (const [operator, keys] of Object.entries(statement.conditions)) {
    const entry: Record<string, string | string[]> = {};
    for (const [key, values] of Object.entries(keys)) {
      entry[key] = values.length === 1 ? (values[0] ?? '') : [...values];
    }
    conditions[operator] = entry;
  }
  if (Object.keys(conditions).length > 0) out['Condition'] = conditions;

  return out;
}

/** Plain JSON object in AWS's document shape. */
export function toPolicyJson(policy: PolicyDocument): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (policy.version) out['Version'] = policy.version;
  if (policy.id) out['Id'] = policy.id;
  out['Statement'] = policy.statements.map((statement) => statementToJson(statement));
  return out;
}

export interface RenderPolicyOptions {
  /** Spaces per level. Defaults to 2, like the AWS console. */
  readonly indent?: number;
}

/** Pretty-printed policy JSON. Always text; never markup. */
export function renderPolicy(policy: PolicyDocument, options: RenderPolicyOptions = {}): string {
  const indent = Number.isInteger(options.indent) && options.indent !== undefined ? options.indent : 2;
  return JSON.stringify(toPolicyJson(policy), null, Math.max(0, indent));
}
