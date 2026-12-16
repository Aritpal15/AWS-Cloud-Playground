/**
 * The IAM report: what is true about this account, what to fix, and the
 * numbers that summarise it.
 *
 * Pure apart from `evaluatedAt` (the contract's `SimulationResult` requires a
 * timestamp and the lab shell does not stamp it) — the same state always
 * produces the same findings, metrics and headline.
 */
import { formatCount } from '@lib/format';
import type { Finding, Metric, Severity, SimulationResult } from '@simulation/types';
import {
  ACTION_OPTIONS,
  allRequests,
  evaluateAccess,
  policyParseErrors,
  resolvePrincipal,
  type AccessEvaluation,
} from './access';
import { parsePolicy } from './engine';
import { findPolicy, listPrincipals } from './state';
import type { IamPolicy, IamState } from './types';

const DOCS = {
  policies: 'https://docs.aws.amazon.com/IAM/latest/UserGuide/access_policies.html',
  boundary: 'https://docs.aws.amazon.com/IAM/latest/UserGuide/access_policies_boundaries.html',
  deny: 'https://docs.aws.amazon.com/IAM/latest/UserGuide/reference_policies_evaluation-logic.html',
  trust: 'https://docs.aws.amazon.com/IAM/latest/UserGuide/confused-deputy.html',
  leastPrivilege: 'https://docs.aws.amazon.com/IAM/latest/UserGuide/best-practices.html',
};

interface StatementSummary {
  readonly effect: 'Allow' | 'Deny';
  readonly actions: readonly string[];
  readonly resources: readonly string[];
  readonly number: number;
  readonly sid: string | null;
  readonly principals: readonly string[];
}

function statementsOf(policy: IamPolicy): readonly StatementSummary[] {
  const parsed = parsePolicy(policy.document);
  if (!parsed.ok) return [];
  return parsed.document.statements.map((statement) => ({
    effect: statement.effect,
    actions: statement.actions,
    resources: statement.resources,
    number: statement.number,
    sid: statement.sid ?? null,
    principals: statement.principals.flatMap((entry) => [...entry.values]),
  }));
}

function finding(
  id: string,
  area: Finding['area'],
  severity: Severity,
  title: string,
  detail: string,
  extras: Partial<Pick<Finding, 'fix' | 'resourceName' | 'evidence' | 'docsUrl'>> = {},
): Finding {
  return { id, area, severity, title, detail, ...extras };
}

/** Every principal for whom a request has been run, with the policies that matched. */
function usageByPrincipal(state: IamState): Map<string, Set<string>> {
  const usage = new Map<string, Set<string>>();
  for (const request of allRequests(state)) {
    const evaluation = evaluateAccess(state, request.request);
    if (!evaluation.principal) continue;
    const matched = usage.get(evaluation.principal.id) ?? new Set<string>();
    for (const policyId of evaluation.matchedPolicyIds) matched.add(policyId);
    usage.set(evaluation.principal.id, matched);
  }
  return usage;
}

