/**
 * Amazon EC2 workspace.
 *
 * The rail lists every instance including terminated ones (they stay as
 * history); the canvas is the selected instance and its operations; the
 * inspector is the report, the last decision trace, the findings and the log.
 */
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Play, RotateCw, Square, Trash2 } from 'lucide-react';
import {
  Badge,
  Button,
  Callout,
  Checkbox,
  DataTable,
  Dialog,
  EmptyState,
  NumberInput,
  Panel,
  SectionHeader,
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
  PropertyGrid,
  ResourceList,
  SimulatorWorkbench,
  StatusBadge,
  TagEditor,
  TraceViewer,
  useSimulatorOperation,
} from '@modules/labs/simulators/shared';
import type { OperationRecord, SimulatorWorkspaceProps } from '@simulation/types';
import { SIMULATED_ACCOUNT } from '@lib/constants';
import { announce } from '@lib/dom';
import { clampNumber, type Tag } from '@lib/validation';
import { formatCount, formatDateTime, formatUsd } from '@lib/format';
import type {
  EbsVolume,
  EbsVolumeType,
  Ec2Instance,
  Ec2State,
  OperationOutcome,
  WorkloadHint,
} from './types';
import {
  addVolume,
  attachInstanceProfile,
  attachSecurityGroup,
  detachSecurityGroup,
  detachVolume,
  launchInstance,
  modifyVolume,
  rebootInstance,
  setDetailedMonitoring,
  setInstanceTags,
  setInstanceWorkload,
  settleInstanceState,
  startInstance,
  stopInstance,
  terminateInstance,
} from './operations';
import {
  AMIS,
  EBS_TYPE_LABELS,
  EBS_TYPE_ORDER,
  findAmi,
  INSTANCE_TYPES,
  INSTANCE_TYPE_IDS,
  volumeMonthlyUsd,
} from './cost';
import { instanceVolumes, openToWorldSummary, subnetFor } from './domain';
import { evaluate } from './evaluate';
import './ec2-workspace.css';

type RunOperation = (outcome: OperationOutcome) => void;

/** The launch form's shape, kept explicit so the select values stay strings. */
interface LaunchDraft {
  name: string;
  instanceType: string;
  amiId: string;
  availabilityZone: string;
  subnetId: string;
  keyPairName: string;
  iamInstanceProfile: string;
  securityGroupIds: string[];
  userData: boolean;
  detailedMonitoring: boolean;
  workload: WorkloadHint;
  rootSizeGb: string;
  rootType: EbsVolumeType;
  rootEncrypted: boolean;
  deleteOnTermination: boolean;
}

const STATE_LABELS: Readonly<Record<Ec2Instance['state'], string>> = {
  pending: 'Pending',
  running: 'Running',
  stopping: 'Stopping',
  stopped: 'Stopped',
  terminated: 'Terminated',
};

const STATE_TONES: Readonly<
  Record<Ec2Instance['state'], 'allow' | 'warn' | 'deny' | 'neutral'>
> = {
  pending: 'warn',
  running: 'allow',
  stopping: 'warn',
  stopped: 'neutral',
  terminated: 'deny',
};

