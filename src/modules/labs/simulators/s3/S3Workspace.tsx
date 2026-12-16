/**
 * Amazon S3 workspace.
 *
 * Three zones: the bucket rail, the bucket canvas (objects, policy, lifecycle,
 * settings) and the evaluation rail (report, access trace, findings, activity).
 * Every control ends in one of the pure operations in `./operations`, so the
 * report and the bill always reflect what is on screen.
 */
import { useMemo, useState, type FormEvent } from 'react';
import {  Badge,
  Button,
  Callout,
  Checkbox,
  DataTable,
  Dialog,
  EmptyState,
  NumberInput,
  Panel,
  SectionHeader,
  SegmentedControl,
  Select,
  Switch,
  Tabs,
  TextInput,
} from '@design';
import {
  CodeBlock,
  ConfirmAction,
  EmptyZone,
  FindingPanel,
  InspectorHeader,
  MetricStrip,
  OperationLog,
  PropertyGrid,
  ResourceList,
  SimulatorWorkbench,
  StatusBadge,
  TraceViewer,
  useSimulatorOperation,
} from '@modules/labs/simulators/shared';
import type { OperationRecord, SimulatorWorkspaceProps } from '@simulation/types';
import { announce } from '@lib/dom';
import { createId } from '@lib/ids';
import { clampNumber } from '@lib/validation';
import { formatBytes, formatCount, formatDateTime, formatUsd, pluralise, truncateMiddle } from '@lib/format';
import type {
  Bucket,
  BucketAction,
  EncryptionMode,
  ObjectVersion,
  OperationOutcome,
  PolicyEffect,
  PolicyPrincipal,
  PolicyResource,
  S3State,
  StorageClassId,
  VersioningStatus,
} from './types';
import {
  addLifecycleRule,
  addPolicyStatement,
  createBucket,
  deleteBucket,
  deleteObject,
  permanentlyDeleteVersion,
  removeLifecycleRule,
  removePolicyStatement,
  setBlockPublicAccess,
  setDefaultEncryption,
  setLifecycleRuleEnabled,
  setMfaDelete,
  setVersioning,
  uploadObject,
} from './operations';
import { evaluatePublicAccess, statementResourceArn, visibleObjects, currentVersion } from './domain';
import { evaluate } from './evaluate';
import { STORAGE_CLASSES, STORAGE_CLASS_ORDER } from './cost';
import './s3-workspace.css';

const BUCKET_ACTIONS: readonly BucketAction[] = [
  's3:GetObject',
  's3:PutObject',
  's3:DeleteObject',
  's3:ListBucket',
];

const BPA_LABELS = [
  { key: 'blockPublicAcls', label: 'Block public ACLs' },
  { key: 'ignorePublicAcls', label: 'Ignore public ACLs' },
  { key: 'blockPublicPolicy', label: 'Block public bucket policies' },
  { key: 'restrictPublicBuckets', label: 'Restrict public buckets' },
] as const;

type RunOperation = (outcome: OperationOutcome) => void;

function policyDocument(bucket: Bucket): string {
  return JSON.stringify(
    {
      Version: '2012-10-17',
      Statement: bucket.policy.map((statement) => ({
        Sid: statement.sid,
        Effect: statement.effect,
        Principal: statement.principal === '*' ? '*' : { AWS: 'arn:aws:iam::123456789012:root' },
        Action: statement.actions,
        Resource:
          statement.resource === 'both'
            ? [statementResourceArn(bucket.name, 'bucket'), statementResourceArn(bucket.name, 'objects')]
            : [statementResourceArn(bucket.name, statement.resource)],
      })),
    },
    null,
    2,
  );
}

function bucketStatus(bucket: Bucket): {
  label: string;
  tone: 'allow' | 'deny' | 'warn' | 'neutral';
} {
  if (evaluatePublicAccess(bucket).publicRead) return { label: 'Public', tone: 'deny' };
  if (bucket.defaultEncryption === 'none') return { label: 'Unencrypted', tone: 'warn' };
  return { label: 'Private', tone: 'allow' };
}