function wildcardFindings(state: IamState): Finding[] {
  const findings: Finding[] = [];

  for (const policy of state.policies) {
    const statements = statementsOf(policy);
    const allowAll = statements.find(
      (statement) =>
        statement.effect === 'Allow' &&
        statement.actions.includes('*') &&
        statement.resources.includes('*'),
    );
    if (allowAll) {
      findings.push(
        finding(
          `iam:security:wildcard-admin:${policy.name}`,
          'security',
          'critical',
          `${policy.name} grants every action on every resource`,
          `Statement ${allowAll.number} allows Action * on Resource *, so any principal this policy is attached to can read, write, delete and re-permission anything in the account. Every action included in a future AWS service is granted the moment it ships. Why it matters: one stolen credential becomes a full account takeover, and nothing in the policy says no.`,
          {
            fix: `Replace Action * with the actions the principal actually calls, and scope Resource to the ARNs it needs.`,
            resourceName: policy.name,
            evidence: [
              { label: 'Statement', value: String(allowAll.number) },
              { label: 'Action', value: '*' },
              { label: 'Resource', value: '*' },
            ],
            docsUrl: DOCS.leastPrivilege,
          },
        ),
      );
    }

    const serviceWildcards = new Set<string>();
    for (const statement of statements) {
      if (statement.effect !== 'Allow') continue;
      for (const action of statement.actions) {
        if (/^[a-z0-9-]+:\*$/.test(action)) serviceWildcards.add(action);
      }
    }
    if (serviceWildcards.size > 0) {
      const list = [...serviceWildcards].join(', ');
      findings.push(
        finding(
          `iam:security:service-wildcard:${policy.name}`,
          'security',
          'high',
          `${policy.name} grants whole services with wildcards`,
          `${list} grants every current and future API of that service, including actions that create, delete or re-permission resources. Why it matters: the grant keeps growing as AWS adds APIs, so least privilege decays without anyone editing the policy.`,
          {
            fix: `List the API actions the principal uses instead of ${list}.`,
            resourceName: policy.name,
            evidence: [{ label: 'Wildcard actions', value: list }],
            docsUrl: DOCS.leastPrivilege,
          },
        ),
      );
    }

    const writeVerbs = /^(Put|Delete|Create|Update|Attach|Detach|Modify|Terminate|Run|Set|Remove|Add)/;
    const wideResource = statements.find(
      (statement) =>
        statement.effect === 'Allow' &&
        statement.resources.includes('*') &&
        statement.actions.some((action) => {
          if (action === '*' || action.endsWith(':*')) return false;
          const verb = action.split(':')[1] ?? '';
          return writeVerbs.test(verb);
        }),
    );
    if (wideResource) {
      findings.push(
        finding(
          `iam:security:wildcard-resource:${policy.name}`,
          'security',
          'medium',
          `${policy.name} allows ${wideResource.actions.join(', ')} on every resource`,
          `Statement ${wideResource.number} names a specific action but Resource *, so the allow reaches every bucket, queue and instance in the account — including ones created later. Why it matters: the action is narrow but the reach is not, so a misfired call can touch production data the principal never needed.`,
          {
            fix: 'Scope Resource to the ARNs the principal reads or writes.',
            resourceName: policy.name,
            evidence: [
              { label: 'Statement', value: String(wideResource.number) },
              { label: 'Actions', value: wideResource.actions.join(', ') },
              { label: 'Resource', value: '*' },
            ],
            docsUrl: DOCS.policies,
          },
        ),
      );
    }
  }

  for (const role of state.roles) {
    const parsed = parsePolicy(role.assumeRolePolicyDocument);
    if (!parsed.ok) continue;
    const open = parsed.document.statements.find(
      (statement) =>
        statement.effect === 'Allow' &&
        statement.principals.some((entry) => entry.values.some((principal) => principal === '*')),
    );
    if (open) {
      findings.push(
        finding(
          `iam:security:open-trust-policy:${role.name}`,
          'security',
          'critical',
          `${role.name} can be assumed by any AWS principal`,
          `The trust policy allows Principal * to call sts:AssumeRole on this role. Any AWS account in the world that knows the role ARN can assume it and inherit every permission attached to it. Why it matters: this is the confused-deputy pattern — a third party uses your role's permissions without ever holding your credentials.`,
          {
            fix: 'Trust one specific account, role or service principal, and require an ExternalId when the caller is a third party.',
            resourceName: role.name,
            evidence: [{ label: 'Trust principal', value: 'AWS: *' }],
            docsUrl: DOCS.trust,
          },
        ),
      );
    }
  }

  return findings;
}

function isPrivilegedRole(state: IamState, roleId: string): boolean {
  const resolution = resolvePrincipal(state, roleId);
  if (!resolution) return false;
  return resolution.policies.some((policy) =>
    policy.source.document.statements.some(
      (statement) =>
        statement.effect === 'Allow' &&
        (statement.actions.includes('*') || statement.actions.some((action) => /^[a-z0-9-]+:\*$/.test(action))),
    ),
  );
}