function InstanceSettings({
  state,
  instance,
  run,
}: {
  readonly state: Ec2State;
  readonly instance: Ec2Instance;
  readonly run: RunOperation;
}) {
  const spec = INSTANCE_TYPES[instance.instanceType];
  const subnet = subnetFor(state, instance.subnetId);
  const ami = findAmi(instance.amiId);
  const terminated = instance.state === 'terminated';

  return (
    <div className="acp-sim-stack">
      <Panel tone="sunken" padding="md">
        <SectionHeader level={3} title="Instance" description="Shape, image and placement" />
        <PropertyGrid
          columns={2}
          items={[
            { label: 'Instance type', value: instance.instanceType, mono: true },
            {
              label: 'Shape',
              value: spec ? `${spec.vcpu} vCPU · ${formatCount(spec.memoryGiB)} GiB` : 'Unknown type',
              mono: true,
            },
            { label: 'AMI', value: ami?.label ?? instance.amiId },
            { label: 'Architecture', value: spec?.architecture ?? 'unknown', mono: true },
            { label: 'Availability zone', value: instance.availabilityZone, mono: true },
            {
              label: 'Subnet',
              value: subnet ? `${subnet.id} · ${subnet.cidr}` : instance.subnetId,
              mono: true,
            },
            { label: 'Private address', value: instance.privateIp, mono: true },
            { label: 'Public address', value: instance.publicIp ?? 'None', mono: true },
            { label: 'Key pair', value: instance.keyPairName ?? 'None' },
            { label: 'Launched', value: instance.launchedOn.slice(0, 16).replace('T', ' '), mono: true },
          ]}
        />
      </Panel>

      <Panel tone="sunken" padding="md">
        <SectionHeader
          level={3}
          title="IAM and monitoring"
          description="Credentials come from the profile; monitoring decides how often metrics arrive"
        />
        <div className="acp-sim-form">
          <Select
            id="ec2-profile"
            label="IAM instance profile"
            value={instance.iamInstanceProfile ?? ''}
            disabled={terminated}
            options={[
              { value: '', label: 'None' },
              ...state.instanceProfiles.map((profile) => ({ value: profile, label: profile })),
            ]}
            onChange={(event) =>
              run(
                attachInstanceProfile(
                  state,
                  instance.id,
                  event.currentTarget.value === '' ? null : event.currentTarget.value,
                ),
              )
            }
            hint="A profile delivers rotating credentials; no access key is stored on the instance"
          />
          <Select
            id="ec2-workload"
            label="Workload"
            value={instance.workload}
            disabled={terminated}
            options={[
              { value: 'web', label: 'Web tier' },
              { value: 'batch', label: 'Batch' },
              { value: 'database', label: 'Database' },
              { value: 'temporary', label: 'Temporary' },
            ]}
            onChange={(event) =>
              run(setInstanceWorkload(state, instance.id, event.currentTarget.value as WorkloadHint))
            }
            hint="How the instance type and its volumes are judged"
          />
          <Switch
            checked={instance.detailedMonitoring}
            disabled={terminated}
            label="Detailed monitoring"
            description="One-minute CloudWatch metrics instead of five"
            onCheckedChange={(next) => run(setDetailedMonitoring(state, instance.id, next))}
          />
          <Switch
            checked={instance.userData}
            disabled
            label="User data"
            description="Present at launch; read once by cloud-init, never on reboot"
            onCheckedChange={() => undefined}
          />
        </div>
      </Panel>
    </div>
  );
}

