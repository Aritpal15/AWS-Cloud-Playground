import { useCallback, useMemo, useState, type ChangeEvent } from 'react';
import {
  Badge,
  Button,
  Callout,
  CopyableValue,
  Dialog,
  Field,
  IconButton,
  Panel,
  Select,
  Switch,
  Tabs,
  TextArea,
  TextInput,
} from '@design';
import { Plus, RefreshCw, Save, ShieldAlert, ShieldCheck, Trash2, UserRound } from 'lucide-react';
import { announce } from '@lib/dom';
import { formatCount } from '@lib/format';
import type { Finding, SimulationResult, TraceStep } from '@simulation/types';
import type { SimulatorWorkspaceProps } from '@simulation/types';
import {
  EmptyZone,
  InspectorHeader,
  MetricStrip,
  PropertyGrid,
  ResourceList,
  SimulatorWorkbench,
  StatusBadge,
  type ResourceListItem,
} from '@modules/labs/simulators/shared';
import { ACTION_CATALOG, allRequests, evaluateAccess, findSampleRequest, resourceForAction } from './access';
import { evaluate } from './evaluate';
import { parsePolicy, serializePolicy } from './engine';
import { CONDITION_KEY_OPTIONS, findGroup, findPolicy, findPrincipal, findRole, findUser, listPrincipals } from './state';
import {
  addInlinePolicy,
  addUserToGroup,
  attachPolicy,
  clearPermissionsBoundary,
  createGroup,
  createPolicy,
  createRole,
  createUser,
  deleteGroup,
  deletePolicy,
  deleteRole,
  deleteUser,
  detachPolicy,
  removeInlinePolicy,
  removeTestCondition,
  removeUserFromGroup,
  renameGroup,
  renamePolicy,
  renameRole,
  renameUser,
  setPermissionsBoundary,
  setTestCondition,
  setTestRequest,
  updatePolicyDocument,
  updateTrustPolicy,
  type OperationResult,
} from './operations';
import type { AccessTestRequest, IamPolicy, IamState, PrincipalKind, PrincipalRef } from './types';

const VERDICT_LABEL: Readonly<Record<TraceStep['verdict'], string>> = {
  allow: 'Allowed',
  deny: 'Denied',
  skip: 'Skipped',
  error: 'Error',
};

const VERDICT_TONE: Readonly<Record<TraceStep['verdict'], 'good' | 'deny' | 'neutral' | 'warn'>> = {
  allow: 'good',
  deny: 'deny',
  skip: 'neutral',
  error: 'warn',
};

const TRUST_TEMPLATE = JSON.stringify(
  {
    Version: '2012-10-17',
    Statement: [
      { Effect: 'Allow', Principal: { Service: ['ec2.amazonaws.com'] }, Action: 'sts:AssumeRole' },
    ],
  },
  null,
  2,
);

/** The numbered explanation of one decision. */
function TraceSteps({ steps }: { readonly steps: readonly TraceStep[] }): React.JSX.Element {
  return (
    <ol className="mt-2 space-y-2" aria-label="Evaluation trace">
      {steps.map((step) => (
        <li
          key={step.step}
          className="grid grid-cols-[1.5rem_1fr] gap-2 border-t border-[var(--line)] pt-2 first:border-t-0 first:pt-0"
        >
          <span className="tnum pt-0.5 font-[family-name:var(--font-mono)] text-[11px] text-[var(--text-faint)]">
            {step.step}
          </span>
          <div className="min-w-0">
            <p className="flex flex-wrap items-center gap-1.5 font-[family-name:var(--font-mono)] text-[11px] text-[var(--text-secondary)]">
              <Badge tone={VERDICT_TONE[step.verdict]} variant="outline">
                {VERDICT_LABEL[step.verdict]}
              </Badge>
              <span className="break-words">{step.source}</span>
            </p>
            <p className="mt-1 text-[12px] leading-relaxed text-[var(--text-muted)]">{step.detail}</p>
          </div>
        </li>
      ))}
    </ol>
  );
}

function FindingList({ findings }: { readonly findings: readonly Finding[] }): React.JSX.Element {
  if (findings.length === 0) {
    return <EmptyZone title="No findings" description="Every check this simulator runs is passing." />;
  }
  return (
    <ul className="space-y-2">
      {findings.map((finding) => (
        <li key={finding.id} className="border-t border-[var(--line)] pt-2 first:border-t-0 first:pt-0">
          <p className="flex flex-wrap items-center gap-1.5">
            <Badge severity={finding.severity}>{finding.severity === 'good' ? 'verified' : finding.severity}</Badge>
            <span className="text-[12.5px] text-[var(--text-primary)]">{finding.title}</span>
          </p>
          <p className="mt-1 text-[12px] leading-relaxed text-[var(--text-muted)]">{finding.detail}</p>
          {finding.fix ? (
            <p className="mt-1 text-[12px] leading-relaxed text-[var(--text-secondary)]">{finding.fix}</p>
          ) : null}
          {finding.evidence?.length ? (
            <dl className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 font-[family-name:var(--font-mono)] text-[11px] text-[var(--text-faint)]">
              {finding.evidence.map((item) => (
                <div key={`${finding.id}-${item.label}`} className="flex gap-1">
                  <dt>{item.label}:</dt>
                  <dd className="text-[var(--text-secondary)]">{item.value}</dd>
                </div>
              ))}
            </dl>
          ) : null}
        </li>
      ))}
    </ul>
  );
}

