/**
 * IAM simulator state.
 *
 * Everything here is plain JSON: no classes, no dates, no functions. The state
 * is what the workspace edits, what `evaluate` reads and what gets persisted.
 *
 * Design notes:
 *  - Policy documents are stored as text, exactly as the user typed them. That
 *    is the only way to teach parse errors without a second source of truth.
 *  - Who-has-what lives on the principal (attached policy ids, inline policies,
 *    boundary), and policy documents live once in `policies`. Renaming a policy
 *    therefore cannot leave a dangling reference behind.
 *  - `test` and `sampleRequests` are requests, not results. `evaluate` re-runs
 *    them every time, so a decision can never drift from the policies.
 */

export type PrincipalKind = 'user' | 'group' | 'role';

/** A named, reusable policy document — AWS managed or customer managed. */
export interface IamPolicy {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly origin: 'aws-managed' | 'customer-managed';
  /** The JSON text, as authored. May be invalid — that is a finding, not a crash. */
  readonly document: string;
}

/** A policy written for one principal only; it has no name in the account. */
export interface InlinePolicy {
  readonly id: string;
  readonly name: string;
  readonly document: string;
}

export interface Tag {
  readonly key: string;
  readonly value: string;
}

export interface IamUser {
  readonly id: string;
  readonly name: string;
  readonly path: string;
  readonly groupIds: readonly string[];
  readonly attachedPolicyIds: readonly string[];
  readonly inlinePolicies: readonly InlinePolicy[];
  readonly permissionsBoundaryPolicyId: string | null;
  readonly tags: readonly Tag[];
}

export interface IamGroup {
  readonly id: string;
  readonly name: string;
  readonly attachedPolicyIds: readonly string[];
  readonly inlinePolicies: readonly InlinePolicy[];
}

export interface IamRole {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly attachedPolicyIds: readonly string[];
  readonly inlinePolicies: readonly InlinePolicy[];
  readonly permissionsBoundaryPolicyId: string | null;
  /** The trust policy text. `Principal: "*"` here is the classic confused-deputy bug. */
  readonly assumeRolePolicyDocument: string;
  readonly maxSessionDurationHours: number;
}

/** One condition key/value pair supplied with a test request. */
export interface ConditionEntry {
  readonly key: string;
  readonly value: string;
}

/** A request as the user configures it in the access tester. */
export interface AccessTestRequest {
  readonly principalId: string;
  readonly action: string;
  readonly resourceArn: string;
  readonly sourceIp: string;
  readonly requestedRegion: string;
  /** Extra condition context, e.g. `s3:prefix`, `ec2:InstanceType`, tags. */
  readonly conditionKeys: readonly ConditionEntry[];
}

/** A named request the simulator always re-evaluates, so the four core cases exist from the start. */
export interface SampleRequest {
  readonly id: string;
  readonly label: string;
  readonly note: string;
  readonly request: AccessTestRequest;
}

export interface IamState {
  readonly users: readonly IamUser[];
  readonly groups: readonly IamGroup[];
  readonly roles: readonly IamRole[];
  readonly policies: readonly IamPolicy[];
  /** The request in the access tester. */
  readonly test: AccessTestRequest;
  /** Fixed sample requests: allowed by group, allowed inline, explicit deny, implicit deny. */
  readonly sampleRequests: readonly SampleRequest[];
}

/** A principal the access tester can choose. */
export interface PrincipalRef {
  readonly id: string;
  readonly kind: PrincipalKind;
  readonly name: string;
  readonly arn: string;
  readonly label: string;
}

/** One policy document in evaluation, with the name the trace shows. */
export interface ResolvedPolicyDocument {
  readonly id: string;
  readonly name: string;
  readonly text: string;
  readonly attachment: 'managed' | 'inline' | 'group' | 'role';
  /** Set for policies inherited from a group, so the trace can say which group. */
  readonly via?: string;
}
