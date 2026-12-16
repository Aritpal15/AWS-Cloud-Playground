/**
 * Security Groups workspace.
 *
 * The canvas is the rule editor: a rule table with the live verdict for the
 * current packet, an add/edit dialog that enforces AWS's constraints before the
 * state changes, and the security-group-versus-network-ACL callout the lesson
 * turns on. The inspector carries the numbered trace, the exposure findings and
 * the safety score.
 */
import { useMemo, useState } from 'react';
import { X } from 'lucide-react';
import {
  Button,
  Callout,
  Dialog,
  Field,
  IconButton,
  NumberInput,
  Panel,
  Readout,
  SegmentedControl,
  Select,
  Switch,
  Tabs,
  TextInput,
} from '@design';
import {
  ConfirmAction,
  EmptyZone,
  FindingPanel,
  FormRow,
  InspectorHeader,
  MetricStrip,
  OperationLog,
  PortRangeInput,
  PropertyGrid,
  ProtocolSelect,
  ResourceList,
  RuleTable,
  SimulatorWorkbench,
  StatusBadge,
  TraceViewer,
  useSimulatorOperation,
} from '@modules/labs/simulators/shared';
import { TopologyCanvas } from '@three';
import { announce } from '@lib/dom';
import { formatCidr, pluralise } from '@lib/format';
import { describePeer } from '@simulation/net/rules';
import {
  SG_VS_NACL,
  SG_VS_NACL_HEADLINE,
  evaluate,
  referenceCycles,
  ruleVerdicts,
  safetyScore,
  simulateSgConnection,
} from './evaluate';
import {
  addRule,
  attachSecurityGroup,
  createSecurityGroup,
  deleteSecurityGroup,
  detachSecurityGroup,
  removeRule,
  setConnectivityTest,
  updateRule,
} from './operations';
import { draftFromRule } from './state';
import type { PropertyItem, ResourceListItem, RuleTableRow } from '@modules/labs/simulators/shared';
import type { OperationRecord, SimulatorWorkspaceProps } from '@simulation/types';
import type { TopologyEdge, TopologyGraph, TopologyNode, TopologyPathState } from '@three';
import type { ProtocolName } from '@simulation/net/protocols';
import type {
  RuleDraft,
  SecurityGroupsState,
  SgOperationOutcome,
  SgRule,
} from './types';

type InspectorTab = 'trace' | 'findings' | 'properties' | 'activity';
type DialogId = 'group' | 'attach' | 'rule' | null;

const EMPTY_DRAFT: RuleDraft = {
  protocol: 'tcp',
  fromPort: 443,
  toPort: 443,
  icmpType: null,
  icmpCode: null,
  peerKind: 'cidr',
  peerCidr: '0.0.0.0/0',
  peerGroupId: null,
  description: '',
};

function hopStates(trace: ReturnType<typeof simulateSgConnection>): ReadonlyMap<string, TopologyPathState> {
  const states = new Map<string, TopologyPathState>();
  for (const step of trace.steps) {
    const [name] = step.source.split('·');
    states.set(
      (name ?? step.source).trim(),
      step.verdict === 'allow' ? 'allowed' : step.verdict === 'deny' ? 'denied' : 'idle',
    );
  }
  return states;
}

