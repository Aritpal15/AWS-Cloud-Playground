/**
 * Reading IAM policy documents from state.
 *
 * This is deliberately *not* an evaluator. It reads the authored JSON back so a
 * scenario can say "an allow statement scoped to a prefix exists", which is a
 * statement about configuration. Whether a request is allowed stays the IAM
 * simulator's job: those checks read its report instead.
 */
import { isRecord, readRecords, readString } from './records';

export interface PolicyStatementView {
  readonly effect: 'Allow' | 'Deny';
  readonly actions: readonly string[];
  readonly resources: readonly string[];
  readonly principals: readonly string[];
  /** True when the statement names a service principal such as `ec2.amazonaws.com`. */
  readonly servicePrincipals: readonly string[];
}

function toList(value: unknown): readonly string[] {
  if (typeof value === 'string') return [value];
  if (!Array.isArray(value)) return [];
  return value.filter((entry): entry is string => typeof entry === 'string');
}

function principalsOf(value: unknown): { principals: string[]; services: string[] } {
  if (typeof value === 'string') return { principals: [value], services: [] };
  if (!isRecord(value)) return { principals: [], services: [] };

  const aws = toList(value.AWS).flatMap((entry) =>
    // AWS accepts both `{"AWS": ["arn", …]}` and `{"AWS": "arn"}`, and a comma
    // separated string. Split on commas so a list written as one string reads.
    entry.split(',').map((part) => part.trim()).filter((part) => part.length > 0),
  );
  const services = [
    ...toList(value.Service),
    ...toList(value.Federated),
  ];
  return { principals: aws, services };
}

/** Every statement in a policy document, or an empty list when it does not parse. */
export function policyStatements(document: string): readonly PolicyStatementView[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(document);
  } catch {
    return [];
  }
  if (!isRecord(parsed)) return [];

  const raw = Array.isArray(parsed.Statement)
    ? parsed.Statement
    : isRecord(parsed.Statement)
      ? [parsed.Statement]
      : [];

  return raw.filter(isRecord).map((statement) => {
    const { principals, services } = principalsOf(statement.Principal);
    return {
      effect: statement.Effect === 'Deny' ? 'Deny' : 'Allow',
      actions: toList(statement.Action ?? statement.NotAction),
      resources: toList(statement.Resource ?? statement.NotResource),
      principals,
      servicePrincipals: services,
    };
  });
}

/** The principal record in `users`, `groups` or `roles`, with its kind. */
export function findPrincipalRecord(
  state: unknown,
  principalId: string,
): { readonly kind: 'user' | 'group' | 'role'; readonly record: Record<string, unknown> } | null {
  for (const kind of ['user', 'group', 'role'] as const) {
    const collection = kind === 'user' ? 'users' : kind === 'group' ? 'groups' : 'roles';
    for (const record of readRecords(state, collection)) {
      if (readString(record, 'id') === principalId) return { kind, record };
    }
  }
  return null;
}

/**
 * The documents attached to one principal: managed policies by id, then inline
 * policies. Group inheritance is not resolved here — the IAM report already
 * covers inheritance, and a scenario that needs it asks the report.
 */
export function attachedDocuments(state: unknown, principalId: string): readonly string[] {
  const found = findPrincipalRecord(state, principalId);
  if (!found) return [];

  const policies = readRecords(state, 'policies');
  const documents: string[] = [];

  const attached = Array.isArray(found.record.attachedPolicyIds)
    ? found.record.attachedPolicyIds.filter((id): id is string => typeof id === 'string')
    : [];
  for (const policyId of attached) {
    const policy = policies.find((entry) => readString(entry, 'id') === policyId);
    const document = policy ? readString(policy, 'document') : null;
    if (document) documents.push(document);
  }

  const inline = readRecords(found.record, 'inlinePolicies');
  for (const policy of inline) {
    const document = readString(policy, 'document');
    if (document) documents.push(document);
  }

  return documents;
}

/** Every statement attached to one principal. */
export function attachedStatements(
  state: unknown,
  principalId: string,
): readonly PolicyStatementView[] {
  return attachedDocuments(state, principalId).flatMap(policyStatements);
}

/** All actions named by allow statements, across the account's policy documents. */
export function allowedActions(state: unknown): readonly string[] {
  return readRecords(state, 'policies')
    .flatMap((policy) => policyStatements(readString(policy, 'document') ?? ''))
    .filter((statement) => statement.effect === 'Allow')
    .flatMap((statement) => statement.actions);
}
