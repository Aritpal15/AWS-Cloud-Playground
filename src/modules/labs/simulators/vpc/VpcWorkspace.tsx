/**
 * Amazon VPC workspace.
 *
 * Three zones, exactly as the workbench kit specifies: the rail lists the
 * network, the canvas is the live topology plus the connectivity test, and the
 * inspector carries the trace, the findings, the properties and the audit trail.
 *
 * Colour is information: an edge is saturated only when the current test
 * traverses it, so the diagram answers "why did that packet fail" rather than
 * decorating the screen.
 */
import { useMemo, useState } from 'react';
import {
  Button,
  Callout,
  Dialog,
  Field,
  NumberInput,
  Panel,
  SegmentedControl,
  Select,
  Tabs,
  TextInput,
} from '@design';
import {
  CidrInput,
  ConfirmAction,
  EmptyZone,
  FindingPanel,
  FormRow,
  InspectorHeader,
  MetricStrip,
  OperationLog,
  PropertyGrid,
  ProtocolSelect,
  ResourceList,
  SimulatorWorkbench,
  StatusBadge,
  TraceViewer,
  useSimulatorOperation,
} from '@modules/labs/simulators/shared';
import { TopologyCanvas } from '@three';
import { announce } from '@lib/dom';
import { formatCidr, formatCount, formatUsd, pluralise } from '@lib/format';
import { parseCidr } from '@simulation/net/ipv4';
import { protocolLabel } from '@simulation/net/protocols';
import { routeTargetLabel } from '@simulation/net/routes';
import {
  INTERNET_TEST_PEER,
  estimateMonthlyCost,
  subnetAccess,
  egressDecision,
  simulateConnection,
  evaluate,
} from './evaluate';
import {
  addRoute,
  associateRouteTable,
  createInternetGateway,
  createNatGateway,
  createRouteTable,
  createSubnet,
  createVpc,
  deleteSubnet,
  setConnectivityTest,
} from './operations';
import { subnetsInVpc, vpcAddressReport } from './state';
import type { PropertyItem, ResourceListItem } from '@modules/labs/simulators/shared';
import type { OperationRecord, SimulatorWorkspaceProps } from '@simulation/types';
import type {
  TopologyEdge,
  TopologyGraph,
  TopologyNode,
  TopologyPathState,
} from '@three';
import type { OperationOutcome, Subnet, VpcState } from './types';

type DialogId = 'vpc' | 'subnet' | 'route-table' | 'route' | 'nat' | 'igw' | null;
type InspectorTab = 'trace' | 'evaluation' | 'properties' | 'activity';

const ZONES = ['us-east-1a', 'us-east-1b', 'us-east-1c'];

function accessLabel(state: VpcState, subnet: Subnet): string {
  return subnetAccess(subnet, state);
}

function accessStatus(state: VpcState, subnet: Subnet): 'ok' | 'warn' | 'idle' {
  const access = subnetAccess(subnet, state);
  if (access === 'public') return 'ok';
  if (access === 'private') return 'ok';
  if (access === 'isolated') return 'warn';
  return 'idle';
}

/* ------------------------------------------------------------------------- *
 * Topology
 * ------------------------------------------------------------------------- */

function hopStates(trace: ReturnType<typeof simulateConnection>): ReadonlyMap<string, TopologyPathState> {
  const states = new Map<string, TopologyPathState>();
  for (const step of trace.steps) {
    const [name] = step.source.split('·');
    const key = (name ?? step.source).trim();
    states.set(
      key,
      step.verdict === 'allow' ? 'allowed' : step.verdict === 'deny' ? 'denied' : 'idle',
    );
  }
  return states;
}