function VolumePanel({
  state,
  instance,
  run,
}: {
  readonly state: Ec2State;
  readonly instance: Ec2Instance;
  readonly run: RunOperation;
}) {
  const [deviceName, setDeviceName] = useState('/dev/xvdf');
  const [sizeGb, setSizeGb] = useState('100');
  const [type, setType] = useState<EbsVolumeType>('gp3');
  const [encrypted, setEncrypted] = useState(true);
  const [deleteOnTermination, setDeleteOnTermination] = useState(true);

  const [modifyId, setModifyId] = useState('');
  const [modifyType, setModifyType] = useState<EbsVolumeType | ''>('');
  const [modifySize, setModifySize] = useState('');

  const volumes = instanceVolumes(state, instance.id);
  const terminated = instance.state === 'terminated';
  const selectedVolume = volumes.find((volume) => volume.id === modifyId) ?? volumes[0];

  const columns = [
    {
      id: 'name',
      header: 'Volume',
      sortValue: (volume: EbsVolume) => volume.name,
      cell: (volume: EbsVolume) => <span className="acp-mono">{volume.name}</span>,
    },
    {
      id: 'device',
      header: 'Device',
      sortValue: (volume: EbsVolume) => volume.deviceName,
      cell: (volume: EbsVolume) => volume.deviceName,
    },
    {
      id: 'type',
      header: 'Type',
      sortValue: (volume: EbsVolume) => volume.type,
      cell: (volume: EbsVolume) => volume.type,
    },
    {
      id: 'size',
      header: 'Size',
      numeric: true,
      sortValue: (volume: EbsVolume) => volume.sizeGb,
      cell: (volume: EbsVolume) => `${formatCount(volume.sizeGb)} GB`,
    },
    {
      id: 'encryption',
      header: 'Encryption',
      sortValue: (volume: EbsVolume) => (volume.encrypted ? 1 : 0),
      cell: (volume: EbsVolume) => (
        <Badge tone={volume.encrypted ? 'good' : 'deny'}>
          {volume.encrypted ? 'Encrypted' : 'Unencrypted'}
        </Badge>
      ),
    },
    {
      id: 'cost',
      header: 'Monthly',
      numeric: true,
      sortValue: (volume: EbsVolume) => volumeMonthlyUsd(volume),
      cell: (volume: EbsVolume) => formatUsd(volumeMonthlyUsd(volume)),
    },
    {
      id: 'actions',
      header: 'Actions',
      cell: (volume: EbsVolume) => (
        <ConfirmAction
          triggerLabel="Detach"
          triggerVariant="ghost"
          triggerDisabled={terminated}
          title={`Detach ${volume.name}?`}
          description={`The data survives, but the volume becomes orphaned and keeps billing ${formatUsd(
            volumeMonthlyUsd(volume),
          )} a month until it is deleted or reattached.`}
          confirmLabel="Detach volume"
          destructive
          onConfirm={() => run(detachVolume(state, volume.id))}
        />
      ),
    },
  ];

  return (
    <div className="acp-sim-stack">
      <Panel tone="sunken" padding="none">
        <div className="acp-sim-panel-head">
          <SectionHeader
            level={3}
            title="Volumes"
            rule={false}
            description="EBS volumes survive stop and reboot; only terminate deletes them"
          />
        </div>
        <DataTable
          caption={`EBS volumes attached to ${instance.name}`}
          columns={columns}
          rows={volumes}
          rowKey={(volume) => volume.id}
          density="dense"
          emptyTitle="No volumes"
          emptyBody="Attach a volume to give this instance storage"
        />
      </Panel>

      <Panel tone="sunken" padding="md">
        <SectionHeader level={3} title="Attach a volume" description="Encryption is decided here, once" />
        <form
          className="acp-sim-form"
          onSubmit={(event) => {
            event.preventDefault();
            run(
              addVolume(state, instance.id, {
                deviceName,
                sizeGb: Math.round(clampNumber(Number(sizeGb), 1, 65_536)),
                type,
                encrypted,
                deleteOnTermination,
              }),
            );
          }}
        >
          <TextInput
            id="ec2-volume-device"
            label="Device name"
            value={deviceName}
            autoComplete="off"
            onChange={(event) => setDeviceName(event.currentTarget.value)}
            hint="For example /dev/xvdf"
          />
          <NumberInput
            id="ec2-volume-size"
            label="Size"
            unit="GB"
            value={sizeGb}
            min={1}
            max={65_536}
            onValueChange={setSizeGb}
          />
          <Select
            id="ec2-volume-type"
            label="Volume type"
            value={type}
            options={EBS_TYPE_ORDER.map((id) => ({ value: id, label: EBS_TYPE_LABELS[id] }))}
            onChange={(event) => setType(event.currentTarget.value as EbsVolumeType)}
          />
          <Checkbox
            label="Encrypt this volume"
            description="Encryption cannot be added to an existing volume later"
            checked={encrypted}
            onChange={(event) => setEncrypted(event.currentTarget.checked)}
          />
          <Checkbox
            label="Delete on termination"
            checked={deleteOnTermination}
            onChange={(event) => setDeleteOnTermination(event.currentTarget.checked)}
          />
          <Button type="submit" variant="primary" disabled={terminated}>
            Attach volume
          </Button>
        </form>
      </Panel>

      <Panel tone="sunken" padding="md">
        <SectionHeader
          level={3}
          title="Modify a volume"
          description="Type and size change without downtime; encryption cannot"
        />
        <form
          className="acp-sim-form"
          onSubmit={(event) => {
            event.preventDefault();
            if (!selectedVolume) return;
            run(
              modifyVolume(state, selectedVolume.id, {
                type: modifyType === '' ? undefined : modifyType,
                sizeGb:
                  modifySize.trim() === ''
                    ? undefined
                    : Math.round(clampNumber(Number(modifySize), 1, 65_536)),
              }),
            );
          }}
        >
          <Select
            id="ec2-modify-volume"
            label="Volume"
            value={selectedVolume?.id ?? ''}
            options={volumes.map((volume) => ({
              value: volume.id,
              label: `${volume.name} · ${volume.sizeGb} GB ${volume.type}`,
            }))}
            onChange={(event) => setModifyId(event.currentTarget.value)}
          />
          <Select
            id="ec2-modify-type"
            label="New type"
            value={modifyType}
            options={[
              { value: '', label: 'Keep current type' },
              ...EBS_TYPE_ORDER.map((id) => ({ value: id, label: EBS_TYPE_LABELS[id] })),
            ]}
            onChange={(event) => setModifyType(event.currentTarget.value as EbsVolumeType | '')}
          />
          <NumberInput
            id="ec2-modify-size"
            label="New size"
            unit="GB"
            value={modifySize}
            min={1}
            max={65_536}
            onValueChange={setModifySize}
            hint="Volumes can only grow"
          />
          <Button type="submit" variant="primary" disabled={terminated || volumes.length === 0}>
            Modify volume
          </Button>
        </form>
      </Panel>
    </div>
  );
}