function SettingsPanel({
  state,
  bucket,
  run,
}: {
  readonly state: S3State;
  readonly bucket: Bucket;
  readonly run: RunOperation;
}) {
  const versioningOptions = [
    { value: 'off', label: 'Off' },
    { value: 'enabled', label: 'Enabled' },
    { value: 'suspended', label: 'Suspended' },
  ];

  return (
    <div className="acp-sim-stack">
      <Panel tone="sunken" padding="md">
        <SectionHeader
          level={3}
          title="Versioning"
          description="Suspended keeps every stored version; versioning can never be turned off again"
          meta={bucket.versioning}
        />
        <SegmentedControl
          name={`versioning-${bucket.id}`}
          label="Versioning"
          value={bucket.versioning}
          options={versioningOptions}
          onValueChange={(next) =>
            run(setVersioning(state, bucket.id, next as VersioningStatus))
          }
        />
        <div className="acp-sim-switch">
          <Switch
            checked={bucket.mfaDelete}
            label="MFA delete"
            description="Requires the root user's MFA token to permanently delete a version"
            onCheckedChange={(next) => run(setMfaDelete(state, bucket.id, next))}
          />
        </div>
      </Panel>

      <Panel tone="sunken" padding="md">
        <SectionHeader
          level={3}
          title="Default encryption"
          description="Applied to every object written without an explicit encryption request"
        />
        <Select
          label="Server-side encryption"
          value={bucket.defaultEncryption}
          options={[
            { value: 'none', label: 'Off (unencrypted at rest)' },
            { value: 'SSE-S3', label: 'SSE-S3 (AES-256, no extra request cost)' },
            { value: 'SSE-KMS', label: 'SSE-KMS (auditable key, one KMS request per object)' },
          ]}
          onChange={(event) =>
            run(setDefaultEncryption(state, bucket.id, event.currentTarget.value as EncryptionMode))
          }
        />
      </Panel>

      <Panel tone="sunken" padding="md">
        <SectionHeader
          level={3}
          title="Block Public Access"
          description="Four switches that together decide whether a public statement can take effect"
        />
        <div className="acp-sim-switches">
          {BPA_LABELS.map((item) => (
            <Switch
              key={item.key}
              checked={bucket.blockPublicAccess[item.key]}
              label={item.label}
              onCheckedChange={(next) =>
                run(setBlockPublicAccess(state, bucket.id, { [item.key]: next }))
              }
            />
          ))}
        </div>
      </Panel>

      <Panel tone="sunken" padding="md">
        <SectionHeader level={3} title="Workload" description="Simulated traffic against this bucket" />
        <PropertyGrid
          columns={2}
          items={[
            { label: 'Growth', value: `${formatCount(bucket.growthGbPerMonth)} GB / month`, mono: true },
            { label: 'Deletes, last 30 days', value: formatCount(bucket.deletesLast30Days), mono: true },
            { label: 'Stored versions', value: formatCount(bucket.objects.length), mono: true },
            {
              label: 'Visible objects',
              value: formatCount(visibleObjects(bucket).length),
              mono: true,
            },
          ]}
        />
      </Panel>
    </div>
  );
}