function boundaryFindings(state: IamState): Finding[] {
  const findings: Finding[] = [];
  for (const role of state.roles) {
    if (role.permissionsBoundaryPolicyId !== null) continue;
    if (!isPrivilegedRole(state, role.id)) continue;
    findings.push(
      finding(
        `iam:security:missing-boundary:${role.name}`,
        'security',
        'high',
        `${role.name} has elevated permissions and no permissions boundary`,
        `The role can create, modify and delete resources through wildcard grants, and nothing caps the maximum permission it can ever have. Why it matters: a permissions boundary is the one control that survives a badly written policy — without it, a single mistaken attachment hands out account-wide power.`,
        {
          fix: `Attach a permissions boundary that lists the largest set of actions this role could ever need.`,
          resourceName: role.name,
          evidence: [{ label: 'Permissions boundary', value: 'none' }],
          docsUrl: DOCS.boundary,
        },
      ),
    );
  }
  return findings;
}

function denyShadowFindings(state: IamState): Finding[] {
  const findings: Finding[] = [];
  const principals = listPrincipals(state);

  for (const principal of principals) {
    const resolution = resolvePrincipal(state, principal.id);
    if (!resolution) continue;
    const denial = resolution.policies.find((policy) =>
      policy.source.document.statements.some((statement) => statement.effect === 'Deny'),
    );
    if (!denial) continue;

    const blocked = ACTION_OPTIONS.map((option) => ({
      action: option.action,
      resource: option.resource,
      evaluation: evaluateAccess(state, {
        principalId: principal.id,
        action: option.action,
        resourceArn: option.resource,
        sourceIp: '203.0.113.24',
        requestedRegion: 'us-east-1',
        conditionKeys: [],
      }),
    })).find(
      (entry) =>
        entry.evaluation.decision === 'explicitDeny' &&
        entry.evaluation.matchedPolicyIds.some((policyId) => policyId !== denial.policyId),
    );
    if (!blocked) continue;

    const decisive = blocked.evaluation.decisiveStatement;
    findings.push(
      finding(
        `iam:permission:explicit-deny:${principal.name}:${denial.name}`,
        'permission',
        'info',
        `${denial.name} denies what another policy allows for ${principal.name}`,
        `Statement ${decisive?.statementIndex ?? 0} of ${denial.name} denies ${blocked.action}, and IAM checks every deny before it considers an allow, so the request fails even though another attached policy grants it. Why it matters: an explicit deny is the one thing a policy author cannot override, which makes it the reliable way to fence off identity and billing APIs.`,
        {
          fix: 'Keep the deny where the guard is intentional; delete it if the principal genuinely needs the action.',
          resourceName: denial.name,
          evidence: [
            { label: 'Decisive statement', value: `${denial.name} statement ${decisive?.statementIndex ?? 0}` },
            { label: 'Blocked action', value: blocked.action },
            { label: 'Also allowed by', value: blocked.evaluation.matchedPolicyIds.filter((id) => id !== denial.policyId).join(', ') },
          ],
          docsUrl: DOCS.deny,
        },
      ),
    );
  }

  return findings;
}

function parseErrorFindings(state: IamState): Finding[] {
  const findings: Finding[] = [];
  for (const policy of state.policies) {
    const errors = policyParseErrors(policy.document);
    if (errors.length === 0) continue;
    const first = errors[0];
    if (!first) continue;
    const location = `${first.path.toLowerCase()}`;
    findings.push(
      finding(
        `iam:configuration:policy-parse-error:${policy.name}`,
        'configuration',
        'high',
        `${policy.name} does not parse, so it grants nothing`,
        `${location}: ${first.message}. An unparseable policy is skipped entirely during evaluation. Why it matters: the principal looks like it has permissions attached, yet every request it makes is implicitly denied — a failure that only shows up at runtime.`,
        {
          fix: 'Correct the statement in the policy editor; the error names the statement and the field.',
          resourceName: policy.name,
          evidence: [
            { label: 'Where', value: first.path },
            { label: 'Problem', value: first.message },
          ],
        },
      ),
    );
  }
  return findings;
}