function SecurityPanel({
  state,
  instance,
  run,
}: {
  readonly state: Ec2State;
  readonly instance: Ec2Instance;
  readonly run: RunOperation;
}) {
  const attached = state.securityGroups.filter((group) =>
    instance.securityGroupIds.includes(group.id),
  );
  const unattached = state.securityGroups.filter(
    (group) => !instance.securityGroupIds.includes(group.id),
  );
  const exposed = openToWorldSummary(state, instance);

  return (
    <div className="acp-sim-stack">
      <Panel tone="sunken" padding="md">
        <SectionHeader
          level={3}
          title="Security groups"
          description="Every attached group is evaluated; any one of them can allow traffic"
          meta={`${formatCount(attached.length)} attached`}
        />
        {attached.length === 0 ? (
          <EmptyZone
            title="No security group"
            description="An instance without a security group accepts no inbound traffic"
          />
        ) : (
          <ul className="acp-sim-statements">
            {attached.map((group) => (
              <li key={group.id} className="acp-sim-statement">
                <div className="acp-sim-statement__head">
                  <span className="acp-sim-statement__sid acp-mono">{group.name}</span>
                  <ConfirmAction
                    triggerLabel="Detach"
                    triggerVariant="ghost"
                    triggerDisabled={instance.state === 'terminated'}
                    title={`Detach ${group.name}?`}
                    description="Rules this group contributes stop applying immediately. If it was the rule that admitted your traffic, the instance becomes unreachable."
                    confirmLabel="Detach group"
                    destructive
                    onConfirm={() => run(detachSecurityGroup(state, instance.id, group.id))}
                  />
                </div>
                <p className="acp-sim-statement__body">{group.description}</p>
                <p className="acp-sim-statement__body acp-mono">
                  {group.ingress
                    .map(
                      (rule) =>
                        `${rule.protocol === '-1' ? 'all' : rule.protocol} ${rule.fromPort}-${rule.toPort} from ${rule.cidr}`,
                    )
                    .join(' · ')}
                </p>
              </li>
            ))}
          </ul>
        )}

        <div className="acp-sim-form">
          <FormRow label="Attach another group" htmlFor="ec2-attach-group">
            <Select
              id="ec2-attach-group"
              label="Security group"
              value={unattached[0]?.id ?? ''}
              options={
                unattached.length === 0
                  ? [{ value: '', label: 'Every group is already attached' }]
                  : unattached.map((group) => ({ value: group.id, label: group.name }))
              }
              onChange={(event) => {
                if (event.currentTarget.value === '') return;
                run(attachSecurityGroup(state, instance.id, event.currentTarget.value));
              }}
            />
          </FormRow>
        </div>
      </Panel>

      <Panel tone="sunken" padding="md">
        <SectionHeader
          level={3}
          title="Exposure"
          description="What the internet can reach on this instance right now"
        />
        {exposed.length === 0 ? (
          <Callout variant="good" title="Nothing is open to 0.0.0.0/0">
            <p>Every attached rule scopes its source to a private range.</p>
          </Callout>
        ) : (
          <Callout variant="deny" title="Open to the whole internet">
            <ul>
              {exposed.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          </Callout>
        )}
      </Panel>
    </div>
  );
}

function TagsPanel({
  state,
  instance,
  run,
}: {
  readonly state: Ec2State;
  readonly instance: Ec2Instance;
  readonly run: RunOperation;
}) {
  const [draft, setDraft] = useState<Tag[]>([...instance.tags]);

  return (
    <Panel tone="sunken" padding="md">
      <SectionHeader
        level={3}
        title="Tags"
        description="Tags drive cost allocation, access conditions and the production checks in the report"
      />
      <TagEditor tags={draft} onChange={setDraft} disabled={instance.state === 'terminated'} />
      <div className="acp-sim-form">
        <Button
          variant="primary"
          disabled={instance.state === 'terminated'}
          onClick={() => run(setInstanceTags(state, instance.id, draft))}
        >
          Save tags
        </Button>
      </div>
    </Panel>
  );
}

export default function Ec2Workspace({
  state,
  onChange,
  onOperation,
  isCompact,
}: SimulatorWorkspaceProps<Ec2State>) {
  const report = useMemo(() => evaluate(state), [state]);
  const monthlyLabel =
    report.metrics.find((metric) => metric.id === 'ec2:cost:monthly')?.value ?? formatUsd(0);
  const [selectedId, setSelectedId] = useState<string | null>(state.instances[0]?.id ?? null);
  const [canvasTab, setCanvasTab] = useState('overview');
  const [inspectorTab, setInspectorTab] = useState('findings');
  const [outcome, setOutcome] = useState<OperationOutcome | null>(null);
  const [log, setLog] = useState<readonly OperationRecord[]>([]);
  const [launchOpen, setLaunchOpen] = useState(false);
  const [draft, setDraft] = useState<LaunchDraft>({
    name: 'api-2',
    instanceType: 't3.small',
    amiId: 'ami-0amzn2023x86',
    availabilityZone: SIMULATED_ACCOUNT.defaultAz,
    subnetId: 'subnet-0a1',
    keyPairName: 'playground-key',
    iamInstanceProfile: 'web-instance-role',
    securityGroupIds: ['sg-web'],
    userData: true,
    detailedMonitoring: true,
    workload: 'web',
    rootSizeGb: '8',
    rootType: 'gp3',
    rootEncrypted: true,
    deleteOnTermination: true,
  });

  const instance =
    state.instances.find((candidate) => candidate.id === selectedId) ?? state.instances[0] ?? null;

  /**
   * The only timer in this simulator: it finishes an in-flight lifecycle
   * transition so the UI can show pending and stopping. `evaluate` never sees a
   * timer, and `settleInstanceState` is a pure operation.
   */
  useEffect(() => {
    const inFlight = state.instances.filter(
      (candidate) => candidate.state === 'pending' || candidate.state === 'stopping',
    );
    if (inFlight.length === 0) return undefined;
    const timer = setTimeout(() => {
      let next = state;
      for (const candidate of inFlight) {
        next = settleInstanceState(next, candidate.id).state;
      }
      onChange(next);
      announce('Lifecycle transition finished. The instance list and the bill are updated.');
    }, 900);
    return () => clearTimeout(timer);
  }, [state, onChange]);

  const operations = useSimulatorOperation({ onOperation });

  const run: RunOperation = (result) => {
    setOutcome(result);
    if (result.status === 'applied') onChange(result.state);
    const record = operations.run({
      label: result.label,
      status: result.status,
      detail: result.detail,
    });
    setLog((current) => [record, ...current].slice(0, 20));
  };

  const railItems = state.instances.map((candidate) => ({
    id: candidate.id,
    name: candidate.name,
    kind: 'instance',
    status:
      candidate.state === 'running'
        ? ('ok' as const)
        : candidate.state === 'terminated'
          ? ('idle' as const)
          : candidate.state === 'stopped'
            ? ('warn' as const)
            : ('warn' as const),
    statusLabel: STATE_LABELS[candidate.state],
    meta: `${candidate.instanceType} · ${candidate.availabilityZone}`,
  }));

  const azOfLaunch = subnetFor(state, draft.subnetId)?.az;
  const subnetsForAz = state.subnets.filter((subnet) => subnet.az === draft.availabilityZone);  return (
    <>
      <SimulatorWorkbench
        forceCompact={isCompact ? true : undefined}
        ariaLabel="Amazon EC2 workbench"
        railLabel="Instances"
        canvasLabel="Instance configuration"
        inspectorLabel="Report"
        topbar={
          <SectionHeader
            level={2}
            rule={false}
            title="Instances"
            description="Launch, stop, terminate and read what each change costs"
            meta={`${formatCount(state.instances.length)} instances · ${monthlyLabel} per month`}
            actions={
              <Button variant="primary" onClick={() => setLaunchOpen(true)}>
                Launch instance
              </Button>
            }
          />
        }
        rail={
          <ResourceList
            items={railItems}
            selectedId={instance?.id ?? null}
            onSelect={setSelectedId}
            ariaLabel="Instances in this account"
            emptyLabel="No instances yet"
            emptyHint="Launch an instance into a subnet to start simulating compute"
          />
        }
        canvas={
          instance === null ? (
            <EmptyState
              title="No instances yet"
              body="Launch an instance, then attach an instance profile and choose a type that matches the workload."
              actions={
                <Button variant="primary" onClick={() => setLaunchOpen(true)}>
                  Launch instance
                </Button>
              }
            />
          ) : (
            <div className="acp-sim-canvas">
              <InspectorHeader
                title={instance.name}
                subtitle={`${instance.instanceType} · ${instance.availabilityZone} · ${STATE_LABELS[instance.state]}`}
                id={instance.id}
                copyLabel={`Copy ${instance.name} instance id`}
                status={
                  <StatusBadge
                    label={STATE_LABELS[instance.state]}
                    tone={STATE_TONES[instance.state]}
                  />
                }
                actions={
                  <div className="acp-sim-actions">
                    <Button
                      size="sm"
                      iconLeft={<Play aria-hidden="true" />}
                      disabled={instance.state !== 'stopped'}
                      onClick={() => run(startInstance(state, instance.id))}
                    >
                      Start
                    </Button>
                    <Button
                      size="sm"
                      iconLeft={<Square aria-hidden="true" />}
                      disabled={instance.state !== 'running'}
                      onClick={() => run(stopInstance(state, instance.id))}
                    >
                      Stop
                    </Button>
                    <Button
                      size="sm"
                      iconLeft={<RotateCw aria-hidden="true" />}
                      disabled={instance.state !== 'running'}
                      onClick={() => run(rebootInstance(state, instance.id))}
                    >
                      Reboot
                    </Button>
                    <ConfirmAction
                      triggerLabel="Terminate"
                      triggerVariant="ghost"
                      triggerDisabled={instance.state === 'terminated'}
                      icon={<Trash2 aria-hidden="true" />}
                      title={`Terminate ${instance.name}?`}
                      description="Compute billing stops and the instance cannot be started again. Volumes marked delete-on-termination are destroyed; volumes without it survive detached and keep billing. The instance stays listed as history."
                      confirmLabel="Terminate instance"
                      destructive
                      onConfirm={() => run(terminateInstance(state, instance.id))}
                    />
                  </div>
                }
              />
              <Tabs
                label="Instance view"
                value={canvasTab}
                onValueChange={setCanvasTab}
                items={[
                  { id: 'overview', label: 'Overview' },
                  { id: 'volumes', label: 'Volumes' },
                  { id: 'security', label: 'Security' },
                  { id: 'tags', label: 'Tags' },
                ]}
              >
                {canvasTab === 'overview' ? (
                  <InstanceSettings state={state} instance={instance} run={run} />
                ) : null}
                {canvasTab === 'volumes' ? (
                  <VolumePanel state={state} instance={instance} run={run} />
                ) : null}
                {canvasTab === 'security' ? (
                  <SecurityPanel state={state} instance={instance} run={run} />
                ) : null}
                {canvasTab === 'tags' ? (
                  <TagsPanel key={instance.id} state={state} instance={instance} run={run} />
                ) : null}
              </Tabs>
            </div>
          )
        }
        inspector={
          <div className="acp-sim-stack">
            <div>
              <SectionHeader
                level={3}
                title="Report"
                description={report.headline}
                meta={formatDateTime(report.evaluatedAt)}
              />
              <MetricStrip metrics={report.metrics} />
            </div>

            {outcome ? (
              <Callout
                variant={outcome.status === 'applied' ? 'good' : 'deny'}
                title={`${outcome.label} · ${outcome.status}`}
              >
                <p>{outcome.detail}</p>
                {outcome.trace ? <TraceViewer trace={outcome.trace} title="Operation trace" /> : null}
              </Callout>
            ) : null}

            <Panel tone="plain" padding="none">
              <Tabs
                label="Evaluation views"
                value={inspectorTab}
                onValueChange={setInspectorTab}
                items={[
                  { id: 'findings', label: 'Findings' },
                  { id: 'activity', label: 'Activity' },
                ]}
              >
                {inspectorTab === 'findings' ? (
                  <div className="acp-sim-scroll-pad">
                    <FindingPanel findings={report.findings} />
                  </div>
                ) : null}
                {inspectorTab === 'activity' ? (
                  <div className="acp-sim-scroll-pad">
                    <OperationLog records={log} />
                  </div>
                ) : null}
              </Tabs>
            </Panel>
          </div>
        }
      />

      <Dialog
        open={launchOpen}
        onOpenChange={setLaunchOpen}
        title="Launch an instance"
        description="The launch is simulated. Type, image, subnet and volumes all drive the report."
        size="lg"
        footer={null}
      >
        <form
          className="acp-sim-form"
          onSubmit={(event: FormEvent<HTMLFormElement>) => {
            event.preventDefault();
            const result = launchInstance(state, {
              name: draft.name,
              amiId: draft.amiId,
              instanceType: draft.instanceType,
              availabilityZone: draft.availabilityZone,
              subnetId: draft.subnetId,
              keyPairName: draft.keyPairName === '' ? null : draft.keyPairName,
              securityGroupIds: draft.securityGroupIds,
              iamInstanceProfile:
                draft.iamInstanceProfile === '' ? null : draft.iamInstanceProfile,
              userData: draft.userData,
              detailedMonitoring: draft.detailedMonitoring,
              workload: draft.workload,
              volumes: [
                {
                  deviceName: '/dev/xvda',
                  sizeGb: Math.round(clampNumber(Number(draft.rootSizeGb), 1, 16_384)),
                  type: draft.rootType,
                  encrypted: draft.rootEncrypted,
                  deleteOnTermination: draft.deleteOnTermination,
                },
              ],
            });
            run(result);
            if (result.status === 'applied') {
              setSelectedId(result.state.instances.at(-1)?.id ?? null);
              setLaunchOpen(false);
            }
          }}
        >
          <TextInput
            id="ec2-launch-name"
            label="Name"
            value={draft.name}
            autoComplete="off"
            onChange={(event) => {
              const name = event.currentTarget.value;
              setDraft((current) => ({ ...current, name }));
            }}
          />
          <Select
            id="ec2-launch-type"
            label="Instance type"
            value={draft.instanceType}
            options={INSTANCE_TYPE_IDS.map((id) => ({
              value: id,
              label: `${id} · ${INSTANCE_TYPES[id].vcpu} vCPU · ${formatCount(INSTANCE_TYPES[id].memoryGiB)} GiB · ${INSTANCE_TYPES[id].architecture}`,
            }))}
            onChange={(event) => {
              const instanceType = event.currentTarget.value;
              setDraft((current) => ({ ...current, instanceType }));
            }}
          />
          <Select
            id="ec2-launch-ami"
            label="AMI"
            value={draft.amiId}
            options={AMIS.map((ami) => ({
              value: ami.id,
              label: `${ami.label}`,
            }))}
            onChange={(event) => {
              const amiId = event.currentTarget.value;
              setDraft((current) => ({ ...current, amiId }));
            }}
            hint="The image architecture must match the instance type"
          />
          <Select
            id="ec2-launch-az"
            label="Availability zone"
            value={draft.availabilityZone}
            options={SIMULATED_ACCOUNT.availabilityZones.map((zone) => ({ value: zone, label: zone }))}
            onChange={(event) => {
              const availabilityZone = event.currentTarget.value;
              const firstSubnet = state.subnets.find((subnet) => subnet.az === availabilityZone);
              setDraft((current) => ({
                ...current,
                availabilityZone,
                subnetId: firstSubnet?.id ?? current.subnetId,
              }));
            }}
          />
          <Select
            id="ec2-launch-subnet"
            label="Subnet"
            value={draft.subnetId}
            options={subnetsForAz.map((subnet) => ({
              value: subnet.id,
              label: `${subnet.id} · ${subnet.cidr}`,
            }))}
            onChange={(event) => {
              const subnetId = event.currentTarget.value;
              setDraft((current) => ({ ...current, subnetId }));
            }}
            hint={azOfLaunch ? `In ${azOfLaunch}` : undefined}
          />
          <Select
            id="ec2-launch-keypair"
            label="Key pair"
            value={draft.keyPairName}
            options={[
              { value: '', label: 'None' },
              ...state.keyPairs.map((pair) => ({ value: pair, label: pair })),
            ]}
            onChange={(event) => {
              const keyPairName = event.currentTarget.value;
              setDraft((current) => ({ ...current, keyPairName }));
            }}
          />
          <Select
            id="ec2-launch-profile"
            label="IAM instance profile"
            value={draft.iamInstanceProfile}
            options={[
              { value: '', label: 'None' },
              ...state.instanceProfiles.map((profile) => ({ value: profile, label: profile })),
            ]}
            onChange={(event) => {
              const iamInstanceProfile = event.currentTarget.value;
              setDraft((current) => ({ ...current, iamInstanceProfile }));
            }}
          />
          <fieldset className="acp-sim-actions-fieldset">
            <legend className="acp-field__label">Security groups</legend>
            {state.securityGroups.map((group) => (
              <Checkbox
                key={group.id}
                label={`${group.name} — ${group.description}`}
                checked={draft.securityGroupIds.includes(group.id)}
                onChange={(event) => {
                  const checked = event.currentTarget.checked;
                  setDraft((current) => ({
                    ...current,
                    securityGroupIds: checked
                      ? [...current.securityGroupIds, group.id]
                      : current.securityGroupIds.filter((id) => id !== group.id),
                  }));
                }}
              />
            ))}
          </fieldset>
          <Select
            id="ec2-launch-workload"
            label="Workload"
            value={draft.workload}
            options={[
              { value: 'web', label: 'Web tier' },
              { value: 'batch', label: 'Batch' },
              { value: 'database', label: 'Database' },
              { value: 'temporary', label: 'Temporary' },
            ]}
            onChange={(event) => {
              const workload = event.currentTarget.value as WorkloadHint;
              setDraft((current) => ({ ...current, workload }));
            }}
          />
          <NumberInput
            id="ec2-launch-root-size"
            label="Root volume size"
            unit="GB"
            value={draft.rootSizeGb}
            min={1}
            max={16_384}
            onValueChange={(rootSizeGb) => setDraft((current) => ({ ...current, rootSizeGb }))}
          />
          <Select
            id="ec2-launch-root-type"
            label="Root volume type"
            value={draft.rootType}
            options={EBS_TYPE_ORDER.map((id) => ({ value: id, label: EBS_TYPE_LABELS[id] }))}
            onChange={(event) => {
              const rootType = event.currentTarget.value as EbsVolumeType;
              setDraft((current) => ({ ...current, rootType }));
            }}
          />
          <Checkbox
            label="Encrypt the root volume"
            checked={draft.rootEncrypted}
            onChange={(event) => {
              const rootEncrypted = event.currentTarget.checked;
              setDraft((current) => ({ ...current, rootEncrypted }));
            }}
          />
          <Checkbox
            label="Delete the root volume on termination"
            checked={draft.deleteOnTermination}
            onChange={(event) => {
              const deleteOnTermination = event.currentTarget.checked;
              setDraft((current) => ({ ...current, deleteOnTermination }));
            }}
          />
          <Checkbox
            label="User data"
            checked={draft.userData}
            onChange={(event) => {
              const userData = event.currentTarget.checked;
              setDraft((current) => ({ ...current, userData }));
            }}
          />
          <Checkbox
            label="Detailed monitoring"
            checked={draft.detailedMonitoring}
            onChange={(event) => {
              const detailedMonitoring = event.currentTarget.checked;
              setDraft((current) => ({ ...current, detailedMonitoring }));
            }}
          />
          <Button type="submit" variant="primary">
            Launch instance
          </Button>
        </form>
      </Dialog>
    </>
  );
}

export { Ec2Workspace };