function ObjectPanel({
  state,
  bucket,
  run,
}: {
  readonly state: S3State;
  readonly bucket: Bucket;
  readonly run: RunOperation;
}) {
  const [key, setKey] = useState('renders/new-frame.jpg');
  const [sizeMiB, setSizeMiB] = useState('8');
  const [storageClass, setStorageClass] = useState<StorageClassId>('STANDARD');
  const [reads, setReads] = useState('1200');
  const [formError, setFormError] = useState<string | null>(null);

  const submit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    const sizeBytes = Math.round(clampNumber(Number(sizeMiB), 0, 5_242_880) * 1024 * 1024);
    const monthlyReads = Math.round(clampNumber(Number(reads), 0, 100_000_000));
    if (key.trim().length === 0) {
      setFormError('An object key is required');
      return;
    }
    setFormError(null);
    run(uploadObject(state, bucket.id, { key: key.trim(), sizeBytes, storageClass, monthlyReads }));
  };

  const columns = [
    {
      id: 'key',
      header: 'Key',
      sortValue: (object: ObjectVersion) => object.key,
      cell: (object: ObjectVersion) => <span className="acp-mono">{object.key}</span>,
    },
    {
      id: 'class',
      header: 'Storage class',
      sortValue: (object: ObjectVersion) => object.storageClass,
      cell: (object: ObjectVersion) => STORAGE_CLASSES[object.storageClass].shortLabel,
    },
    {
      id: 'size',
      header: 'Size',
      numeric: true,
      sortValue: (object: ObjectVersion) => object.sizeBytes,
      cell: (object: ObjectVersion) =>
        object.isDeleteMarker ? 'Delete marker' : formatBytes(object.sizeBytes),
    },
    {
      id: 'age',
      header: 'Age',
      numeric: true,
      sortValue: (object: ObjectVersion) => object.ageDays,
      cell: (object: ObjectVersion) => `${formatCount(object.ageDays)} d`,
    },
    {
      id: 'reads',
      header: 'Reads / month',
      numeric: true,
      sortValue: (object: ObjectVersion) => object.monthlyReads,
      cell: (object: ObjectVersion) => formatCount(object.monthlyReads),
    },
    {
      id: 'version',
      header: 'Version',
      sortValue: (object: ObjectVersion) => object.versionId,
      cell: (object: ObjectVersion) =>
        object.versionId === 'null' ? 'null' : truncateMiddle(object.versionId, 14),
    },
    {
      id: 'actions',
      header: 'Actions',
      cell: (object: ObjectVersion) => {
        const isCurrent = currentVersion(bucket, object.key)?.id === object.id;
        const deletesPermanently = bucket.versioning === 'off';
        return (
          <span className="acp-sim-actions">
            {isCurrent && !object.isDeleteMarker ? (
              <ConfirmAction
                triggerLabel={deletesPermanently ? 'Delete' : 'Add delete marker'}
                triggerVariant="ghost"
                title={`Delete ${object.key}?`}
                description={
                  deletesPermanently
                    ? 'Versioning is off, so this permanently destroys the only copy of the object. There is no undo.'
                    : 'A delete marker is added: the object disappears from listings, and every previous version is kept and keeps billing.'
                }
                confirmLabel={deletesPermanently ? 'Delete object' : 'Add delete marker'}
                destructive
                onConfirm={() => run(deleteObject(state, bucket.id, object.key))}
              />
            ) : null}
            {bucket.versioning !== 'off' ? (
              <ConfirmAction
                triggerLabel="Delete version"
                triggerVariant="ghost"
                title={`Permanently delete version ${object.versionId}?`}
                description="This removes one stored version and its storage charge. Deleting a delete marker restores the previous version as the current object."
                confirmLabel="Delete version"
                destructive
                onConfirm={() =>
                  run(
                    permanentlyDeleteVersion(state, bucket.id, {
                      key: object.key,
                      versionId: object.versionId,
                    }),
                  )
                }
              />
            ) : null}
          </span>
        );
      },
    },
  ];

  return (
    <div className="acp-sim-stack">
      <Panel tone="sunken" padding="md">
        <SectionHeader
          level={3}
          title="Upload an object"
          description="The upload is simulated: size, class and reads drive the bill"
        />
        <form className="acp-sim-form" onSubmit={submit}>
          <TextInput
            id="s3-object-key"
            label="Key"
            value={key}
            autoComplete="off"
            onChange={(event) => setKey(event.currentTarget.value)}
            hint="No leading slash; up to 1,024 bytes"
            error={formError ?? undefined}
          />
          <NumberInput
            id="s3-object-size"
            label="Size"
            unit="MiB"
            value={sizeMiB}
            min={0}
            max={5_242_880}
            onValueChange={setSizeMiB}
          />
          <Select
            id="s3-object-class"
            label="Storage class"
            value={storageClass}
            options={STORAGE_CLASS_ORDER.map((id) => ({
              value: id,
              label: STORAGE_CLASSES[id].label,
            }))}
            onChange={(event) => setStorageClass(event.currentTarget.value as StorageClassId)}
          />
          <NumberInput
            id="s3-object-reads"
            label="GET requests per month"
            unit="reads"
            value={reads}
            min={0}
            onValueChange={setReads}
          />
          <Button type="submit" variant="primary">
            Upload object
          </Button>
        </form>
      </Panel>

      <Panel tone="sunken" padding="none">
        <div className="acp-sim-panel-head">
          <SectionHeader
            level={3}
            title="Stored versions"
            description={
              bucket.versioning === 'off'
                ? 'Versioning is off, so a delete destroys the only copy'
                : 'Every version is billed; delete markers are not'
            }
            meta={pluralise(bucket.objects.length, 'version')}
            rule={false}
          />
        </div>
        <DataTable
          caption={`Object versions in ${bucket.name}`}
          columns={columns}
          rows={bucket.objects}
          rowKey={(object) => object.id}
          density="dense"
          emptyTitle="No objects yet"
          emptyBody="Upload an object above to see how its class and size change the bill"
        />
      </Panel>
    </div>
  );
}