function unusedPolicyFindings(state: IamState): Finding[] {
  const findings: Finding[] = [];
  const usage = usageByPrincipal(state);

  for (const principal of listPrincipals(state)) {
    const matched = usage.get(principal.id);
    if (!matched) continue;
    const resolution = resolvePrincipal(state, principal.id);
    if (!resolution) continue;
    const seen = new Set<string>();
    for (const policy of resolution.policies) {
      if (seen.has(policy.policyId)) continue;
      seen.add(policy.policyId);
      if (matched.has(policy.policyId)) continue;
      const attachedTo = policy.via ? `${principal.name} through the group ${policy.via}` : principal.name;
      findings.push(
        finding(
          `iam:permission:unused-policy:${principal.name}:${policy.name}`,
          'permission',
          'low',
          `${policy.name} never matched a request from ${attachedTo}`,
          `The policy is attached to ${attachedTo}, but none of the ${formatCount(
            allRequests(state).filter((request) => request.request.principalId === principal.id).length,
          )} replayed requests matched a statement in it. Why it matters: unused permissions still count — they are granted rights nobody is watching, and they widen what a compromised principal can do.`,
          {
            fix: `Detach ${policy.name} from ${principal.name}, or add it deliberately once a request needs it.`,
            resourceName: policy.name,
            evidence: [{ label: 'Attached via', value: policy.via ? `group ${policy.via}` : policy.attachment }],
            docsUrl: DOCS.leastPrivilege,
          },
        ),
      );
    }
  }

  return findings;
}

function barePrincipalFindings(state: IamState): Finding[] {
  const findings: Finding[] = [];
  for (const user of state.users) {
    const hasGroupPolicy = user.groupIds.some((groupId) => {
      const group = state.groups.find((entry) => entry.id === groupId);
      return (group?.attachedPolicyIds.length ?? 0) > 0 || (group?.inlinePolicies.length ?? 0) > 0;
    });
    if (user.attachedPolicyIds.length > 0 || user.inlinePolicies.length > 0 || hasGroupPolicy) continue;
    findings.push(
      finding(
        `iam:permission:no-policy:${user.name}`,
        'permission',
        'low',
        `${user.name} has no policies attached`,
        `The user exists but holds no managed policy, no inline policy and no group with permissions, so every action it attempts is implicitly denied. Why it matters: the user can sign in and see nothing work, which looks like a bug rather than a missing grant.`,
        {
          fix: 'Attach a policy directly, or add the user to a group that carries the permissions.',
          resourceName: user.name,
        },
      ),
    );
  }
  for (const role of state.roles) {
    if (role.attachedPolicyIds.length > 0 || role.inlinePolicies.length > 0) continue;
    findings.push(
      finding(
        `iam:permission:no-policy:${role.name}`,
        'permission',
        'low',
        `${role.name} has no policies attached`,
        `The role can be assumed but holds no permissions, so every action the session attempts is implicitly denied. Why it matters: workloads assume the role successfully and then fail on their first API call, which is hard to trace back to the missing attachment.`,
        {
          fix: 'Attach the policy the workload needs before anything assumes the role.',
          resourceName: role.name,
        },
      ),
    );
  }
  return findings;
}

function positiveFindings(findings: readonly Finding[]): Finding[] {
  const hasBroadGrant = findings.some(
    (entry) =>
      entry.id.startsWith('iam:security:wildcard-admin') ||
      entry.id.startsWith('iam:security:service-wildcard'),
  );
  if (hasBroadGrant) return [];
  return [
    finding(
      'iam:security:no-broad-allow',
      'security',
      'good',
      'No policy grants a whole service or every action',
      'Every allow statement names the actions it needs rather than a service wildcard or Action *. Why it matters: least privilege holds up over time only when the grant list is explicit — wildcards silently expand as AWS adds APIs.',
      { docsUrl: DOCS.leastPrivilege },
    ),
  ];
}

function totalDenyStatements(state: IamState): number {
  return state.policies.reduce((total, policy) => {
    const parsed = parsePolicy(policy.document);
    if (!parsed.ok) return total;
    return total + parsed.document.statements.filter((statement) => statement.effect === 'Deny').length;
  }, 0);
}