function buildGraph(
  state: VpcState,
  trace: ReturnType<typeof simulateConnection>,
): TopologyGraph {
  const nodes: TopologyNode[] = [];
  const edges: TopologyEdge[] = [];
  const hops = hopStates(trace);
  const hop = (name: string): TopologyPathState => hops.get(name) ?? 'idle';

  const test = state.test;
  const sourceInstance =
    test.sourceKind === 'instance'
      ? (state.instances.find((entry) => entry.id === test.sourceInstanceId) ?? null)
      : null;
  const destinationInstance =
    test.destinationKind === 'instance'
      ? (state.instances.find((entry) => entry.id === test.destinationInstanceId) ?? null)
      : null;
  const sourceSubnet = sourceInstance
    ? (state.subnets.find((entry) => entry.id === sourceInstance.subnetId) ?? null)
    : null;
  const destinationSubnet = destinationInstance
    ? (state.subnets.find((entry) => entry.id === destinationInstance.subnetId) ?? null)
    : null;

  nodes.push({
    id: 'internet',
    label: 'Internet',
    kind: 'custom',
    layer: 0,
    detail: INTERNET_TEST_PEER,
    order: 0,
    state: 'idle',
  });

  const gateway = state.internetGateways.find((entry) => entry.vpcId !== null) ?? null;
  if (gateway) {
    nodes.push({
      id: gateway.id,
      label: gateway.name,
      kind: 'internet-gateway',
      layer: 1,
      detail: 'internet gateway',
      order: 0,
      state: hop('Internet gateway') === 'idle' ? 'idle' : hop('Internet gateway'),
    });
    edges.push({
      id: `edge-internet-${gateway.id}`,
      from: 'internet',
      to: gateway.id,
      state: test.sourceKind === 'internet' || test.destinationKind === 'internet' ? hop('Internet gateway') : 'idle',
      label: test.protocol === 'tcp' || test.protocol === 'udp' ? String(test.port) : protocolLabel(test.protocol),
    });
  }

  for (const nat of state.natGateways) {
    const host = state.subnets.find((entry) => entry.id === nat.subnetId) ?? null;
    const natState =
      test.sourceKind === 'instance' && sourceSubnet !== null && hop('NAT gateway') !== 'idle'
        ? hop('NAT gateway')
        : 'idle';
    nodes.push({
      id: nat.id,
      label: nat.name,
      kind: 'nat-gateway',
      layer: 2,
      detail: nat.publicIp,
      order: 1,
      state: host && accessLabel(state, host) === 'public' ? 'idle' : 'degraded',
    });
    if (gateway) {
      edges.push({
        id: `edge-${nat.id}-${gateway.id}`,
        from: nat.id,
        to: gateway.id,
        state: natState,
        label: 'egress',
      });
    }
  }

  const byZone = [...state.subnets].sort(
    (a, b) => a.availabilityZone.localeCompare(b.availabilityZone) || a.name.localeCompare(b.name),
  );
  byZone.forEach((subnet, index) => {
    const access = accessLabel(state, subnet);
    const routed = subnet.id === sourceSubnet?.id || subnet.id === destinationSubnet?.id;
    let subnetState: TopologyPathState = 'idle';
    if (routed && test.destinationKind === 'instance' && subnet.id === destinationSubnet?.id) {
      subnetState = hop('Subnet exposure');
    } else if (routed && test.sourceKind === 'instance' && subnet.id === sourceSubnet?.id) {
      subnetState = hop('Route lookup');
    }
    nodes.push({
      id: subnet.id,
      label: subnet.name,
      kind: 'subnet',
      layer: access === 'public' ? 2 : 3,
      detail: `${formatCidr(subnet.cidr)} · ${access}`,
      order: index,
      state: subnetState,
    });

    if (gateway && access === 'public') {
      edges.push({
        id: `edge-${subnet.id}-${gateway.id}`,
        from: gateway.id,
        to: subnet.id,
        state: subnet.id === destinationSubnet?.id && test.sourceKind === 'internet' ? hop('Subnet exposure') : 'idle',
        label: '0.0.0.0/0',
      });
    }

    const decision = egressDecision(subnet, state);
    if (decision.targetKind === 'nat' && decision.defaultEntry?.target.id) {
      const natId = decision.defaultEntry.target.id;
      if (state.natGateways.some((entry) => entry.id === natId)) {
        const onPath = subnet.id === sourceSubnet?.id && test.destinationKind === 'internet';
        edges.push({
          id: `edge-${subnet.id}-${natId}`,
          from: natId,
          to: subnet.id,
          state: onPath ? hop('NAT gateway') : access === 'public' ? 'allowed' : 'degraded',
          label: '0.0.0.0/0',
          bidirectional: true,
        });
      }
    }
  });

  const instances = [...state.instances].sort((a, b) => a.name.localeCompare(b.name));
  instances.forEach((instance, index) => {
    const subnet = state.subnets.find((entry) => entry.id === instance.subnetId) ?? null;
    const isSource = instance.id === sourceInstance?.id;
    const isDestination = instance.id === destinationInstance?.id;
    const unreachablePublic =
      subnet !== null && accessLabel(state, subnet) === 'public' && instance.publicIp === null;
    nodes.push({
      id: instance.id,
      label: instance.name,
      kind: 'instance',
      layer: 4,
      detail: instance.privateIp,
      order: index,
      state: isDestination
        ? hop('Security group inbound') === 'idle'
          ? 'idle'
          : hop('Security group inbound')
        : isSource
          ? hop('Source') === 'denied'
            ? 'degraded'
            : 'idle'
          : unreachablePublic
            ? 'degraded'
            : 'idle',
    });
    if (subnet) {
      edges.push({
        id: `edge-${instance.id}-${subnet.id}`,
        from: subnet.id,
        to: instance.id,
        state: isDestination
          ? hop('Public IPv4') === 'denied'
            ? 'denied'
            : hop('Security group inbound')
          : 'idle',
        label: 'ENI',
        bidirectional: true,
      });
    }
  });

  if (sourceSubnet && destinationSubnet && sourceSubnet.id !== destinationSubnet.id) {
    edges.push({
      id: `edge-${sourceSubnet.id}-${destinationSubnet.id}`,
      from: sourceSubnet.id,
      to: destinationSubnet.id,
      state: test.destinationKind === 'instance' && test.sourceKind === 'instance' ? hop('Route lookup') : 'idle',
      label: 'local route',
    });
  }

  return {
    nodes,
    edges,
    note: trace.summary,
  };
}