function PolicyPanel({
  state,
  bucket,
  run,
}: {
  readonly state: S3State;
  readonly bucket: Bucket;
  readonly run: RunOperation;
}) {
  const [sid, setSid] = useState('AllowPublicRead');
  const [effect, setEffect] = useState<PolicyEffect>('Allow');
  const [principal, setPrincipal] = useState<PolicyPrincipal>('*');
  const [resource, setResource] = useState<PolicyResource>('objects');
  const [actions, setActions] = useState<readonly BucketAction[]>(['s3:GetObject']);

  const toggleAction = (action: BucketAction, checked: boolean): void => {
    setActions((current) =>
      checked ? [...current, action] : current.filter((candidate) => candidate !== action),
    );
  };

  return (
    <div className="acp-sim-stack">
      <Panel tone="sunken" padding="md">
        <SectionHeader
          level={3}
          title="Statements"
          description="An explicit deny always wins over an allow"
          meta={pluralise(bucket.policy.length, 'statement')}
        />
        {bucket.policy.length === 0 ? (
          <EmptyZone
            title="No bucket policy"
            description="Without a policy, only IAM principals with permission can reach these objects"
          />
        ) : (
          <ul className="acp-sim-statements">
            {bucket.policy.map((statement) => (
              <li key={statement.id} className="acp-sim-statement">
                <div className="acp-sim-statement__head">
                  <Badge tone={statement.effect === 'Allow' ? 'good' : 'deny'}>
                    {statement.effect}
                  </Badge>
                  <span className="acp-sim-statement__sid acp-mono">{statement.sid}</span>
                  <ConfirmAction
                    triggerLabel="Delete"
                    triggerVariant="ghost"
                    title={`Delete statement ${statement.sid}?`}
                    description="The policy is re-evaluated immediately: any access this statement granted stops with it, and a public bucket becomes private."
                    confirmLabel="Delete statement"
                    destructive
                    onConfirm={() => run(removePolicyStatement(state, bucket.id, statement.id))}
                  />
                </div>
                <p className="acp-sim-statement__body">
                  {statement.actions.join(', ')} for{' '}
                  {statement.principal === '*' ? 'every principal' : 'account principals'} on{' '}
                  {statement.resource === 'bucket'
                    ? statementResourceArn(bucket.name, 'bucket')
                    : statement.resource === 'objects'
                      ? statementResourceArn(bucket.name, 'objects')
                      : 'the bucket and every object'}
                </p>
              </li>
            ))}
          </ul>
        )}
      </Panel>

      <Panel tone="sunken" padding="md">
        <SectionHeader level={3} title="Add a statement" description="Effect, principal, actions and resource" />
        <form
          className="acp-sim-form"
          onSubmit={(event) => {
            event.preventDefault();
            if (actions.length === 0) {
              announce('Select at least one S3 action before adding the statement', 'assertive');
              return;
            }
            run(
              addPolicyStatement(state, bucket.id, {
                sid,
                effect,
                principal,
                actions,
                resource,
              }),
            );
          }}
        >
          <TextInput
            id="s3-policy-sid"
            label="Sid"
            value={sid}
            autoComplete="off"
            onChange={(event) => setSid(event.currentTarget.value)}
          />
          <Select
            id="s3-policy-effect"
            label="Effect"
            value={effect}
            options={[
              { value: 'Allow', label: 'Allow' },
              { value: 'Deny', label: 'Deny' },
            ]}
            onChange={(event) => setEffect(event.currentTarget.value as PolicyEffect)}
          />
          <Select
            id="s3-policy-principal"
            label="Principal"
            value={principal}
            options={[
              { value: '*', label: 'Every principal (*)' },
              { value: 'account', label: 'This account only' },
            ]}
            onChange={(event) => setPrincipal(event.currentTarget.value as PolicyPrincipal)}
          />
          <Select
            id="s3-policy-resource"
            label="Resource"
            value={resource}
            options={[
              { value: 'objects', label: `${statementResourceArn(bucket.name, 'objects')}` },
              { value: 'bucket', label: `${statementResourceArn(bucket.name, 'bucket')}` },
              { value: 'both', label: 'The bucket and every object' },
            ]}
            onChange={(event) => setResource(event.currentTarget.value as PolicyResource)}
          />
          <fieldset className="acp-sim-actions-fieldset">
            <legend className="acp-field__label">Actions</legend>
            {BUCKET_ACTIONS.map((action) => (
              <Checkbox
                key={action}
                label={action}
                checked={actions.includes(action)}
                onChange={(event) => toggleAction(action, event.currentTarget.checked)}
              />
            ))}
          </fieldset>
          <Button type="submit" variant="primary">
            Add statement
          </Button>
        </form>
      </Panel>

      <Panel tone="sunken" padding="md">
        <SectionHeader level={3} title="Policy document" description="What S3 would store for this bucket" />
        <CodeBlock code={policyDocument(bucket)} language="json" label="Bucket policy" maxHeight={320} />
      </Panel>
    </div>
  );
}