function countAttachments(state: IamState): number {
  const holders = [...state.users, ...state.groups, ...state.roles];
  return holders.reduce(
    (total, holder) =>
      total +
      holder.attachedPolicyIds.length +
      holder.inlinePolicies.length +
      ('permissionsBoundaryPolicyId' in holder && holder.permissionsBoundaryPolicyId ? 1 : 0),
    0,
  );
}

function headlineFor(evaluation: AccessEvaluation): string {
  const principal = evaluation.principal?.name ?? 'the principal';
  if (evaluation.decision === 'allowed') {
    return `Allowed: ${evaluation.decisiveStatement?.policyName ?? 'a policy'} grants ${evaluation.request.action} for ${principal}.`;
  }
  if (evaluation.decision === 'explicitDeny') {
    return `Explicit deny: ${evaluation.decisiveStatement?.policyName ?? 'a deny statement'} blocks ${evaluation.request.action} for ${principal}.`;
  }
  return `Implicit deny: no statement allows ${evaluation.request.action} for ${principal}.`;
}

/** Build the whole report for one state. Never throws. */
export function evaluate(state: IamState): SimulationResult {
  let testEvaluation: AccessEvaluation;
  try {
    testEvaluation = evaluateAccess(state, state.test);
  } catch {
    // `evaluate` must never throw, even on a hand-edited state that slipped past migrate.
    testEvaluation = {
      request: state.test,
      decision: 'implicitDeny',
      decisiveStatement: null,
      blockedBy: null,
      trace: {
        outcome: 'deny',
        summary: 'The request could not be evaluated against this account.',
        steps: [
          {
            step: 1,
            verdict: 'error',
            source: 'Decision',
            detail: 'The policies in this account could not be evaluated, so the request is denied.',
          },
        ],
      },
      statementsEvaluated: 0,
      denyingStatements: 0,
      matchedPolicyIds: [],
      principal: null,
      policyCount: 0,
    };
  }

  const findings: readonly Finding[] = [
    ...parseErrorFindings(state),
    ...wildcardFindings(state),
    ...boundaryFindings(state),
    ...denyShadowFindings(state),
    ...unusedPolicyFindings(state),
    ...barePrincipalFindings(state),
  ];
  const withPositive = [...findings, ...positiveFindings(findings)];

  const principalTotal = listPrincipals(state).length;
  const metrics: readonly Metric[] = [
    {
      id: 'principals',
      label: 'Principals',
      value: formatCount(principalTotal),
      hint: `${formatCount(state.users.length)} users, ${formatCount(state.groups.length)} groups, ${formatCount(state.roles.length)} roles`,
    },
    {
      id: 'policies-attached',
      label: 'Policies attached',
      value: formatCount(countAttachments(state)),
      hint: `${formatCount(state.policies.length)} policy documents in the account`,
    },
    {
      id: 'statements-evaluated',
      label: 'Statements evaluated',
      value: formatCount(testEvaluation.statementsEvaluated),
      hint: 'for the current test request',
    },
    {
      id: 'denying-statements',
      label: 'Deny statements',
      value: formatCount(totalDenyStatements(state)),
      hint: 'explicit denies across every policy',
    },
    {
      id: 'last-decision',
      label: 'Last decision',
      value:
        testEvaluation.decision === 'allowed'
          ? 'Allowed'
          : testEvaluation.decision === 'explicitDeny'
            ? 'Explicit deny'
            : 'Implicit deny',
      hint: testEvaluation.request.action,
    },
  ];

  return {
    headline: headlineFor(testEvaluation),
    findings: withPositive,
    metrics,
    evaluatedAt: new Date().toISOString(),
  };
}

/** Policies that reference a name — used by the workspace's delete guard. */
export function policiesReferencing(state: IamState, policyName: string): readonly string[] {
  return state.policies.filter((policy) => policy.name === policyName).map((policy) => findPolicy(state, policy.id)?.name ?? policy.id);
}