function buildGraph(state: SecurityGroupsState, trace: ReturnType<typeof simulateSgConnection>): TopologyGraph {
  const nodes: TopologyNode[] = [];
  const edges: TopologyEdge[] = [];
  const hops = hopStates(trace);
  const hop = (name: string): TopologyPathState => hops.get(name) ?? 'idle';

  const test = state.test;
  const sourceInstance =
    test.sourceKind === 'instance'
      ? (state.instances.find((entry) => entry.id === test.sourceInstanceId) ?? null)
      : null;
  const destination =
    state.instances.find((entry) => entry.id === test.destinationInstanceId) ?? null;
  const sourceGroups = sourceInstance
    ? state.groups.filter((group) => sourceInstance.securityGroupIds.includes(group.id))
    : [];
  const destinationGroups = destination
    ? state.groups.filter((group) => destination.securityGroupIds.includes(group.id))
    : [];

  nodes.push({
    id: 'source',
    label: sourceInstance ? sourceInstance.name : `Internet ${formatCidr(test.sourceCidr)}`,
    kind: sourceInstance ? 'instance' : 'custom',
    layer: 0,
    detail: sourceInstance ? sourceInstance.privateIp : test.sourceCidr,
    order: 0,
    state: hop('Source') === 'denied' ? 'degraded' : 'idle',
  });

  sourceGroups.forEach((group, index) => {
    nodes.push({
      id: group.id,
      label: group.name,
      kind: 'security-group',
      layer: 1,
      detail: 'outbound',
      order: index,
      state: hop('Outbound rules') === 'idle' ? 'idle' : hop('Outbound rules'),
    });
    edges.push({
      id: `edge-source-${group.id}`,
      from: 'source',
      to: group.id,
      state: hop('Outbound rules'),
      label: 'egress',
    });
  });

  nodes.push({
    id: 'destination',
    label: destination ? destination.name : 'no destination',
    kind: destination ? 'instance' : 'custom',
    layer: 2,
    detail: destination ? destination.privateIp : 'select an instance',
    order: 0,
    state: hop('Destination') === 'denied' ? 'denied' : 'idle',
  });

  if (sourceGroups.length === 0) {
    edges.push({
      id: 'edge-source-destination',
      from: 'source',
      to: 'destination',
      state:
        hop('Outbound rules') === 'denied'
          ? 'denied'
          : hop('Inbound rules'),
      label: test.protocol === 'tcp' || test.protocol === 'udp' ? String(test.port) : test.protocol,
    });
  } else {
    for (const group of sourceGroups) {
      edges.push({
        id: `edge-${group.id}-destination`,
        from: group.id,
        to: 'destination',
        state: hop('Outbound rules'),
        label: test.protocol === 'tcp' || test.protocol === 'udp' ? String(test.port) : test.protocol,
      });
    }
  }

  destinationGroups.forEach((group, index) => {
    nodes.push({
      id: group.id,
      label: group.name,
      kind: 'security-group',
      layer: 3,
      detail: 'inbound',
      order: index,
      state: hop('Inbound rules') === 'idle' ? 'idle' : hop('Inbound rules'),
    });
    edges.push({
      id: `edge-destination-${group.id}`,
      from: group.id,
      to: 'destination',
      state: hop('Inbound rules'),
      label: 'ingress',
    });
    if (sourceGroups.length > 0 && destination) {
      edges.push({
        id: `edge-reply-${group.id}`,
        from: 'destination',
        to: group.id,
        state: hop('Return traffic'),
        label: 'reply',
      });
    }
  });

  const orphans = state.groups.filter(
    (group) =>
      !sourceGroups.some((entry) => entry.id === group.id) &&
      !destinationGroups.some((entry) => entry.id === group.id),
  );
  orphans.forEach((group, index) => {
    nodes.push({
      id: group.id,
      label: group.name,
      kind: 'security-group',
      layer: 0,
      detail: 'not attached',
      order: 10 + index,
      state: 'idle',
    });
  });

  return {
    nodes,
    edges,
    note: trace.summary,
  };
}