function LifecyclePanel({
  state,
  bucket,
  run,
}: {
  readonly state: S3State;
  readonly bucket: Bucket;
  readonly run: RunOperation;
}) {
  const [name, setName] = useState('Expire old renders');
  const [prefix, setPrefix] = useState('renders/');
  const [transitionClass, setTransitionClass] = useState<StorageClassId>('GLACIER_IR');
  const [transitionDays, setTransitionDays] = useState('90');
  const [expirationDays, setExpirationDays] = useState('365');
  const [noncurrentDays, setNoncurrentDays] = useState('30');

  return (
    <div className="acp-sim-stack">
      <Panel tone="sunken" padding="md">
        <SectionHeader
          level={3}
          title="Rules"
          description="Transitions and expirations, evaluated against the minimum duration of each class"
          meta={pluralise(bucket.lifecycleRules.length, 'rule')}
        />
        {bucket.lifecycleRules.length === 0 ? (
          <EmptyZone
            title="No lifecycle rule"
            description="A growing bucket without a rule keeps every byte in its hottest class forever"
          />
        ) : (
          <ul className="acp-sim-rules">
            {bucket.lifecycleRules.map((rule) => (
              <li key={rule.id} className="acp-sim-rule">
                <div className="acp-sim-rule__head">
                  <span className="acp-sim-rule__name">{rule.name}</span>
                  <Switch
                    checked={rule.enabled}
                    label="Enabled"
                    onCheckedChange={(next) =>
                      run(setLifecycleRuleEnabled(state, bucket.id, rule.id, next))
                    }
                  />
                  <ConfirmAction
                    triggerLabel="Delete"
                    triggerVariant="ghost"
                    title={`Delete rule ${rule.name}?`}
                    description="Objects already transitioned keep their current storage class; only the transitions this rule would have applied are cancelled."
                    confirmLabel="Delete rule"
                    destructive
                    onConfirm={() => run(removeLifecycleRule(state, bucket.id, rule.id))}
                  />
                </div>
                <p className="acp-sim-rule__body">
                  {rule.prefix ? `prefix "${rule.prefix}"` : 'whole bucket'}
                  {rule.transitions.map((transition) => (
                    <span key={transition.id}>
                      {` · move to ${STORAGE_CLASSES[transition.storageClass].shortLabel} after ${formatCount(transition.afterDays)} days`}
                    </span>
                  ))}
                  {rule.expirationDays === null
                    ? ' · no expiration'
                    : ` · expire after ${formatCount(rule.expirationDays)} days`}
                  {rule.noncurrentExpirationDays === null
                    ? ''
                    : ` · noncurrent versions expire after ${formatCount(rule.noncurrentExpirationDays)} days`}
                </p>
              </li>
            ))}
          </ul>
        )}
      </Panel>

      <Panel tone="sunken" padding="md">
        <SectionHeader
          level={3}
          title="Add a rule"
          description="S3 rejects a transition that lands before the target class minimum"
        />
        <form
          className="acp-sim-form"
          onSubmit={(event) => {
            event.preventDefault();
            run(
              addLifecycleRule(state, bucket.id, {
                name,
                prefix,
                enabled: true,
                transitions: [
                  {
                    id: createId('tr'),
                    afterDays: Math.round(clampNumber(Number(transitionDays), 0, 36_500)),
                    storageClass: transitionClass,
                  },
                ],
                expirationDays:
                  expirationDays.trim() === ''
                    ? null
                    : Math.round(clampNumber(Number(expirationDays), 1, 36_500)),
                noncurrentExpirationDays:
                  noncurrentDays.trim() === ''
                    ? null
                    : Math.round(clampNumber(Number(noncurrentDays), 1, 36_500)),
              }),
            );
          }}
        >
          <TextInput
            id="s3-rule-name"
            label="Rule name"
            value={name}
            autoComplete="off"
            onChange={(event) => setName(event.currentTarget.value)}
          />
          <TextInput
            id="s3-rule-prefix"
            label="Prefix"
            value={prefix}
            autoComplete="off"
            onChange={(event) => setPrefix(event.currentTarget.value)}
            hint="Empty applies the rule to the whole bucket"
          />
          <Select
            id="s3-rule-class"
            label="Transition to"
            value={transitionClass}
            options={STORAGE_CLASS_ORDER.map((id) => ({
              value: id,
              label: `${STORAGE_CLASSES[id].label} (${STORAGE_CLASSES[id].minStorageDays} day minimum)`,
            }))}
            onChange={(event) => setTransitionClass(event.currentTarget.value as StorageClassId)}
          />
          <NumberInput
            id="s3-rule-transition-days"
            label="Transition after"
            unit="days"
            value={transitionDays}
            min={0}
            max={36_500}
            onValueChange={setTransitionDays}
          />
          <NumberInput
            id="s3-rule-expire-days"
            label="Expire after"
            unit="days"
            value={expirationDays}
            min={1}
            max={36_500}
            onValueChange={setExpirationDays}
            hint="Leave empty for no expiration"
          />
          <NumberInput
            id="s3-rule-noncurrent-days"
            label="Delete noncurrent versions after"
            unit="days"
            value={noncurrentDays}
            min={1}
            max={36_500}
            onValueChange={setNoncurrentDays}
          />
          <Button type="submit" variant="primary">
            Add rule
          </Button>
        </form>
      </Panel>
    </div>
  );
}