/* -------------------------------------------------------------------------- */
/* Policy editing                                                              */
/* -------------------------------------------------------------------------- */

interface StatementRow {
  readonly sid: string;
  readonly effect: 'Allow' | 'Deny';
  readonly actions: string;
  readonly resources: string;
}

function documentToRows(policy: IamPolicy): readonly StatementRow[] {
  const parsed = parsePolicy(policy.document);
  if (!parsed.ok) return [];
  return parsed.document.statements.map((statement) => ({
    sid: statement.sid ?? '',
    effect: statement.effect,
    actions: statement.actions.join(', '),
    resources: statement.resources.length > 0 ? statement.resources.join(', ') : '*',
  }));
}

function rowsToDocument(rows: readonly StatementRow[]): string {
  const statement = rows.map((row) => ({
    ...(row.sid.trim().length > 0 ? { Sid: row.sid.trim() } : {}),
    Effect: row.effect,
    Action: row.actions
      .split(',')
      .map((value) => value.trim())
      .filter((value) => value.length > 0),
    Resource: row.resources
      .split(',')
      .map((value) => value.trim())
      .filter((value) => value.length > 0),
  }));
  return JSON.stringify({ Version: '2012-10-17', Statement: statement }, null, 2);
}

function PolicyEditor({
  state,
  policy,
  onChange,
  onOperation,
}: {
  readonly state: IamState;
  readonly policy: IamPolicy | undefined;
  readonly onChange: (next: IamState) => void;
  readonly onOperation: SimulatorWorkspaceProps<IamState>['onOperation'];
}): React.JSX.Element {
  const [draft, setDraft] = useState<{ readonly id: string; readonly text: string } | null>(null);
  const [rowDraft, setRowDraft] = useState<{ readonly id: string; readonly rows: readonly StatementRow[] } | null>(
    null,
  );

  const record = useCallback(
    (result: OperationResult) => {
      onOperation({ label: result.record.label, status: result.record.status, detail: result.record.detail });
      if (result.ok) {
        onChange(result.state);
        announce(result.record.label);
      } else {
        announce(result.problems[0] ?? 'The change was rejected', 'assertive');
      }
      return result;
    },
    [onChange, onOperation],
  );

  if (!policy) {
    return <EmptyZone title="No policy selected" description="Choose a policy in the rail to edit it." />;
  }

  const text = draft?.id === policy.id ? draft.text : policy.document;
  const attempt = parsePolicy(text);
  const errors = attempt.ok ? [] : attempt.errors;
  const rows = rowDraft?.id === policy.id ? rowDraft.rows : documentToRows(policy);

  const setRows = (next: readonly StatementRow[]): void => setRowDraft({ id: policy.id, rows: next });

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h2 className="text-[13px] font-medium text-[var(--text-primary)]">{policy.name}</h2>
          <p className="text-[11.5px] text-[var(--text-muted)]">{policy.description}</p>
        </div>
        <div className="flex items-center gap-1.5">
          <Badge tone={policy.origin === 'aws-managed' ? 'info' : 'neutral'}>
            {policy.origin === 'aws-managed' ? 'AWS managed' : 'Customer managed'}
          </Badge>
          <IconButton
            label={`Rename ${policy.name}`}
            icon={<UserRound aria-hidden size={13} strokeWidth={1.5} />}
            onClick={() => {
              const name = `/renamed-${Date.now().toString(36)}`.slice(1);
              record(renamePolicy(state, policy.id, name));
            }}
          />
          <IconButton
            label={`Delete ${policy.name}`}
            icon={<Trash2 aria-hidden size={13} strokeWidth={1.5} />}
            onClick={() => record(deletePolicy(state, policy.id))}
          />
        </div>
      </div>

      <Field
        label="Policy document"
        hint="Edit the JSON and save. The parser names the statement and the field it cannot accept."
      >
        <TextArea
          aria-label={`${policy.name} policy document`}
          value={text}
          rows={13}
          spellCheck={false}
          className="font-[family-name:var(--font-mono)] text-[11.5px] leading-relaxed"
          onChange={(event: ChangeEvent<HTMLTextAreaElement>) =>
            setDraft({ id: policy.id, text: event.target.value })
          }
        />
      </Field>

      {errors.length > 0 ? (
        <Callout variant="deny" title="This document does not parse yet">
          <ul className="space-y-1 font-[family-name:var(--font-mono)] text-[11.5px]">
            {errors.map((error) => (
              <li key={`${error.path}-${error.message}`}>
                {error.path.toLowerCase()}: {error.message}
              </li>
            ))}
          </ul>
        </Callout>
      ) : null}

      <div className="flex flex-wrap gap-2">
        <Button
          variant="primary"
          size="sm"
          iconLeft={<Save aria-hidden size={14} strokeWidth={1.7} />}
          disabled={errors.length > 0 || text === policy.document}
          onClick={() => {
            record(updatePolicyDocument(state, policy.id, text));
            setDraft(null);
          }}
        >
          Save document
        </Button>
        <Button size="sm" variant="ghost" disabled={draft === null} onClick={() => setDraft(null)}>
          Revert
        </Button>
        <Button
          size="sm"
          variant="ghost"
          disabled={!attempt.ok}
          onClick={() => {
            if (attempt.ok) setDraft({ id: policy.id, text: serializePolicy(attempt.document) });
          }}
        >
          Reformat
        </Button>
      </div>

      <div>
        <p className="text-[11px] text-[var(--text-faint)]">Statement rows</p>
        <p className="mb-2 text-[11.5px] text-[var(--text-muted)]">
          Edit a row and save; the JSON above is regenerated from these fields.
        </p>
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-[12px]">
            <caption className="sr-only">Editable statements for {policy.name}</caption>
            <thead>
              <tr className="text-left text-[11px] text-[var(--text-faint)]">
                <th scope="col" className="py-1 pr-2 font-normal">
                  Sid
                </th>
                <th scope="col" className="py-1 pr-2 font-normal">
                  Effect
                </th>
                <th scope="col" className="py-1 pr-2 font-normal">
                  Actions
                </th>
                <th scope="col" className="py-1 font-normal">
                  Resources
                </th>
                <th scope="col" className="py-1 pl-2 font-normal">
                  <span className="sr-only">Remove</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row, index) => (
                <tr key={`${policy.id}-row-${index}`} className="border-t border-[var(--line)]">
                  <td className="py-1 pr-2">
                    <TextInput
                      aria-label={`Statement ${index + 1} Sid`}
                      value={row.sid}
                      inputSize="sm"
                      onChange={(event: ChangeEvent<HTMLInputElement>) =>
                        setRows(
                          rows.map((entry, position) =>
                            position === index ? { ...entry, sid: event.target.value } : entry,
                          ),
                        )
                      }
                    />
                  </td>
                  <td className="py-1 pr-2">
                    <Select
                      aria-label={`Statement ${index + 1} effect`}
                      value={row.effect}
                      inputSize="sm"
                      options={[
                        { value: 'Allow', label: 'Allow' },
                        { value: 'Deny', label: 'Deny' },
                      ]}
                      onChange={(event: ChangeEvent<HTMLSelectElement>) =>
                        setRows(
                          rows.map((entry, position) =>
                            position === index
                              ? { ...entry, effect: event.target.value === 'Deny' ? 'Deny' : 'Allow' }
                              : entry,
                          ),
                        )
                      }
                    />
                  </td>
                  <td className="py-1 pr-2">
                    <TextInput
                      aria-label={`Statement ${index + 1} actions`}
                      value={row.actions}
                      inputSize="sm"
                      onChange={(event: ChangeEvent<HTMLInputElement>) =>
                        setRows(
                          rows.map((entry, position) =>
                            position === index ? { ...entry, actions: event.target.value } : entry,
                          ),
                        )
                      }
                    />
                  </td>
                  <td className="py-1">
                    <TextInput
                      aria-label={`Statement ${index + 1} resources`}
                      value={row.resources}
                      inputSize="sm"
                      onChange={(event: ChangeEvent<HTMLInputElement>) =>
                        setRows(
                          rows.map((entry, position) =>
                            position === index ? { ...entry, resources: event.target.value } : entry,
                          ),
                        )
                      }
                    />
                  </td>
                  <td className="py-1 pl-2">
                    <IconButton
                      label={`Remove statement ${index + 1}`}
                      size="sm"
                      icon={<Trash2 aria-hidden size={12} strokeWidth={1.5} />}
                      onClick={() => setRows(rows.filter((_, position) => position !== index))}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="mt-2 flex flex-wrap gap-2">
          <Button
            size="sm"
            variant="primary"
            disabled={rowDraft === null}
            onClick={() => {
              if (!rowDraft) return;
              record(updatePolicyDocument(state, policy.id, rowsToDocument(rowDraft.rows)));
              setRowDraft(null);
              setDraft(null);
            }}
          >
            Save statement rows
          </Button>
          <Button
            size="sm"
            variant="ghost"
            onClick={() => setRows([...rows, { sid: '', effect: 'Allow', actions: 's3:GetObject', resources: '*' }])}
          >
            Add statement
          </Button>
          <Button size="sm" variant="ghost" disabled={rowDraft === null} onClick={() => setRowDraft(null)}>
            Revert rows
          </Button>
        </div>
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Access tester                                                               */
/* -------------------------------------------------------------------------- */

function AccessTester({
  state,
  request,
  onChange,
  onOperation,
}: {
  readonly state: IamState;
  readonly request: AccessTestRequest;
  readonly onChange: (next: IamState) => void;
  readonly onOperation: SimulatorWorkspaceProps<IamState>['onOperation'];
}): React.JSX.Element {
  const principals = listPrincipals(state);
  const evaluation = useMemo(() => evaluateAccess(state, request), [state, request]);
  const flatActions = ACTION_CATALOG.flatMap((group) =>
    group.actions.map((option) => ({ value: option.action, label: `${group.label} · ${option.action}` })),
  );

  const apply = (patch: Partial<AccessTestRequest>): void => {
    const result = setTestRequest(state, patch);
    onOperation({ label: result.record.label, status: result.record.status, detail: result.record.detail });
    if (result.ok) onChange(result.state);
    else announce(result.problems[0] ?? 'The request was rejected', 'assertive');
  };

  const runTest = (): void => {
    const verdict =
      evaluation.decision === 'allowed'
        ? 'Allowed'
        : evaluation.decision === 'explicitDeny'
          ? 'Explicit deny'
          : 'Implicit deny';
    announce(`${verdict}. ${evaluation.trace.summary}`);
    onOperation({
      label: `Ran access test: ${request.action}`,
      status: evaluation.decision === 'allowed' ? 'applied' : 'denied',
      detail: evaluation.trace.summary,
    });
  };

  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2">
        <Select
          label="Principal"
          value={request.principalId}
          options={principals.map((principal) => ({ value: principal.id, label: principal.label }))}
          onChange={(event: ChangeEvent<HTMLSelectElement>) => apply({ principalId: event.target.value })}
        />
        <Select
          label="Action"
          value={request.action}
          options={flatActions}
          onChange={(event: ChangeEvent<HTMLSelectElement>) => {
            const action = event.target.value;
            const resource = resourceForAction(action);
            apply(resource === null ? { action } : { action, resourceArn: resource });
          }}
        />
        <div className="sm:col-span-2">
          <TextInput
            label="Resource ARN"
            hint="The resource the action targets, for example arn:aws:s3:::reports/q4.csv"
            value={request.resourceArn}
            onChange={(event: ChangeEvent<HTMLInputElement>) => apply({ resourceArn: event.target.value })}
          />
        </div>
        <TextInput
          label="Source IP"
          hint="Feeds aws:SourceIp"
          value={request.sourceIp}
          onChange={(event: ChangeEvent<HTMLInputElement>) => apply({ sourceIp: event.target.value })}
        />
        <Select
          label="Requested region"
          hint="Feeds aws:RequestedRegion"
          value={request.requestedRegion}
          options={['us-east-1', 'us-west-2', 'eu-west-1', 'ap-south-1'].map((region) => ({
            value: region,
            label: region,
          }))}
          onChange={(event: ChangeEvent<HTMLSelectElement>) => apply({ requestedRegion: event.target.value })}
        />
      </div>

      <div>
        <p className="text-[11px] text-[var(--text-faint)]">Condition context</p>
        <ul className="mt-1 space-y-2">
          {request.conditionKeys.map((entry) => (
            <li key={entry.key} className="grid grid-cols-[1fr_1fr_auto] items-end gap-2">
              <Select
                label="Key"
                value={entry.key}
                options={CONDITION_KEY_OPTIONS.map((option) => ({ value: option.key, label: option.key }))}
                onChange={(event: ChangeEvent<HTMLSelectElement>) => {
                  const result = setTestCondition(state, { key: event.target.value, value: entry.value }, entry.key);
                  if (result.ok) onChange(result.state);
                  else announce(result.problems[0] ?? 'The condition was rejected', 'assertive');
                }}
              />
              <TextInput
                label="Value"
                value={entry.value}
                onChange={(event: ChangeEvent<HTMLInputElement>) => {
                  const result = setTestCondition(state, { key: entry.key, value: event.target.value }, entry.key);
                  if (result.ok) onChange(result.state);
                }}
              />
              <IconButton
                label={`Remove condition ${entry.key}`}
                icon={<Trash2 aria-hidden size={14} strokeWidth={1.5} />}
                onClick={() => {
                  const result = removeTestCondition(state, entry.key);
                  if (result.ok) onChange(result.state);
                }}
              />
            </li>
          ))}
        </ul>
        <div className="mt-2 flex flex-wrap gap-1.5">
          {CONDITION_KEY_OPTIONS.filter(
            (option) =>
              !request.conditionKeys.some((entry) => entry.key === option.key) &&
              option.key !== 'aws:SourceIp' &&
              option.key !== 'aws:RequestedRegion',
          ).map((option) => (
            <Button
              key={option.key}
              size="sm"
              variant="ghost"
              onClick={() => {
                const result = setTestCondition(state, { key: option.key, value: '' });
                if (result.ok) onChange(result.state);
              }}
            >
              + {option.key}
            </Button>
          ))}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 border-t border-[var(--line)] pt-3">
        <Button
          variant="primary"
          iconLeft={<ShieldCheck aria-hidden size={15} strokeWidth={1.7} />}
          onClick={runTest}
        >
          Run access test
        </Button>
        <Button
          variant="ghost"
          iconLeft={<RefreshCw aria-hidden size={14} strokeWidth={1.6} />}
          onClick={() => announce(evaluation.trace.summary)}
        >
          Repeat summary
        </Button>
      </div>
      <p className="text-[12px] leading-relaxed text-[var(--text-muted)]" role="status">
        {evaluation.trace.summary}
      </p>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Principal panel                                                             */
/* -------------------------------------------------------------------------- */

function PrincipalPanel({
  state,
  principal,
  onChange,
  onOperation,
  onConfirm,
}: {
  readonly state: IamState;
  readonly principal: PrincipalRef | null;
  readonly onChange: (next: IamState) => void;
  readonly onOperation: SimulatorWorkspaceProps<IamState>['onOperation'];
  readonly onConfirm: (confirm: {
    readonly title: string;
    readonly detail: string;
    readonly run: () => OperationResult;
  }) => void;
}): React.JSX.Element {
  const [renameDraft, setRenameDraft] = useState('');
  const [trustDraft, setTrustDraft] = useState<{ readonly id: string; readonly text: string } | null>(null);

  const record = useCallback(
    (result: OperationResult) => {
      onOperation({ label: result.record.label, status: result.record.status, detail: result.record.detail });
      if (result.ok) {
        onChange(result.state);
        announce(result.record.label);
      } else {
        announce(result.problems[0] ?? 'The change was rejected', 'assertive');
      }
      return result;
    },
    [onChange, onOperation],
  );

  if (!principal) {
    return <EmptyZone title="Nothing selected" description="Select a user, group or role in the rail." />;
  }

  const holder = findUser(state, principal.id) ?? findGroup(state, principal.id) ?? findRole(state, principal.id);
  if (!holder) return <EmptyZone title="Nothing selected" description="Select a principal in the rail." />;

  const user = findUser(state, principal.id);
  const role = findRole(state, principal.id);
  const groups = listPrincipals(state).filter((entry) => entry.kind === 'group');
  const boundaryId = user?.permissionsBoundaryPolicyId ?? role?.permissionsBoundaryPolicyId ?? '';
  const trustText =
    role && trustDraft?.id === role.id ? trustDraft.text : role?.assumeRolePolicyDocument ?? '';
  const trustErrors = role ? (parsePolicy(trustText).ok ? [] : (parsePolicy(trustText) as { ok: false; errors: readonly { path: string; message: string }[] }).errors) : [];

  const deletable = (): void => {
    if (principal.kind === 'user') {
      const direct = record(deleteUser(state, principal.id));
      if (!direct.ok && direct.confirmRequired) {
        onConfirm({
          title: `Delete ${principal.name}?`,
          detail:
            direct.problems[0] ??
            'This user is named in a role trust policy. Deleting it leaves that policy pointing at nothing.',
          run: () => deleteUser(state, principal.id, { force: true }),
        });
      }
      return;
    }
    onConfirm({
      title: `Delete ${principal.name}?`,
      detail:
        principal.kind === 'group'
          ? 'The group must have no members. Its policies stop applying to every former member.'
          : 'Anything that assumes this role starts failing immediately.',
      run: () => (principal.kind === 'group' ? deleteGroup(state, principal.id) : deleteRole(state, principal.id)),
    });
  };

  return (
    <div className="space-y-4">
      <InspectorHeader
        title={principal.name}
        subtitle={`${principal.kind} in account 123456789012`}
        id={principal.arn}
        status={
          <StatusBadge
            label={
              holder.attachedPolicyIds.length + holder.inlinePolicies.length === 0
                ? 'No policies'
                : `${formatCount(holder.attachedPolicyIds.length + holder.inlinePolicies.length)} attached`
            }
            tone={holder.attachedPolicyIds.length + holder.inlinePolicies.length === 0 ? 'warn' : 'allow'}
          />
        }
      />

      <PropertyGrid
        items={[
          { label: 'Kind', value: principal.kind },
          ...(user
            ? [
                {
                  label: 'Groups',
                  value:
                    user.groupIds.length === 0
                      ? 'none'
                      : user.groupIds.map((id) => findGroup(state, id)?.name ?? id).join(', '),
                },
              ]
            : []),
          ...(role
            ? [
                { label: 'Max session', value: `${role.maxSessionDurationHours} h`, mono: true },
                { label: 'Boundary', value: role.permissionsBoundaryPolicyId ? findPolicy(state, role.permissionsBoundaryPolicyId)?.name ?? 'unknown' : 'none' },
              ]
            : []),
          { label: 'Tags', value: user && user.tags.length > 0 ? user.tags.map((tag) => `${tag.key}=${tag.value}`).join(', ') : 'none' },
        ]}
      />

      <div>
        <p className="text-[11px] text-[var(--text-faint)]">Managed policies</p>
        <ul className="mt-1 space-y-1">
          {state.policies.map((policy) => (
            <li key={policy.id}>
              <Switch
                checked={holder.attachedPolicyIds.includes(policy.id)}
                onCheckedChange={() => {
                  const attached = holder.attachedPolicyIds.includes(policy.id);
                  record(
                    attached
                      ? detachPolicy(state, { principalId: principal.id, policyId: policy.id })
                      : attachPolicy(state, { principalId: principal.id, policyId: policy.id }),
                  );
                }}
                label={policy.name}
                description={policy.origin === 'aws-managed' ? 'AWS managed' : 'Customer managed'}
              />
            </li>
          ))}
        </ul>
      </div>

      {user || role ? (
        <Select
          label="Permissions boundary"
          hint="A boundary caps the maximum permissions. It never grants anything on its own."
          value={boundaryId}
          options={[
            { value: '', label: 'No boundary' },
            ...state.policies.map((policy) => ({ value: policy.id, label: policy.name })),
          ]}
          onChange={(event: ChangeEvent<HTMLSelectElement>) => {
            const value = event.target.value;
            record(
              value.length === 0
                ? clearPermissionsBoundary(state, principal.id)
                : setPermissionsBoundary(state, principal.id, value),
            );
          }}
        />
      ) : null}

      {user ? (
        <div>
          <p className="text-[11px] text-[var(--text-faint)]">Group membership</p>
          <ul className="mt-1 space-y-1">
            {groups.map((entry) => (
              <li key={entry.id}>
                <Switch
                  checked={user.groupIds.includes(entry.id)}
                  onCheckedChange={() => {
                    record(
                      user.groupIds.includes(entry.id)
                        ? removeUserFromGroup(state, user.id, entry.id)
                        : addUserToGroup(state, user.id, entry.id),
                    );
                  }}
                  label={entry.name}
                  description="Policies attached to the group apply to this user"
                />
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      <div>
        <p className="text-[11px] text-[var(--text-faint)]">Inline policies</p>
        {holder.inlinePolicies.length === 0 ? (
          <p className="mt-1 text-[12px] text-[var(--text-muted)]">
            No inline policy. Attach one when it applies to this principal only.
          </p>
        ) : (
          <ul className="mt-1 space-y-1">
            {holder.inlinePolicies.map((inline) => (
              <li
                key={inline.id}
                className="flex items-center justify-between gap-2 border-t border-[var(--line)] pt-1 first:border-t-0"
              >
                <span className="font-[family-name:var(--font-mono)] text-[11.5px] text-[var(--text-secondary)]">
                  {inline.name}
                </span>
                <IconButton
                  label={`Delete inline policy ${inline.name}`}
                  size="sm"
                  icon={<Trash2 aria-hidden size={13} strokeWidth={1.5} />}
                  onClick={() =>
                    record(removeInlinePolicy(state, { principalId: principal.id, inlinePolicyId: inline.id }))
                  }
                />
              </li>
            ))}
          </ul>
        )}
        <Button
          size="sm"
          variant="ghost"
          className="mt-2"
          iconLeft={<Plus aria-hidden size={13} strokeWidth={1.7} />}
          onClick={() =>
            record(
              addInlinePolicy(state, {
                principalId: principal.id,
                name: `inline-${(holder.inlinePolicies.length + 1).toString()}`,
                document: JSON.stringify(
                  {
                    Version: '2012-10-17',
                    Statement: [
                      { Effect: 'Allow', Action: ['s3:GetObject'], Resource: ['arn:aws:s3:::app-assets/*'] },
                    ],
                  },
                  null,
                  2,
                ),
              }),
            )
          }
        >
          Add inline policy
        </Button>
      </div>

      {role ? (
        <div>
          <Field
            label="Trust policy"
            hint="Who may assume this role. Principal * here is the confused-deputy mistake."
            error={trustErrors[0] ? `${trustErrors[0].path.toLowerCase()}: ${trustErrors[0].message}` : undefined}
          >
            <TextArea
              aria-label={`${role.name} trust policy`}
              rows={7}
              spellCheck={false}
              className="font-[family-name:var(--font-mono)] text-[11.5px]"
              value={trustText}
              onChange={(event: ChangeEvent<HTMLTextAreaElement>) =>
                setTrustDraft({ id: role.id, text: event.target.value })
              }
            />
          </Field>
          <div className="mt-2 flex gap-2">
            <Button
              size="sm"
              variant="primary"
              disabled={trustErrors.length > 0 || trustText === role.assumeRolePolicyDocument}
              onClick={() => {
                record(updateTrustPolicy(state, role.id, trustText));
                setTrustDraft(null);
              }}
            >
              Save trust policy
            </Button>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => setTrustDraft({ id: role.id, text: TRUST_TEMPLATE })}
            >
              Use service template
            </Button>
          </div>
        </div>
      ) : null}

      <div className="flex flex-wrap items-end gap-2 border-t border-[var(--line)] pt-3">
        <TextInput
          label={`Rename ${principal.kind}`}
          value={renameDraft}
          onChange={(event: ChangeEvent<HTMLInputElement>) => setRenameDraft(event.target.value)}
        />
        <Button
          size="sm"
          disabled={renameDraft.trim().length === 0}
          onClick={() => {
            const name = renameDraft;
            record(
              principal.kind === 'user'
                ? renameUser(state, principal.id, name)
                : principal.kind === 'group'
                  ? renameGroup(state, principal.id, name)
                  : renameRole(state, principal.id, name),
            );
            setRenameDraft('');
          }}
        >
          Rename
        </Button>
        <Button size="sm" variant="danger" iconLeft={<Trash2 aria-hidden size={14} strokeWidth={1.6} />} onClick={deletable}>
          Delete {principal.kind}
        </Button>
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Workspace                                                                   */
/* -------------------------------------------------------------------------- */

export default function IamWorkspace({
  state,
  onChange,
  onOperation,
  isCompact,
}: SimulatorWorkspaceProps<IamState>): React.JSX.Element {
  const [selectedPrincipal, setSelectedPrincipal] = useState<string | null>('user-readonly');
  const [selectedPolicy, setSelectedPolicy] = useState<string | null>(null);
  const [canvasTab, setCanvasTab] = useState<'test' | 'policy' | 'principal'>('test');
  const [creating, setCreating] = useState<PrincipalKind | null>(null);
  const [newName, setNewName] = useState('');
  const [confirm, setConfirm] = useState<{
    readonly title: string;
    readonly detail: string;
    readonly run: () => OperationResult;
  } | null>(null);

  const report: SimulationResult = useMemo(() => evaluate(state), [state]);
  const evaluation = useMemo(() => evaluateAccess(state, state.test), [state]);
  const principals = listPrincipals(state);
  const principal = selectedPrincipal ? findPrincipal(state, selectedPrincipal) : null;
  const policy = (selectedPolicy ? findPolicy(state, selectedPolicy) : null) ?? state.policies[0];

  const record = useCallback(
    (result: OperationResult) => {
      onOperation({ label: result.record.label, status: result.record.status, detail: result.record.detail });
      if (result.ok) {
        onChange(result.state);
        announce(result.record.label);
      } else {
        announce(result.problems[0] ?? 'The change was rejected', 'assertive');
      }
      return result;
    },
    [onChange, onOperation],
  );

  const railItems: readonly ResourceListItem[] = principals.map((entry) => {
    const holder = findUser(state, entry.id) ?? findGroup(state, entry.id) ?? findRole(state, entry.id);
    const count = (holder?.attachedPolicyIds.length ?? 0) + (holder?.inlinePolicies.length ?? 0);
    return {
      id: entry.id,
      name: entry.name,
      kind: entry.kind,
      meta: entry.kind,
      icon: <UserRound aria-hidden size={13} strokeWidth={1.5} />,
      status: count === 0 ? 'warn' : 'ok',
      statusLabel: count === 0 ? 'no policies' : `${count} policies`,
    } satisfies ResourceListItem;
  });

  const policyItems: readonly ResourceListItem[] = state.policies.map((entry) => {
    const parses = parsePolicy(entry.document).ok;
    return {
      id: entry.id,
      name: entry.name,
      kind: 'policy',
      meta: entry.origin === 'aws-managed' ? 'AWS' : 'custom',
      status: parses ? 'ok' : 'error',
      statusLabel: parses ? 'parses' : 'does not parse',
    } satisfies ResourceListItem;
  });

  const createPrincipal = (): void => {
    const name = newName;
    if (creating === 'user') record(createUser(state, { name }));
    else if (creating === 'group') record(createGroup(state, { name }));
    else if (creating === 'role') record(createRole(state, { name }));
    setCreating(null);
  };

  const workbench = (
    <SimulatorWorkbench
      forceCompact={isCompact ? true : undefined}
      railLabel="Principals"
      canvasLabel="Policy and access"
      inspectorLabel="Evaluation"
      topbar={
        <div className="flex flex-wrap items-center gap-3">
          <p className="text-[11px] text-[var(--text-faint)]">
            Account{' '}
            <span className="font-[family-name:var(--font-mono)] text-[var(--text-secondary)]">123456789012</span>
          </p>
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Sample requests">
            {state.sampleRequests.map((sample) => {
              const sampleEvaluation = evaluateAccess(state, sample.request);
              const verdict =
                sampleEvaluation.decision === 'allowed'
                  ? 'Allowed'
                  : sampleEvaluation.decision === 'explicitDeny'
                    ? 'Explicit deny'
                    : 'Implicit deny';
              return (
                <Button
                  key={sample.id}
                  size="sm"
                  variant={sampleEvaluation.decision === 'allowed' ? 'secondary' : 'ghost'}
                  title={sample.note}
                  onClick={() => {
                    onChange({ ...state, test: findSampleRequest(state, sample.id)?.request ?? sample.request });
                    setCanvasTab('test');
                    announce(`${sample.label}: ${verdict}. ${sampleEvaluation.trace.summary}`);
                  }}
                >
                  {sample.label} · {verdict}
                </Button>
              );
            })}
          </div>
          <p className="ml-auto hidden text-[11px] text-[var(--text-faint)] sm:block">
            {formatCount(allRequests(state).length)} requests replayed on every change
          </p>
        </div>
      }
      rail={
        <div className="space-y-3">
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Create a principal">
            {(['user', 'group', 'role'] as const).map((kind) => (
              <Button
                key={kind}
                size="sm"
                variant="ghost"
                iconLeft={<Plus aria-hidden size={13} strokeWidth={1.7} />}
                onClick={() => {
                  setCreating(kind);
                  setNewName('');
                }}
              >
                {kind}
              </Button>
            ))}
          </div>
          <ResourceList
            items={railItems}
            selectedId={selectedPrincipal}
            onSelect={(id) => {
              setSelectedPrincipal(id);
              setCanvasTab('principal');
            }}
            ariaLabel="Users, groups and roles"
            emptyLabel="No principals"
            emptyHint="Create a user, group or role to start."
          />
          <div>
            <p className="text-[11px] text-[var(--text-faint)]">Policies</p>
            <ResourceList
              items={policyItems}
              selectedId={policy?.id ?? null}
              onSelect={(id) => {
                setSelectedPolicy(id);
                setCanvasTab('policy');
              }}
              ariaLabel="Policies"
            />
            <div className="mt-2 flex flex-wrap gap-1.5">
              <Button
                size="sm"
                variant="ghost"
                iconLeft={<Plus aria-hidden size={13} strokeWidth={1.7} />}
                onClick={() =>
                  record(
                    createPolicy(state, {
                      name: `CustomPolicy${state.policies.length + 1}`,
                      document: JSON.stringify(
                        {
                          Version: '2012-10-17',
                          Statement: [
                            { Effect: 'Allow', Action: ['s3:GetObject'], Resource: ['arn:aws:s3:::app-assets/*'] },
                          ],
                        },
                        null,
                        2,
                      ),
                    }),
                  )
                }
              >
                New policy
              </Button>
            </div>
          </div>
        </div>
      }
      canvas={
        <Tabs
          label="IAM canvas"
          value={canvasTab}
          onValueChange={(id) => setCanvasTab(id as 'test' | 'policy' | 'principal')}
          items={[
            {
              id: 'test',
              label: 'Access tester',
              content: (
                <AccessTester state={state} request={state.test} onChange={onChange} onOperation={onOperation} />
              ),
            },
            {
              id: 'policy',
              label: 'Policy editor',
              content: <PolicyEditor state={state} policy={policy} onChange={onChange} onOperation={onOperation} />,
            },
            {
              id: 'principal',
              label: 'Principal',
              content: (
                <PrincipalPanel
                  state={state}
                  principal={principal}
                  onChange={onChange}
                  onOperation={onOperation}
                  onConfirm={setConfirm}
                />
              ),
            },
          ]}
        />
      }
      inspector={
        <div className="space-y-4">
          <StatusBadge
            label={
              evaluation.decision === 'allowed'
                ? 'Allowed'
                : evaluation.decision === 'explicitDeny'
                  ? 'Explicit deny'
                  : 'Implicit deny'
            }
            tone={evaluation.decision === 'allowed' ? 'allow' : 'deny'}
            title={evaluation.request.action}
          />
          <Callout
            variant={
              evaluation.decision === 'allowed'
                ? 'good'
                : evaluation.decision === 'explicitDeny'
                  ? 'deny'
                  : 'warning'
            }
            title={report.headline}
          >
            <p className="text-[12px] leading-relaxed">{evaluation.trace.summary}</p>
          </Callout>
          <MetricStrip metrics={report.metrics} />
          <Panel tone="sunken" padding="sm">
            <p className="flex items-center gap-1.5 text-[11px] text-[var(--text-faint)]">
              <ShieldCheck aria-hidden size={12} strokeWidth={1.6} /> Trace · {formatCount(evaluation.trace.steps.length)} steps
            </p>
            <TraceSteps steps={evaluation.trace.steps} />
          </Panel>
          <Panel tone="plain" padding="sm">
            <p className="flex items-center gap-1.5 text-[11px] text-[var(--text-faint)]">
              <ShieldAlert aria-hidden size={12} strokeWidth={1.6} /> Principal ARN
            </p>
            <CopyableValue value={evaluation.principal?.arn ?? 'no principal selected'} />
          </Panel>
          <div>
            <p className="text-[11px] text-[var(--text-faint)]">Findings · {formatCount(report.findings.length)}</p>
            <div className="mt-1">
              <FindingList findings={report.findings} />
            </div>
          </div>
        </div>
      }
    />
  );

  return (
    <>
      {workbench}
      <Dialog
        open={creating !== null}
        onOpenChange={(open) => {
          if (!open) setCreating(null);
        }}
        title={creating === 'role' ? 'Create role' : creating === 'group' ? 'Create group' : 'Create user'}
        description="Names are unique per principal type. Letters, digits, hyphens and dots are allowed."
        size="sm"
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="secondary" size="sm" onClick={() => setCreating(null)}>
              Cancel
            </Button>
            <Button variant="primary" size="sm" disabled={newName.trim().length === 0} onClick={createPrincipal}>
              Create
            </Button>
          </div>
        }
      >
        <TextInput
          label="Name"
          value={newName}
          onChange={(event: ChangeEvent<HTMLInputElement>) => setNewName(event.target.value)}
        />
      </Dialog>
      <Dialog
        open={confirm !== null}
        onOpenChange={(open) => {
          if (!open) setConfirm(null);
        }}
        title={confirm?.title ?? 'Confirm deletion'}
        description={confirm?.detail}
        size="sm"
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="secondary" size="sm" onClick={() => setConfirm(null)}>
              Cancel
            </Button>
            <Button
              variant="danger"
              size="sm"
              onClick={() => {
                if (confirm) record(confirm.run());
                setConfirm(null);
              }}
            >
              Delete
            </Button>
          </div>
        }
      >
        <p className="text-[12px] leading-relaxed text-[var(--text-muted)]">
          Deleting is permanent inside the simulator, but Undo in the toolbar reverses it.
        </p>
      </Dialog>
    </>
  );
}