export default function SecurityGroupsWorkspace({
  state,
  onChange,
  onOperation,
  isCompact,
}: SimulatorWorkspaceProps<SecurityGroupsState>) {
  const ops = useSimulatorOperation({ onOperation });
  const [tab, setTab] = useState<InspectorTab>('trace');
  const [dialog, setDialog] = useState<DialogId>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [records, setRecords] = useState<readonly OperationRecord[]>([]);
  const [editingRuleId, setEditingRuleId] = useState<string | null>(null);
  const [ruleDirection, setRuleDirection] = useState<'inbound' | 'outbound'>('inbound');
  const [draft, setDraft] = useState<RuleDraft>(EMPTY_DRAFT);
  const [groupName, setGroupName] = useState('worker-sg');
  const [groupDescription, setGroupDescription] = useState('Batch workers');
  const [attachInstanceId, setAttachInstanceId] = useState('i-app');
  const [attachGroupId, setAttachGroupId] = useState('sg-db');

  const report = useMemo(() => {
    const base = evaluate(state);
    return { ...base, evaluatedAt: new Date().toISOString() };
  }, [state]);
  const trace = useMemo(() => simulateSgConnection(state), [state]);
  const score = useMemo(() => safetyScore(state), [state]);
  const graph = useMemo(() => buildGraph(state, trace), [state, trace]);
  const cycles = useMemo(() => referenceCycles(state), [state]);

  const selectedGroup = state.groups.find((entry) => entry.id === state.selectedGroupId) ?? null;
  const selectedInstance =
    state.instances.find((entry) => entry.id === state.selectedGroupId) ?? null;

  const commit = (outcome: SgOperationOutcome, label: string): void => {
    if (outcome.ok) {
      const record = ops.applied(label, outcome.message);
      setRecords((previous) => [record, ...previous].slice(0, 50));
      onChange(outcome.state);
      setNotice(outcome.message);
      return;
    }
    const record = ops.rejected(label, outcome.reason);
    setRecords((previous) => [record, ...previous].slice(0, 50));
    setNotice(outcome.reason);
    announce(outcome.reason, 'assertive');
  };

  const railItems: ResourceListItem[] = useMemo(() => {
    const items: ResourceListItem[] = [];
    for (const group of state.groups) {
      const attached = state.instances.filter((entry) => entry.securityGroupIds.includes(group.id));
      const worldOpen = group.inbound.filter(
        (rule) => rule.peer.kind === 'cidr' && rule.peer.value === '0.0.0.0/0',
      ).length;
      items.push({
        id: group.id,
        name: group.name,
        kind: 'security group',
        meta: `${pluralise(group.inbound.length + group.outbound.length, 'rule')} · ${pluralise(worldOpen, 'world-open port')}`,
        status: worldOpen > 0 ? 'warn' : attached.length > 0 ? 'ok' : 'idle',
        statusLabel: worldOpen > 0 ? 'exposed' : attached.length > 0 ? 'in use' : 'unattached',
      });
    }
    for (const instance of state.instances) {
      items.push({
        id: instance.id,
        name: instance.name,
        kind: 'instance',
        meta: `${instance.privateIp} · ${pluralise(instance.securityGroupIds.length, 'group')}`,
        status: instance.securityGroupIds.length > 0 ? 'ok' : 'error',
        statusLabel: instance.securityGroupIds.length > 0 ? 'protected' : 'no group',
      });
    }
    return items;
  }, [state]);

  const verdicts = useMemo(
    () => (selectedGroup ? ruleVerdicts(state, selectedGroup.id) : {}),
    [selectedGroup, state],
  );

  const ruleRows: readonly RuleTableRow[] = useMemo(() => {
    if (!selectedGroup) return [];
    return [...selectedGroup.inbound, ...selectedGroup.outbound].map((rule: SgRule) => ({
      id: rule.id,
      direction: rule.direction,
      protocol: rule.protocol,
      fromPort: rule.fromPort,
      toPort: rule.toPort,
      icmpType: rule.icmpType,
      icmpCode: rule.icmpCode,
      peer: describePeer(rule.peer),
      peerKind: rule.peer.kind === 'security-group' ? 'security-group' : 'cidr',
      description: rule.description,
      verdict: verdicts[rule.id]?.verdict ?? null,
      reason: verdicts[rule.id]?.reason,
      actions: (
        <Button
          size="sm"
          variant="ghost"
          onClick={() => {
            setEditingRuleId(rule.id);
            setRuleDirection(rule.direction);
            setDraft(draftFromRule(rule));
            setDialog('rule');
          }}
        >
          Edit
        </Button>
      ),
    }));
  }, [selectedGroup, verdicts]);

  const properties: readonly PropertyItem[] = useMemo(() => {
    if (selectedInstance) {
      return [
        { label: 'Private IP', value: selectedInstance.privateIp, mono: true },
        { label: 'Subnet', value: `${selectedInstance.subnetName} (${selectedInstance.subnetCidr})`, mono: true },
        {
          label: 'Attached groups',
          value:
            selectedInstance.securityGroupIds
              .map((id) => state.groups.find((group) => group.id === id)?.name ?? id)
              .join(', ') || 'none',
        },
      ];
    }
    if (!selectedGroup) return [];
    const attached = state.instances.filter((entry) => entry.securityGroupIds.includes(selectedGroup.id));
    return [
      { label: 'Group id', value: selectedGroup.id, mono: true },
      { label: 'Description', value: selectedGroup.description },
      { label: 'Inbound rules', value: String(selectedGroup.inbound.length), mono: true },
      { label: 'Outbound rules', value: String(selectedGroup.outbound.length), mono: true },
      {
        label: 'Attached instances',
        value: attached.length > 0 ? attached.map((entry) => entry.name).join(', ') : 'none',
      },
      {
        label: 'Mutual references',
        value: cycles.some((cycle) => cycle.includes(selectedGroup.name))
          ? 'yes — another group references this one back'
          : 'none',
      },
    ];
  }, [cycles, selectedGroup, selectedInstance, state.groups, state.instances]);

  const instanceOptions = state.instances.map((entry) => ({
    value: entry.id,
    label: `${entry.name} (${entry.privateIp})`,
  }));
  const groupOptions = state.groups.map((entry) => ({ value: entry.id, label: entry.name }));

  const openRuleDialog = (direction: 'inbound' | 'outbound'): void => {
    setEditingRuleId(null);
    setRuleDirection(direction);
    setDraft({ ...EMPTY_DRAFT, fromPort: 443, toPort: 443 });
    setDialog('rule');
  };

  const commitRule = (direction: 'inbound' | 'outbound'): void => {
    if (!selectedGroup) return;
    if (editingRuleId) {
      commit(
        updateRule(state, {
          groupId: selectedGroup.id,
          direction,
          ruleId: editingRuleId,
          patch: draft,
        }),
        'Updated a rule',
      );
    } else {
      commit(addRule(state, { groupId: selectedGroup.id, direction, draft }), 'Added a rule');
    }
    setDialog(null);
    setEditingRuleId(null);
  };

  const rail = (
    <Panel padding="sm" tone="flat">
      <ResourceList
        items={railItems}
        selectedId={state.selectedGroupId}
        onSelect={(id) => onChange({ ...state, selectedGroupId: id })}
        emptyLabel="No security groups"
        emptyHint="Create a group to start writing rules."
        ariaLabel="Security groups and instances"
      />
      <div className="flex flex-wrap gap-2 pt-3">
        <Button size="sm" variant="secondary" onClick={() => setDialog('group')}>
          New security group
        </Button>
        <Button size="sm" variant="ghost" onClick={() => setDialog('attach')}>
          Attach to instance
        </Button>
      </div>
    </Panel>
  );

  const canvas = (
    <div className="flex flex-col gap-4">
      <Panel padding="sm">
        <TopologyCanvas
          graph={graph}
          title="security-group-lab topology"
          selectedId={state.selectedGroupId}
          onSelect={(id) => onChange({ ...state, selectedGroupId: id })}
          pulse={!isCompact}
        />
      </Panel>

      <Panel padding="md">
        <h2 className="mb-2 text-meta text-[var(--text-secondary)]">Rule editor</h2>
        {selectedGroup ? (
          <div className="flex flex-col gap-3">
            <p className="text-small text-[var(--text-secondary)]">{selectedGroup.description}</p>
            <RuleTable
              rules={ruleRows}
              direction="both"
              onRemove={(ruleId) => {
                const rule = [...selectedGroup.inbound, ...selectedGroup.outbound].find(
                  (entry) => entry.id === ruleId,
                );
                if (!rule) return;
                commit(
                  removeRule(state, {
                    groupId: selectedGroup.id,
                    direction: rule.direction,
                    ruleId,
                  }),
                  'Deleted a rule',
                );
              }}
            />
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="secondary" onClick={() => openRuleDialog('inbound')}>
                Add inbound rule
              </Button>
              <Button size="sm" variant="ghost" onClick={() => openRuleDialog('outbound')}>
                Add outbound rule
              </Button>
            </div>
          </div>
        ) : (
          <EmptyZone
            title="No group selected"
            description="Choose a security group in the rail to read and edit its rules."
          />
        )}
      </Panel>

      <Panel padding="md">
        <h2 className="mb-2 text-meta text-[var(--text-secondary)]">Connectivity test</h2>
        <div className="flex flex-col gap-3">
          <SegmentedControl
            name="sg-source"
            label="Traffic source"
            value={state.test.sourceKind}
            onValueChange={(next) =>
              commit(
                setConnectivityTest(state, {
                  sourceKind: next === 'cidr' ? 'cidr' : 'instance',
                }),
                'Changed the test source',
              )
            }
            options={[
              { value: 'instance', label: 'Instance' },
              { value: 'cidr', label: 'CIDR' },
            ]}
          />
          {state.test.sourceKind === 'instance' ? (
            <FormRow label="Source instance" htmlFor="sg-source-instance-control">
              <Select
                id="sg-source-instance-control"
                options={instanceOptions}
                value={state.test.sourceInstanceId ?? ''}
                onChange={(event) =>
                  commit(
                    setConnectivityTest(state, { sourceInstanceId: event.target.value }),
                    'Changed the source instance',
                  )
                }
              />
            </FormRow>
          ) : (
            <FormRow label="Source CIDR" htmlFor="sg-source-cidr-control">
              <TextInput
                id="sg-source-cidr-control"
                value={state.test.sourceCidr}
                onChange={(event) =>
                  commit(
                    setConnectivityTest(state, { sourceCidr: event.target.value }),
                    'Changed the source CIDR',
                  )
                }
              />
            </FormRow>
          )}

          <FormRow label="Destination instance" htmlFor="sg-destination">
            <Select
              id="sg-destination"
              options={instanceOptions}
              value={state.test.destinationInstanceId ?? ''}
              onChange={(event) =>
                commit(
                  setConnectivityTest(state, { destinationInstanceId: event.target.value }),
                  'Changed the destination instance',
                )
              }
            />
          </FormRow>

          <div className="flex flex-wrap items-end gap-3">
            <ProtocolSelect
              id="sg-protocol"
              value={state.test.protocol}
              onChange={(protocol) => commit(setConnectivityTest(state, { protocol }), 'Changed the test protocol')}
            />
            {state.test.protocol === 'tcp' || state.test.protocol === 'udp' ? (
              <Field id="sg-port" label="Port">
                <NumberInput
                  id="sg-port"
                  value={String(state.test.port)}
                  min={0}
                  max={65_535}
                  onValueChange={(next) =>
                    commit(setConnectivityTest(state, { port: Number(next) }), 'Changed the test port')
                  }
                />
              </Field>
            ) : null}
            <Button
              variant="primary"
              onClick={() => {
                const result = simulateSgConnection(state);
                announce(
                  `${result.outcome === 'allow' ? 'Allowed' : 'Denied'}: ${result.summary}`,
                  result.outcome === 'allow' ? 'polite' : 'assertive',
                );
                setTab('trace');
              }}
            >
              Run the test
            </Button>
            <StatusBadge
              label={trace.outcome === 'allow' ? 'Allowed' : 'Denied'}
              tone={trace.outcome === 'allow' ? 'allow' : 'deny'}
            />
          </div>

          <Switch
            checked={state.test.evaluateReplyPath}
            onCheckedChange={(next) =>
              commit(
                setConnectivityTest(state, { evaluateReplyPath: next }),
                next ? 'Enabled the stateless comparison' : 'Returned to stateful evaluation',
              )
            }
            label="Compare as a stateless network ACL"
            description="Security groups are stateful, so the reply needs no rule. Turn this on to model an ACL, where the reply must match an outbound rule of its own."
          />
        </div>
      </Panel>

      <Callout variant="info" title={SG_VS_NACL_HEADLINE}>
        <dl className="flex flex-col gap-3">
          {SG_VS_NACL.map((point) => (
            <div key={point.heading}>
              <dt className="text-meta text-[var(--text-primary)]">{point.heading}</dt>
              <dd className="text-small text-[var(--text-secondary)]">
                Security group: {point.securityGroup}
              </dd>
              <dd className="text-small text-[var(--text-secondary)]">
                Network ACL: {point.networkAcl}
              </dd>
            </div>
          ))}
        </dl>
      </Callout>
    </div>
  );

  const inspector = (
    <div className="flex flex-col gap-4">
      <InspectorHeader
        title={selectedGroup?.name ?? selectedInstance?.name ?? 'Security groups'}
        subtitle={selectedGroup ? 'Security group' : selectedInstance ? 'Instance' : state.vpcName}
        id={selectedGroup?.id ?? selectedInstance?.id ?? state.vpcCidr}
        status={
          <StatusBadge
            label={`${score.score} / 100`}
            tone={score.band === 'critical' ? 'deny' : score.band === 'poor' ? 'warn' : 'allow'}
            title={`Safety score: ${score.band}`}
          />
        }
      />

      <Tabs
        label="Security group report"
        value={tab}
        onValueChange={(next) => setTab(next as InspectorTab)}
        items={[
          { id: 'trace', label: 'Trace' },
          { id: 'findings', label: 'Findings' },
          { id: 'properties', label: 'Properties' },
          { id: 'activity', label: 'Activity' },
        ]}
      />

      {tab === 'trace' ? (
        <>
          <Readout
            label="Safety score"
            value={`${score.score} / 100`}
            hint={`${score.band} — ${pluralise(score.contributors.length, 'penalty', 'penalties')} applied`}
          />
          <TraceViewer trace={trace} title="Why this result" />
        </>
      ) : null}

      {tab === 'findings' ? (
        <>
          <MetricStrip metrics={report.metrics} />
          <p className="text-small text-[var(--text-secondary)]">{report.headline}</p>
          <FindingPanel findings={report.findings} />
        </>
      ) : null}

      {tab === 'properties' ? (
        properties.length > 0 ? (
          <>
            <PropertyGrid items={properties} ariaLabel="Security group properties" />
            {selectedGroup ? (
              <ConfirmAction
                triggerLabel="Delete this security group"
                title={`Delete ${selectedGroup.name}?`}
                description="AWS refuses to delete a group that is attached to an instance or referenced by another group's rule. The operation will be rejected with the exact reason if it is not safe."
                confirmLabel="Delete group"
                destructive
                onConfirm={() =>
                  commit(deleteSecurityGroup(state, { groupId: selectedGroup.id }), 'Deleted a security group')
                }
              />
            ) : null}
            {selectedInstance ? (
              <div className="flex flex-col gap-2">
                {selectedInstance.securityGroupIds.map((groupId) => {
                  const group = state.groups.find((entry) => entry.id === groupId);
                  return (
                    <div key={groupId} className="flex items-center justify-between gap-3">
                      <span className="text-small">{group?.name ?? groupId}</span>
                      <IconButton
                        label={`Detach ${group?.name ?? groupId}`}
                        icon={<X aria-hidden="true" size={16} />}
                        onClick={() =>
                          commit(
                            detachSecurityGroup(state, {
                              instanceId: selectedInstance.id,
                              groupId,
                            }),
                            'Detached a security group',
                          )
                        }
                      />
                    </div>
                  );
                })}
              </div>
            ) : null}
          </>
        ) : (
          <EmptyZone
            title="Nothing selected"
            description="Choose a security group or an instance in the rail to inspect it."
          />
        )
      ) : null}

      {tab === 'activity' ? <OperationLog records={records} emptyLabel="No operations yet" /> : null}
    </div>
  );

  return (
    <>
      <SimulatorWorkbench
        topbar={
          <div className="flex flex-wrap items-center gap-3">
            <p className="text-small text-[var(--text-secondary)]">
              {state.vpcName} · {formatCidr(state.vpcCidr)}
            </p>
            <StatusBadge
              label={trace.outcome === 'allow' ? 'Path allowed' : 'Path denied'}
              tone={trace.outcome === 'allow' ? 'allow' : 'deny'}
            />
            {notice ? <span className="text-meta text-[var(--text-muted)]">{notice}</span> : null}
          </div>
        }
        rail={rail}
        canvas={canvas}
        inspector={inspector}
        railLabel="Groups"
        canvasLabel="Rules"
        inspectorLabel="Evaluation"
        ariaLabel="Security Groups simulator"
        forceCompact={isCompact ? true : undefined}
      />

      {dialog === 'group' ? (
        <Dialog
          open
          onOpenChange={(open) => (open ? undefined : setDialog(null))}
          title="Create a security group"
          description="A new group starts with the AWS default egress rule and no inbound rules."
          footer={
            <div className="flex justify-end gap-2">
              <Button variant="ghost" onClick={() => setDialog(null)}>
                Cancel
              </Button>
              <Button
                variant="primary"
                onClick={() => {
                  commit(
                    createSecurityGroup(state, { name: groupName, description: groupDescription }),
                    'Created a security group',
                  );
                  setDialog(null);
                }}
              >
                Create group
              </Button>
            </div>
          }
        >
          <div className="flex flex-col gap-3">
            <Field id="sg-new-name" label="Name">
              <TextInput
                id="sg-new-name"
                value={groupName}
                onChange={(event) => setGroupName(event.target.value)}
              />
            </Field>
            <Field id="sg-new-description" label="Description">
              <TextInput
                id="sg-new-description"
                value={groupDescription}
                onChange={(event) => setGroupDescription(event.target.value)}
              />
            </Field>
          </div>
        </Dialog>
      ) : null}

      {dialog === 'attach' ? (
        <Dialog
          open
          onOpenChange={(open) => (open ? undefined : setDialog(null))}
          title="Attach a security group"
          description="Every group on the interface is evaluated and any one of them can allow traffic."
          footer={
            <div className="flex justify-end gap-2">
              <Button variant="ghost" onClick={() => setDialog(null)}>
                Cancel
              </Button>
              <Button
                variant="primary"
                onClick={() => {
                  commit(
                    attachSecurityGroup(state, {
                      instanceId: attachInstanceId,
                      groupId: attachGroupId,
                    }),
                    'Attached a security group',
                  );
                  setDialog(null);
                }}
              >
                Attach
              </Button>
            </div>
          }
        >
          <div className="flex flex-col gap-3">
            <Field id="sg-attach-instance" label="Instance">
              <Select
                id="sg-attach-instance"
                options={instanceOptions}
                value={attachInstanceId}
                onChange={(event) => setAttachInstanceId(event.target.value)}
              />
            </Field>
            <Field id="sg-attach-group" label="Security group">
              <Select
                id="sg-attach-group"
                options={groupOptions}
                value={attachGroupId}
                onChange={(event) => setAttachGroupId(event.target.value)}
              />
            </Field>
          </div>
        </Dialog>
      ) : null}

      {dialog === 'rule' ? (
        <Dialog
          open
          onOpenChange={(open) => (open ? undefined : setDialog(null))}
          title={editingRuleId ? 'Edit rule' : 'Add a rule'}
          description="TCP and UDP use ports, ICMP uses a type and code, and all traffic uses -1. A rule needs a peer and a description."
          footer={
            <div className="flex justify-end gap-2">
              <Button variant="ghost" onClick={() => setDialog(null)}>
                Cancel
              </Button>
              <Button variant="primary" onClick={() => commitRule(ruleDirection)}>
                {editingRuleId ? 'Save rule' : 'Add rule'}
              </Button>
            </div>
          }
        >
          <div className="flex flex-col gap-3">
            <ProtocolSelect
              id="rule-protocol"
              value={draft.protocol}
              onChange={(protocol: ProtocolName) =>
                setDraft((previous) => ({
                  ...previous,
                  protocol,
                  fromPort: protocol === 'all' || protocol === 'icmp' ? -1 : 443,
                  toPort: protocol === 'all' || protocol === 'icmp' ? -1 : 443,
                  icmpType: protocol === 'icmp' ? 8 : null,
                  icmpCode: protocol === 'icmp' ? -1 : null,
                }))
              }
            />
            <PortRangeInput
              id="rule-ports"
              protocol={draft.protocol}
              from={draft.protocol === 'icmp' ? (draft.icmpType ?? -1) : draft.fromPort}
              to={draft.protocol === 'icmp' ? (draft.icmpCode ?? -1) : draft.toPort}
              onChange={({ from, to }) =>
                setDraft((previous) =>
                  previous.protocol === 'icmp'
                    ? { ...previous, icmpType: from, icmpCode: to }
                    : { ...previous, fromPort: from, toPort: to },
                )
              }
            />
            <SegmentedControl
              name="rule-peer"
              label="Source or destination"
              value={draft.peerKind}
              onValueChange={(next) =>
                setDraft((previous) => ({
                  ...previous,
                  peerKind: next === 'security-group' ? 'security-group' : 'cidr',
                }))
              }
              options={[
                { value: 'cidr', label: 'CIDR' },
                { value: 'security-group', label: 'Security group' },
              ]}
            />
            {draft.peerKind === 'cidr' ? (
              <Field id="rule-peer-cidr" label="CIDR" hint="0.0.0.0/0 means the whole internet.">
                <TextInput
                  id="rule-peer-cidr"
                  value={draft.peerCidr ?? ''}
                  onChange={(event) =>
                    setDraft((previous) => ({ ...previous, peerCidr: event.target.value }))
                  }
                />
              </Field>
            ) : (
              <Field id="rule-peer-group" label="Security group">
                <Select
                  id="rule-peer-group"
                  options={groupOptions}
                  value={draft.peerGroupId ?? ''}
                  onChange={(event) =>
                    setDraft((previous) => ({ ...previous, peerGroupId: event.target.value }))
                  }
                />
              </Field>
            )}
            <Field id="rule-description" label="Description" hint="Why does this rule exist?">
              <TextInput
                id="rule-description"
                value={draft.description}
                onChange={(event) =>
                  setDraft((previous) => ({ ...previous, description: event.target.value }))
                }
              />
            </Field>
          </div>
        </Dialog>
      ) : null}
    </>
  );
}