export default function S3Workspace({
  state,
  onChange,
  onOperation,
  isCompact,
}: SimulatorWorkspaceProps<S3State>) {
  const report = useMemo(() => evaluate(state), [state]);
  const monthlyLabel =
    report.metrics.find((metric) => metric.id === 's3:cost:monthly')?.value ?? formatUsd(0);
  const [selectedId, setSelectedId] = useState<string | null>(state.buckets[0]?.id ?? null);
  const [canvasTab, setCanvasTab] = useState('objects');
  const [inspectorTab, setInspectorTab] = useState('findings');
  const [outcome, setOutcome] = useState<OperationOutcome | null>(null);
  const [log, setLog] = useState<readonly OperationRecord[]>([]);
  const [createOpen, setCreateOpen] = useState(false);
  const [newName, setNewName] = useState('analytics-raw');

  const bucket = state.buckets.find((candidate) => candidate.id === selectedId) ?? state.buckets[0] ?? null;
  const access = bucket ? evaluatePublicAccess(bucket) : null;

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

  const railItems = state.buckets.map((candidate) => {
    const status = bucketStatus(candidate);
    return {
      id: candidate.id,
      name: candidate.name,
      kind: 'bucket',
      status: status.tone === 'deny' ? ('error' as const) : status.tone === 'warn' ? ('warn' as const) : ('ok' as const),
      statusLabel: status.label,
      meta: `${formatCount(candidate.objects.length)} versions`,
    };
  });

  return (
    <>
      <SimulatorWorkbench
        forceCompact={isCompact ? true : undefined}
        ariaLabel="Amazon S3 workbench"
        railLabel="Buckets"
        canvasLabel="Bucket configuration"
        inspectorLabel="Report"
        topbar={
          <SectionHeader
            level={2}
            rule={false}
            title="Buckets"
            description="Objects, classes, versioning, policy and lifecycle"
            meta={`${formatCount(state.buckets.length)} buckets · ${monthlyLabel} per month`}
            actions={
              <Button variant="primary" onClick={() => setCreateOpen(true)}>
                Create bucket
              </Button>
            }
          />
        }
        rail={
          <ResourceList
            items={railItems}
            selectedId={bucket?.id ?? null}
            onSelect={setSelectedId}
            ariaLabel="Buckets in this account"
            emptyLabel="No buckets yet"
            emptyHint="Create a bucket to start simulating storage, versioning and access"
          />
        }
        canvas={
          bucket === null ? (
            <EmptyState
              title="No buckets yet"
              body="Create a bucket, then turn on versioning, Block Public Access and default encryption before the first upload."
              actions={<Button variant="primary" onClick={() => setCreateOpen(true)}>Create bucket</Button>}
            />
          ) : (
            <div className="acp-sim-canvas">
              <InspectorHeader
                title={bucket.name}
                subtitle="Bucket in us-east-1"
                id={statementResourceArn(bucket.name, 'bucket')}
                copyLabel="Copy bucket ARN"
                status={
                  <StatusBadge label={bucketStatus(bucket).label} tone={bucketStatus(bucket).tone} />
                }
                actions={
                  <ConfirmAction
                    triggerLabel="Delete bucket"
                    title={`Delete ${bucket.name}?`}
                    description="S3 refuses to delete a bucket that still holds object versions, including delete markers. Empty every version first, or the deletion is rejected and the reason is recorded."
                    confirmLabel="Delete bucket"
                    destructive
                    onConfirm={() => run(deleteBucket(state, bucket.id))}
                  />
                }
              />
              <Tabs
                label="Bucket view"
                value={canvasTab}
                onValueChange={setCanvasTab}
                items={[
                  { id: 'objects', label: 'Objects' },
                  { id: 'policy', label: 'Bucket policy' },
                  { id: 'lifecycle', label: 'Lifecycle' },
                  { id: 'settings', label: 'Settings' },
                ]}
              >
                {canvasTab === 'objects' ? (
                  <ObjectPanel state={state} bucket={bucket} run={run} />
                ) : null}
                {canvasTab === 'policy' ? (
                  <PolicyPanel state={state} bucket={bucket} run={run} />
                ) : null}
                {canvasTab === 'lifecycle' ? (
                  <LifecyclePanel state={state} bucket={bucket} run={run} />
                ) : null}
                {canvasTab === 'settings' ? (
                  <SettingsPanel state={state} bucket={bucket} run={run} />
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
                  { id: 'access', label: 'Access trace' },
                  { id: 'activity', label: 'Activity' },
                ]}
              >
                {inspectorTab === 'findings' ? (
                  <div className="acp-sim-scroll-pad">
                    <FindingPanel findings={report.findings} />
                  </div>
                ) : null}
                {inspectorTab === 'access' ? (
                  <div className="acp-sim-scroll-pad">
                    {bucket && access ? (
                      <>
                        <PropertyGrid
                          items={[
                            { label: 'Bucket', value: bucket.name },
                            {
                              label: 'Anonymous read',
                              value: access.publicRead ? 'Allowed' : 'Denied',
                              mono: true,
                            },
                            {
                              label: 'Decisive statement',
                              value: access.decisiveStatementId ?? 'None',
                              mono: true,
                            },
                          ]}
                        />
                        <TraceViewer trace={access.trace} title="Public access trace" />
                      </>
                    ) : (
                      <EmptyZone
                        title="No bucket selected"
                        description="Select a bucket to trace whether an anonymous caller can read it"
                      />
                    )}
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
        open={createOpen}
        onOpenChange={setCreateOpen}
        title="Create a bucket"
        description="The name is globally unique, so it must follow the S3 naming rules exactly."
        size="sm"
        footer={null}
      >
        <form
          className="acp-sim-form"
          onSubmit={(event) => {
            event.preventDefault();
            const result = createBucket(state, { name: newName });
            run(result);
            if (result.status === 'applied') {
              setSelectedId(result.state.buckets.at(-1)?.id ?? null);
              setCreateOpen(false);
            }
          }}
        >
          <TextInput
            id="s3-create-name"
            label="Bucket name"
            value={newName}
            autoComplete="off"
            onChange={(event) => setNewName(event.currentTarget.value)}
            hint="3–63 characters: lowercase letters, digits, dots and hyphens"
          />
          <Button type="submit" variant="primary">
            Create bucket
          </Button>
        </form>
      </Dialog>
    </>
  );
}

export { S3Workspace };