/* ------------------------------------------------------------------------- *
 * Workspace
 * ------------------------------------------------------------------------- */

export default function VpcWorkspace({
  state,
  onChange,
  onOperation,
  isCompact,
}: SimulatorWorkspaceProps<VpcState>) {
  const ops = useSimulatorOperation({ onOperation });
  const [tab, setTab] = useState<InspectorTab>('trace');
  const [dialog, setDialog] = useState<DialogId>(null);
  const [notice, setNotice] = useState<string | null>(null);
  // A local mirror of the audit trail this workspace renders. The shell owns
  // persistence; this keeps the Activity tab readable without a second source of
  // truth, because `useSimulatorOperation` hands back every record it appends.
  const [records, setRecords] = useState<readonly OperationRecord[]>([]);

  const [vpcName, setVpcName] = useState('staging-vpc');
  const [vpcCidr, setVpcCidr] = useState('172.31.0.0/16');
  const [subnetName, setSubnetName] = useState('data-1c');
  const [subnetCidr, setSubnetCidr] = useState('10.0.20.0/24');
  const [subnetZone, setSubnetZone] = useState(ZONES[0] ?? 'us-east-1a');
  const [subnetTable, setSubnetTable] = useState('rtb-private-a');
  const [routeTableName, setRouteTableName] = useState('app-rtb');
  const [routeTableId, setRouteTableId] = useState('rtb-private-b');
  const [routeDestination, setRouteDestination] = useState('0.0.0.0/0');
  const [routeTargetKind, setRouteTargetKind] = useState('igw');
  const [routeTargetId, setRouteTargetId] = useState('igw-main');
  const [natName, setNatName] = useState('prod-nat-1b');
  const [natSubnetId, setNatSubnetId] = useState('subnet-public-b');
  const [gatewayName, setGatewayName] = useState('staging-igw');

  const report = useMemo(() => {
    const base = evaluate(state);
    return { ...base, evaluatedAt: new Date().toISOString() };
  }, [state]);
  const trace = useMemo(() => simulateConnection(state), [state]);
  const graph = useMemo(() => buildGraph(state, trace), [state, trace]);
  const cost = useMemo(() => estimateMonthlyCost(state), [state]);

  const vpc = state.vpcs.find((entry) => entry.id === state.subnets[0]?.vpcId) ?? state.vpcs[0] ?? null;

  const commit = (outcome: OperationOutcome, label: string): void => {
    if (outcome.ok) {
      const record = ops.applied(label, outcome.message);
      setRecords((previous) => [record, ...previous].slice(0, 50));
      onChange(outcome.state);
      setNotice(outcome.message);
      setDialog(null);
      return;
    }
    const record = ops.rejected(label, outcome.reason);
    setRecords((previous) => [record, ...previous].slice(0, 50));
    setNotice(outcome.reason);
    announce(outcome.reason, 'assertive');
  };

  const railItems: ResourceListItem[] = useMemo(() => {
    const items: ResourceListItem[] = [];
    for (const entry of state.vpcs) {
      items.push({
        id: entry.id,
        name: entry.name,
        kind: 'VPC',
        meta: `${formatCidr(entry.cidr)} · ${entry.region}`,
        status: 'ok',
        statusLabel: 'available',
      });
    }
    for (const subnet of state.subnets) {
      const access = accessLabel(state, subnet);
      items.push({
        id: subnet.id,
        name: subnet.name,
        kind: `subnet · ${subnet.availabilityZone}`,
        meta: `${formatCidr(subnet.cidr)} · ${access}`,
        status: accessStatus(state, subnet),
        statusLabel: access,
      });
    }
    for (const table of state.routeTables) {
      const used = state.subnets.some((subnet) => subnet.routeTableId === table.id);
      items.push({
        id: table.id,
        name: table.name,
        kind: table.isMain ? 'route table · main' : 'route table',
        meta: pluralise(table.routes.length + 1, 'route'),
        status: used || table.isMain ? 'ok' : 'warn',
        statusLabel: used || table.isMain ? 'in use' : 'unassociated',
      });
    }
    for (const gateway of state.internetGateways) {
      items.push({
        id: gateway.id,
        name: gateway.name,
        kind: 'internet gateway',
        meta: gateway.vpcId === null ? 'detached' : 'attached',
        status: gateway.vpcId === null ? 'warn' : 'ok',
        statusLabel: gateway.vpcId === null ? 'detached' : 'attached',
      });
    }
    for (const nat of state.natGateways) {
      const host = state.subnets.find((entry) => entry.id === nat.subnetId) ?? null;
      const access = host ? accessLabel(state, host) : 'unknown';
      items.push({
        id: nat.id,
        name: nat.name,
        kind: 'NAT gateway',
        meta: `${nat.publicIp} · ${access}`,
        status: access === 'public' ? 'ok' : 'error',
        statusLabel: access === 'public' ? 'working' : 'cannot work',
      });
    }
    for (const instance of state.instances) {
      items.push({
        id: instance.id,
        name: instance.name,
        kind: 'instance',
        meta: instance.publicIp ?? instance.privateIp,
        status: 'ok',
        statusLabel: 'running',
      });
    }
    return items;
  }, [state]);

  const selectedItem = railItems.find((entry) => entry.id === state.selectedResourceId);
  const selectedSubnet = state.subnets.find((entry) => entry.id === state.selectedResourceId) ?? null;
  const selectedTable = state.routeTables.find((entry) => entry.id === state.selectedResourceId) ?? null;
  const selectedInstance = state.instances.find((entry) => entry.id === state.selectedResourceId) ?? null;

  const properties: readonly PropertyItem[] = useMemo(() => {
    if (selectedSubnet) {
      const access = accessLabel(state, selectedSubnet);
      const decision = egressDecision(selectedSubnet, state);
      return [
        { label: 'CIDR', value: formatCidr(selectedSubnet.cidr), mono: true },
        { label: 'Availability Zone', value: selectedSubnet.availabilityZone, mono: true },
        { label: 'Derived access', value: access },
        {
          label: 'Route table',
          value: decision.table ? decision.table.name : 'none',
          mono: true,
          hint: selectedSubnet.routeTableId === null ? 'using the main table' : undefined,
        },
        {
          label: 'Default route',
          value: decision.defaultEntry
            ? `${decision.defaultEntry.destination} → ${routeTargetLabel(decision.defaultEntry.target)}`
            : 'none',
          mono: true,
        },
        {
          label: 'Usable addresses',
          value: formatCount(
            Math.max(0, (parseCidr(selectedSubnet.cidr)?.totalAddresses ?? 0) - 5),
          ),
          mono: true,
          hint: 'AWS reserves five addresses in every subnet',
        },
        { label: 'Auto-assign public IPv4', value: selectedSubnet.mapPublicIpOnLaunch ? 'Yes' : 'No' },
      ];
    }
    if (selectedTable) {
      return [
        { label: 'VPC', value: selectedTable.vpcId, mono: true },
        { label: 'Main table', value: selectedTable.isMain ? 'Yes' : 'No' },
        { label: 'Routes', value: pluralise(selectedTable.routes.length, 'route'), mono: true },
        {
          label: 'Associated subnets',
          value: pluralise(
            state.subnets.filter((subnet) => subnet.routeTableId === selectedTable.id).length,
            'subnet',
          ),
        },
        {
          label: 'Local route',
          value: `${vpc?.cidr ?? '—'} → local`,
          mono: true,
          hint: 'created with the VPC, cannot be removed',
        },
      ];
    }
    if (selectedInstance) {
      const subnet = state.subnets.find((entry) => entry.id === selectedInstance.subnetId) ?? null;
      return [
        { label: 'Private IP', value: selectedInstance.privateIp, mono: true },
        { label: 'Public IPv4', value: selectedInstance.publicIp ?? 'none', mono: true },
        { label: 'Subnet', value: subnet?.name ?? 'none', mono: true },
        { label: 'Security group', value: selectedInstance.securityGroupName, mono: true },
        {
          label: 'Inbound rules',
          value: String(selectedInstance.inbound.length),
          mono: true,
          hint: 'the VPC simulator models inbound rules only',
        },
      ];
    }
    if (vpc) {
      const addresses = vpcAddressReport(vpc.cidr, subnetsInVpc(state, vpc.id).map((entry) => entry.cidr));
      return [
        { label: 'CIDR', value: formatCidr(vpc.cidr), mono: true },
        { label: 'Region', value: vpc.region, mono: true },
        { label: 'Addresses', value: formatCount(addresses.totalAddresses), mono: true },
        { label: 'Free addresses', value: formatCount(addresses.freeAddresses), mono: true },
        {
          label: 'Free /28 blocks',
          value: formatCount(addresses.freeBlocks),
          mono: true,
          hint: 'the smallest block AWS accepts',
        },
        { label: 'DNS hostnames', value: vpc.enableDnsHostnames ? 'Enabled' : 'Disabled' },
      ];
    }
    return [];
  }, [selectedInstance, selectedSubnet, selectedTable, state, vpc]);

  const subnetOptions = state.subnets.map((entry) => ({
    value: entry.id,
    label: `${entry.name} (${entry.cidr})`,
  }));
  const instanceOptions = state.instances.map((entry) => ({
    value: entry.id,
    label: `${entry.name} (${entry.privateIp})`,
  }));
  const tableOptions = state.routeTables.map((entry) => ({ value: entry.id, label: entry.name }));
  const gatewayOptions = state.internetGateways.map((entry) => ({ value: entry.id, label: entry.name }));
  const natOptions = state.natGateways.map((entry) => ({ value: entry.id, label: entry.name }));

  const targetOptions =
    routeTargetKind === 'nat' ? natOptions : routeTargetKind === 'igw' ? gatewayOptions : [];

  const rail = (
    <Panel padding="sm" tone="flat">
      <ResourceList
        items={railItems}
        selectedId={state.selectedResourceId}
        onSelect={(id) => onChange({ ...state, selectedResourceId: id })}
        emptyLabel="No VPC yet"
        emptyHint="Create a VPC to start the network."
        ariaLabel="VPC resources"
      />
      <div className="flex flex-wrap gap-2 pt-3">
        <Button size="sm" variant="secondary" onClick={() => setDialog('vpc')}>
          New VPC
        </Button>
        <Button size="sm" variant="ghost" onClick={() => setDialog('subnet')}>
          New subnet
        </Button>
        <Button size="sm" variant="ghost" onClick={() => setDialog('route-table')}>
          New route table
        </Button>
        <Button size="sm" variant="ghost" onClick={() => setDialog('route')}>
          Add route
        </Button>
        <Button size="sm" variant="ghost" onClick={() => setDialog('nat')}>
          New NAT gateway
        </Button>
        <Button size="sm" variant="ghost" onClick={() => setDialog('igw')}>
          New internet gateway
        </Button>
      </div>
    </Panel>
  );

  const canvas = (
    <div className="flex flex-col gap-4">
      <Panel padding="sm">
        <TopologyCanvas
          graph={graph}
          title="vpc-lab topology"
          selectedId={state.selectedResourceId}
          onSelect={(id) => onChange({ ...state, selectedResourceId: id })}
          pulse={!isCompact}
        />
      </Panel>

      <Panel padding="md">
        <h2 className="mb-2 text-meta text-[var(--text-secondary)]">Connectivity test</h2>
        <div className="flex flex-col gap-3">
          {/* Two segmented controls sit side by side here, so each needs a
              visible caption: identical-looking toggles would otherwise be
              impossible to tell apart (the `label` prop is aria-only). */}
          <div className="flex flex-col gap-1.5">
            <span aria-hidden className="text-[11px] text-[var(--text-faint)]">
              Source
            </span>
            <SegmentedControl
              name="vpc-source"
              label="Traffic source"
              value={state.test.sourceKind}
              onValueChange={(next) =>
                commit(
                  setConnectivityTest(state, { sourceKind: next === 'instance' ? 'instance' : 'internet' }),
                  'Changed the test source',
                )
              }
              options={[
                { value: 'internet', label: 'Internet' },
                { value: 'instance', label: 'Instance' },
              ]}
            />
          </div>
          {state.test.sourceKind === 'instance' ? (
            <FormRow label="Source instance" htmlFor="vpc-source-instance">
              <Select
                id="vpc-source-instance"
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
          ) : null}

          <div className="flex flex-col gap-1.5">
            <span aria-hidden className="text-[11px] text-[var(--text-faint)]">
              Destination
            </span>
            <SegmentedControl
              name="vpc-destination"
              label="Traffic destination"
              value={state.test.destinationKind}
              onValueChange={(next) =>
                commit(
                  setConnectivityTest(state, {
                    destinationKind: next === 'internet' ? 'internet' : 'instance',
                  }),
                  'Changed the test destination',
                )
              }
              options={[
                { value: 'instance', label: 'Instance' },
                { value: 'internet', label: 'Internet' },
              ]}
            />
          </div>
          {state.test.destinationKind === 'instance' ? (
            <FormRow label="Destination instance" htmlFor="vpc-destination-instance-control">
              <Select
                id="vpc-destination-instance-control"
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
          ) : null}

          <div className="flex flex-wrap items-end gap-3">
            <ProtocolSelect
              id="vpc-protocol"
              value={state.test.protocol}
              onChange={(protocol) => commit(setConnectivityTest(state, { protocol }), 'Changed the test protocol')}
            />
            {state.test.protocol === 'tcp' || state.test.protocol === 'udp' ? (
              <Field id="vpc-port" label="Port">
                <NumberInput
                  id="vpc-port"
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
                const result = simulateConnection(state);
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
        </div>
      </Panel>

      {notice ? (
        <Callout variant={report.findings.some((entry) => entry.severity === 'critical') ? 'warning' : 'info'} title={notice}>
          The inspector explains every hop that led to this result.
        </Callout>
      ) : null}
    </div>
  );

  const inspector = (
    <div className="flex flex-col gap-4">
      {selectedItem ? (
        <InspectorHeader
          title={selectedItem.name}
          subtitle={selectedItem.kind}
          id={selectedItem.id}
          status={
            <StatusBadge
              label={selectedItem.statusLabel ?? 'available'}
              tone={selectedItem.status === 'error' ? 'deny' : selectedItem.status === 'warn' ? 'warn' : 'allow'}
            />
          }
        />
      ) : (
        <InspectorHeader title={vpc?.name ?? 'No VPC'} subtitle="Network overview" id={vpc?.cidr ?? ''} />
      )}

      <Tabs
        label="VPC report"
        value={tab}
        onValueChange={(next) => setTab(next as InspectorTab)}
        items={[
          { id: 'trace', label: 'Trace' },
          { id: 'evaluation', label: 'Findings' },
          { id: 'properties', label: 'Properties' },
          { id: 'activity', label: 'Activity' },
        ]}
      />

      {tab === 'trace' ? (
        <>
          <TraceViewer trace={trace} title="Why this result" />
          <Panel padding="sm" tone="sunken">
            <p className="text-small text-[var(--text-secondary)]">
              {cost.natGatewayCount > 0
                ? `${pluralise(cost.natGatewayCount, 'NAT gateway', 'NAT gateways')} and ${pluralise(cost.publicIpv4Count, 'public IPv4 address')} cost ${formatUsd(cost.totalUsd)} per month.`
                : `No NAT gateway and ${pluralise(cost.publicIpv4Count, 'public IPv4 address')} cost ${formatUsd(cost.totalUsd)} per month.`}
            </p>
          </Panel>
        </>
      ) : null}

      {tab === 'evaluation' ? (
        <>
          <MetricStrip metrics={report.metrics} />
          <p className="text-small text-[var(--text-secondary)]">{report.headline}</p>
          <FindingPanel findings={report.findings} />
        </>
      ) : null}

      {tab === 'properties' ? (
        properties.length > 0 ? (
          <>
            <PropertyGrid items={properties} ariaLabel="Resource properties" />
            {selectedSubnet ? (
              <ConfirmAction
                triggerLabel="Delete this subnet"
                title={`Delete ${selectedSubnet.name}?`}
                description="AWS refuses to delete a subnet that still holds instances or a NAT gateway, so the operation will be rejected with the reason if it is not safe."
                confirmLabel="Delete subnet"
                destructive
                onConfirm={() => commit(deleteSubnet(state, { subnetId: selectedSubnet.id }), 'Deleted subnet')}
              />
            ) : null}
            {selectedTable && !selectedTable.isMain ? (
              <div className="pt-2">
                <FormRow label="Associate by subnet" htmlFor="vpc-assoc-subnet">
                  <Select
                    id="vpc-assoc-subnet"
                    options={subnetOptions}
                    value={subnetOptions[0]?.value ?? ''}
                    onChange={(event) =>
                      commit(
                        associateRouteTable(state, {
                          subnetId: event.target.value,
                          routeTableId: selectedTable.id,
                        }),
                        'Associated a route table',
                      )
                    }
                  />
                </FormRow>
              </div>
            ) : null}
          </>
        ) : (
          <EmptyZone
            title="Nothing selected"
            description="Choose a subnet, route table or instance in the rail to inspect it."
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
              {vpc ? `${vpc.name} · ${formatCidr(vpc.cidr)} · ${vpc.region}` : 'No VPC yet'}
            </p>
            <StatusBadge label={trace.outcome === 'allow' ? 'Path allowed' : 'Path denied'} tone={trace.outcome === 'allow' ? 'allow' : 'deny'} />
          </div>
        }
        rail={rail}
        canvas={canvas}
        inspector={inspector}
        railLabel="Network"
        canvasLabel="Topology"
        inspectorLabel="Evaluation"
        ariaLabel="Amazon VPC simulator"
        forceCompact={isCompact ? true : undefined}
      />

      <DialogHost
        dialog={dialog}
        onClose={() => setDialog(null)}
        vpcName={vpcName}
        setVpcName={setVpcName}
        vpcCidr={vpcCidr}
        setVpcCidr={setVpcCidr}
        subnetName={subnetName}
        setSubnetName={setSubnetName}
        subnetCidr={subnetCidr}
        setSubnetCidr={setSubnetCidr}
        subnetZone={subnetZone}
        setSubnetZone={setSubnetZone}
        subnetTable={subnetTable}
        setSubnetTable={setSubnetTable}
        routeTableName={routeTableName}
        setRouteTableName={setRouteTableName}
        routeTableId={routeTableId}
        setRouteTableId={setRouteTableId}
        routeDestination={routeDestination}
        setRouteDestination={setRouteDestination}
        routeTargetKind={routeTargetKind}
        setRouteTargetKind={(next) => {
          setRouteTargetKind(next);
          setRouteTargetId(next === 'nat' ? (state.natGateways[0]?.id ?? '') : (state.internetGateways[0]?.id ?? ''));
        }}
        routeTargetId={routeTargetId}
        setRouteTargetId={setRouteTargetId}
        natName={natName}
        setNatName={setNatName}
        natSubnetId={natSubnetId}
        setNatSubnetId={setNatSubnetId}
        gatewayName={gatewayName}
        setGatewayName={setGatewayName}
        state={state}
        subnetOptions={subnetOptions}
        tableOptions={tableOptions}
        targetOptions={targetOptions}
        onCommit={commit}
      />
    </>
  );
}

/* ------------------------------------------------------------------------- *
 * Dialogs
 * ------------------------------------------------------------------------- */

interface DialogHostProps {
  readonly dialog: DialogId;
  readonly onClose: () => void;
  readonly state: VpcState;
  readonly vpcName: string;
  readonly setVpcName: (next: string) => void;
  readonly vpcCidr: string;
  readonly setVpcCidr: (next: string) => void;
  readonly subnetName: string;
  readonly setSubnetName: (next: string) => void;
  readonly subnetCidr: string;
  readonly setSubnetCidr: (next: string) => void;
  readonly subnetZone: string;
  readonly setSubnetZone: (next: string) => void;
  readonly subnetTable: string;
  readonly setSubnetTable: (next: string) => void;
  readonly routeTableName: string;
  readonly setRouteTableName: (next: string) => void;
  readonly routeTableId: string;
  readonly setRouteTableId: (next: string) => void;
  readonly routeDestination: string;
  readonly setRouteDestination: (next: string) => void;
  readonly routeTargetKind: string;
  readonly setRouteTargetKind: (next: string) => void;
  readonly routeTargetId: string;
  readonly setRouteTargetId: (next: string) => void;
  readonly natName: string;
  readonly setNatName: (next: string) => void;
  readonly natSubnetId: string;
  readonly setNatSubnetId: (next: string) => void;
  readonly gatewayName: string;
  readonly setGatewayName: (next: string) => void;
  readonly subnetOptions: readonly { readonly value: string; readonly label: string }[];
  readonly tableOptions: readonly { readonly value: string; readonly label: string }[];
  readonly targetOptions: readonly { readonly value: string; readonly label: string }[];
  readonly onCommit: (outcome: OperationOutcome, label: string) => void;
}

function DialogHost(props: DialogHostProps) {
  const {
    dialog,
    onClose,
    state,
    vpcName,
    setVpcName,
    vpcCidr,
    setVpcCidr,
    subnetName,
    setSubnetName,
    subnetCidr,
    setSubnetCidr,
    subnetZone,
    setSubnetZone,
    subnetTable,
    setSubnetTable,
    routeTableName,
    setRouteTableName,
    routeTableId,
    setRouteTableId,
    routeDestination,
    setRouteDestination,
    routeTargetKind,
    setRouteTargetKind,
    routeTargetId,
    setRouteTargetId,
    natName,
    setNatName,
    natSubnetId,
    setNatSubnetId,
    gatewayName,
    setGatewayName,
    subnetOptions,
    tableOptions,
    targetOptions,
    onCommit,
  } = props;

  const vpc = state.vpcs[0];

  if (dialog === 'vpc') {
    return (
      <Dialog
        open
        onOpenChange={(open) => (open ? undefined : onClose())}
        title="Create a VPC"
        description="AWS allows a /16 to /28 block and rejects any block that overlaps an existing VPC."
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button
              variant="primary"
              onClick={() => onCommit(createVpc(state, { name: vpcName, cidr: vpcCidr }), 'Created a VPC')}
            >
              Create VPC
            </Button>
          </div>
        }
      >
        <div className="flex flex-col gap-3">
          <Field id="new-vpc-name" label="Name">
            <TextInput id="new-vpc-name" value={vpcName} onChange={(event) => setVpcName(event.target.value)} />
          </Field>
          <CidrInput id="new-vpc-cidr" label="IPv4 CIDR block" value={vpcCidr} onChange={setVpcCidr} />
        </div>
      </Dialog>
    );
  }

  if (dialog === 'subnet') {
    return (
      <Dialog
        open
        onOpenChange={(open) => (open ? undefined : onClose())}
        title="Create a subnet"
        description="The block must sit inside the VPC, must not overlap a sibling, and must be no smaller than /28."
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button
              variant="primary"
              onClick={() =>
                onCommit(
                  createSubnet(state, {
                    name: subnetName,
                    vpcId: vpc?.id ?? '',
                    cidr: subnetCidr,
                    availabilityZone: subnetZone,
                    routeTableId: subnetTable.length > 0 ? subnetTable : null,
                  }),
                  'Created a subnet',
                )
              }
            >
              Create subnet
            </Button>
          </div>
        }
      >
        <div className="flex flex-col gap-3">
          <Field id="new-subnet-name" label="Name">
            <TextInput
              id="new-subnet-name"
              value={subnetName}
              onChange={(event) => setSubnetName(event.target.value)}
            />
          </Field>
          <CidrInput id="new-subnet-cidr" label="IPv4 CIDR block" value={subnetCidr} onChange={setSubnetCidr} />
          <Field id="new-subnet-zone" label="Availability Zone">
            <Select
              id="new-subnet-zone"
              value={subnetZone}
              options={ZONES.map((zone) => ({ value: zone, label: zone }))}
              onChange={(event) => setSubnetZone(event.target.value)}
            />
          </Field>
          <Field id="new-subnet-table" label="Route table" hint="The main table applies when you pick none.">
            <Select
              id="new-subnet-table"
              value={subnetTable}
              options={tableOptions}
              onChange={(event) => setSubnetTable(event.target.value)}
            />
          </Field>
        </div>
      </Dialog>
    );
  }

  if (dialog === 'route-table') {
    return (
      <Dialog
        open
        onOpenChange={(open) => (open ? undefined : onClose())}
        title="Create a route table"
        description="A new table only carries the implicit local route until you add one."
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button
              variant="primary"
              onClick={() =>
                onCommit(
                  createRouteTable(state, { name: routeTableName, vpcId: vpc?.id ?? '' }),
                  'Created a route table',
                )
              }
            >
              Create table
            </Button>
          </div>
        }
      >
        <Field id="new-rtb-name" label="Name">
          <TextInput
            id="new-rtb-name"
            value={routeTableName}
            onChange={(event) => setRouteTableName(event.target.value)}
          />
        </Field>
      </Dialog>
    );
  }

  if (dialog === 'route') {
    return (
      <Dialog
        open
        onOpenChange={(open) => (open ? undefined : onClose())}
        title="Add a route"
        description="Longest-prefix match decides: 0.0.0.0/0 is only used when nothing more specific matches."
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button
              variant="primary"
              onClick={() =>
                onCommit(
                  addRoute(state, {
                    routeTableId,
                    destination: routeDestination,
                    targetKind: routeTargetKind === 'nat' ? 'nat' : routeTargetKind === 'vpc-endpoint' ? 'vpc-endpoint' : 'igw',
                    targetId: routeTargetId,
                  }),
                  'Added a route',
                )
              }
            >
              Add route
            </Button>
          </div>
        }
      >
        <div className="flex flex-col gap-3">
          <Field id="route-table" label="Route table">
            <Select
              id="route-table"
              value={routeTableId}
              options={tableOptions}
              onChange={(event) => setRouteTableId(event.target.value)}
            />
          </Field>
          <CidrInput
            id="route-destination"
            label="Destination"
            value={routeDestination}
            onChange={setRouteDestination}
          />
          <Field id="route-target-kind" label="Target">
            <Select
              id="route-target-kind"
              value={routeTargetKind}
              options={[
                { value: 'igw', label: 'Internet gateway' },
                { value: 'nat', label: 'NAT gateway' },
                { value: 'vpc-endpoint', label: 'VPC endpoint' },
              ]}
              onChange={(event) => setRouteTargetKind(event.target.value)}
            />
          </Field>
          {routeTargetKind === 'vpc-endpoint' ? (
            <Field id="route-target-id" label="Endpoint id" hint="For example vpce-0a1b2c3d.">
              <TextInput
                id="route-target-id"
                value={routeTargetId}
                onChange={(event) => setRouteTargetId(event.target.value)}
              />
            </Field>
          ) : (
            <Field id="route-target-id" label="Gateway">
              <Select
                id="route-target-id"
                value={routeTargetId}
                options={targetOptions}
                onChange={(event) => setRouteTargetId(event.target.value)}
              />
            </Field>
          )}
        </div>
      </Dialog>
    );
  }

  if (dialog === 'nat') {
    return (
      <Dialog
        open
        onOpenChange={(open) => (open ? undefined : onClose())}
        title="Create a NAT gateway"
        description="A NAT gateway must live in a public subnet: it forwards through that subnet's own route table."
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button
              variant="primary"
              onClick={() =>
                onCommit(createNatGateway(state, { name: natName, subnetId: natSubnetId }), 'Created a NAT gateway')
              }
            >
              Create NAT gateway
            </Button>
          </div>
        }
      >
        <div className="flex flex-col gap-3">
          <Field id="new-nat-name" label="Name">
            <TextInput id="new-nat-name" value={natName} onChange={(event) => setNatName(event.target.value)} />
          </Field>
          <Field id="new-nat-subnet" label="Subnet" hint="Only public subnets will be accepted.">
            <Select
              id="new-nat-subnet"
              value={natSubnetId}
              options={subnetOptions}
              onChange={(event) => setNatSubnetId(event.target.value)}
            />
          </Field>
        </div>
      </Dialog>
    );
  }

  if (dialog === 'igw') {
    return (
      <Dialog
        open
        onOpenChange={(open) => (open ? undefined : onClose())}
        title="Create an internet gateway"
        description="A VPC can have exactly one internet gateway attached."
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button
              variant="primary"
              onClick={() =>
                onCommit(
                  createInternetGateway(state, { name: gatewayName, vpcId: vpc?.id ?? '' }),
                  'Created an internet gateway',
                )
              }
            >
              Create gateway
            </Button>
          </div>
        }
      >
        <Field id="new-igw-name" label="Name">
          <TextInput
            id="new-igw-name"
            value={gatewayName}
            onChange={(event) => setGatewayName(event.target.value)}
          />
        </Field>
      </Dialog>
    );
  }

  return null;
}
