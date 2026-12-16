import { useCallback, useMemo, useState, type ChangeEvent } from 'react';
import {
  Badge,
  Button,
  Callout,
  IconButton,
  NumberInput,
  Panel,
  Select,
  Switch,
  Tabs,
  TextInput,
} from '@design';
import { Plus, Route, ShieldAlert, Trash2, Waves } from 'lucide-react';
import { announce } from '@lib/dom';
import { formatCount, formatPercent } from '@lib/format';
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
import { evaluate } from './evaluate';
import { evaluateGroupHealth, evaluateTargetHealth, healthCheckPort } from './health';
import { evaluateListenerRouting } from './routing';
import { distributeTraffic } from './traffic';
import { findInstance, findLoadBalancer, findSubnet, findTargetGroup } from './state';
import {
  addListener,
  addListenerRule,
  createLoadBalancer,
  deregisterTarget,
  registerTarget,
  removeListener,
  removeListenerRule,
  setAppKeepAlive,
  setSampleRequest,
  setSubnetRouteTable,
  toggleHealthCheckAccess,
  updateHealthCheck,
  updateInstance,
  updateListener,
  updateListenerRule,
  updateLoadBalancer,
  updateTarget,
  updateTargetGroup,
  type OperationResult,
} from './operations';
import type { ElbState, ElbTargetGroup, HealthCheckSettings, LoadBalancer } from './types';

const VERDICT_LABEL: Readonly<Record<TraceStep['verdict'], string>> = {
  allow: 'Passed',
  deny: 'Failed',
  skip: 'Not checked',
  error: 'Error',
};

const VERDICT_TONE: Readonly<Record<TraceStep['verdict'], 'good' | 'deny' | 'neutral' | 'warn'>> = {
  allow: 'good',
  deny: 'deny',
  skip: 'neutral',
  error: 'warn',
};

const TLS_POLICIES = [
  'ELBSecurityPolicy-TLS13-1-2-2021-06',
  'ELBSecurityPolicy-TLS13-1-2-Res-2021-06',
  'ELBSecurityPolicy-TLS-1-2-2017-01',
  'ELBSecurityPolicy-2016-08',
  'ELBSecurityPolicy-2015-05',
];

function TraceSteps({ steps, label }: { readonly steps: readonly TraceStep[]; readonly label: string }): React.JSX.Element {
  return (
    <ol className="mt-2 space-y-2" aria-label={label}>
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
/* Listeners                                                                   */
/* -------------------------------------------------------------------------- */

function ListenersPanel({
  state,
  loadBalancer,
  onChange,
  onOperation,
}: {
  readonly state: ElbState;
  readonly loadBalancer: LoadBalancer | null;
  readonly onChange: (next: ElbState) => void;
  readonly onOperation: SimulatorWorkspaceProps<ElbState>['onOperation'];
}): React.JSX.Element {
  const record = useCallback(
    (result: OperationResult) => {
      onOperation({ label: result.record.label, status: result.record.status, detail: result.record.detail });
      if (result.ok) {
        onChange(result.state);
        announce(result.record.label);
        return result;
      }
      announce(result.problems[0] ?? 'The change was rejected', 'assertive');
      return result;
    },
    [onChange, onOperation],
  );

  if (!loadBalancer) {
    return <EmptyZone title="No load balancer" description="Create a load balancer in the rail." />;
  }

  return (
    <div className="space-y-4">
      <PropertyGrid
        items={[
          { label: 'Type', value: loadBalancer.type === 'application' ? 'Application' : 'Network' },
          { label: 'Scheme', value: loadBalancer.scheme },
          {
            label: 'Subnets',
            value: loadBalancer.subnetIds
              .map((id) => {
                const subnet = findSubnet(state, id);
                return subnet ? `${subnet.name} (${subnet.az})` : id;
              })
              .join(', '),
          },
          { label: 'Idle timeout', value: `${formatCount(loadBalancer.idleTimeoutSeconds)} s`, mono: true },
          {
            label: 'App keep-alive',
            value: `${formatCount(state.appKeepAliveSeconds)} s`,
            mono: true,
            hint: 'compared with the idle timeout',
          },
        ]}
        columns={2}
      />

      <div className="flex flex-wrap items-end gap-3">
        <Switch
          checked={loadBalancer.crossZoneEnabled}
          onCheckedChange={(next) =>
            record(updateLoadBalancer(state, loadBalancer.id, { crossZoneEnabled: next }))
          }
          label="Cross-zone load balancing"
          description="Each node forwards to every AZ, not only its own"
        />
        <div className="w-32">
          <NumberInput
            label="Idle timeout"
            unit="s"
            min={1}
            max={4000}
            value={String(loadBalancer.idleTimeoutSeconds)}
            onValueChange={(next) =>
              record(updateLoadBalancer(state, loadBalancer.id, { idleTimeoutSeconds: Number(next) }))
            }
          />
        </div>
        <div className="w-32">
          <NumberInput
            label="App keep-alive"
            unit="s"
            min={1}
            max={4000}
            value={String(state.appKeepAliveSeconds)}
            onValueChange={(next) => record(setAppKeepAlive(state, Number(next)))}
          />
        </div>
      </div>

      <div className="space-y-3">
        {loadBalancer.listeners.map((listener) => (
          <Panel key={listener.id} tone="sunken" padding="sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <StatusBadge
                  label={`${listener.protocol}:${listener.port}`}
                  tone={listener.protocol === 'HTTPS' ? 'allow' : 'neutral'}
                />
                <span className="text-[11.5px] text-[var(--text-muted)]">
                  default → {findTargetGroup(state, listener.defaultTargetGroupId)?.name ?? 'missing group'}
                </span>
              </div>
              <IconButton
                label={`Delete the ${listener.protocol} listener on port ${listener.port}`}
                icon={<Trash2 aria-hidden size={13} strokeWidth={1.5} />}
                onClick={() => record(removeListener(state, loadBalancer.id, listener.id))}
              />
            </div>

            <div className="mt-2 grid gap-2 sm:grid-cols-3">
              <Select
                label="Protocol"
                value={listener.protocol}
                options={['HTTP', 'HTTPS', 'TCP', 'TLS', 'UDP'].map((protocol) => ({
                  value: protocol,
                  label: protocol,
                }))}
                onChange={(event: ChangeEvent<HTMLSelectElement>) =>
                  record(
                    updateListener(state, loadBalancer.id, listener.id, {
                      protocol: event.target.value as LoadBalancer['listeners'][number]['protocol'],
                    }),
                  )
                }
              />
              <div>
                <NumberInput
                  label="Port"
                  min={1}
                  max={65535}
                  value={String(listener.port)}
                  onValueChange={(next) =>
                    record(updateListener(state, loadBalancer.id, listener.id, { port: Number(next) }))
                  }
                />
              </div>
              <Select
                label="Default target group"
                value={listener.defaultTargetGroupId}
                options={state.targetGroups.map((group) => ({ value: group.id, label: group.name }))}
                onChange={(event: ChangeEvent<HTMLSelectElement>) =>
                  record(
                    updateListener(state, loadBalancer.id, listener.id, {
                      defaultTargetGroupId: event.target.value,
                    }),
                  )
                }
              />
              {listener.protocol === 'HTTPS' || listener.protocol === 'TLS' ? (
                <>
                  <div className="sm:col-span-2">
                    <TextInput
                      label="Certificate ARN"
                      hint="Empty means the listener cannot complete a TLS handshake."
                      value={listener.certificateArn ?? ''}
                      onChange={(event: ChangeEvent<HTMLInputElement>) =>
                        record(
                          updateListener(state, loadBalancer.id, listener.id, {
                            certificateArn: event.target.value.trim().length > 0 ? event.target.value : null,
                          }),
                        )
                      }
                    />
                  </div>
                  <Select
                    label="TLS policy"
                    value={listener.tlsPolicy}
                    options={TLS_POLICIES.map((policy) => ({ value: policy, label: policy }))}
                    onChange={(event: ChangeEvent<HTMLSelectElement>) =>
                      record(updateListener(state, loadBalancer.id, listener.id, { tlsPolicy: event.target.value }))
                    }
                  />
                </>
              ) : null}
            </div>

            <div className="mt-3">
              <p className="text-[11px] text-[var(--text-faint)]">Rules, evaluated in priority order</p>
              <table className="mt-1 w-full border-collapse text-[12px]">
                <caption className="sr-only">Listener rules for port {listener.port}</caption>
                <thead>
                  <tr className="text-left text-[11px] text-[var(--text-faint)]">
                    <th scope="col" className="py-1 pr-2 font-normal">
                      Priority
                    </th>
                    <th scope="col" className="py-1 pr-2 font-normal">
                      Match
                    </th>
                    <th scope="col" className="py-1 pr-2 font-normal">
                      Pattern
                    </th>
                    <th scope="col" className="py-1 pr-2 font-normal">
                      Forward to
                    </th>
                    <th scope="col" className="py-1 font-normal">
                      <span className="sr-only">Remove</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {[...listener.rules]
                    .sort((a, b) => a.priority - b.priority)
                    .map((rule) => (
                      <tr key={rule.id} className="border-t border-[var(--line)]">
                        <td className="tnum py-1 pr-2 font-[family-name:var(--font-mono)] text-[11.5px] text-[var(--text-muted)]">
                          {rule.priority}
                        </td>
                        <td className="py-1 pr-2">
                          <Select
                            aria-label={`Rule ${rule.priority} match type`}
                            value={rule.kind}
                            inputSize="sm"
                            options={[
                              { value: 'path', label: 'Path' },
                              { value: 'host', label: 'Host' },
                            ]}
                            onChange={(event: ChangeEvent<HTMLSelectElement>) =>
                              record(
                                updateListenerRule(state, loadBalancer.id, listener.id, rule.id, {
                                  kind: event.target.value === 'host' ? 'host' : 'path',
                                }),
                              )
                            }
                          />
                        </td>
                        <td className="py-1 pr-2">
                          <TextInput
                            aria-label={`Rule ${rule.priority} pattern`}
                            value={rule.pattern}
                            inputSize="sm"
                            onChange={(event: ChangeEvent<HTMLInputElement>) =>
                              record(
                                updateListenerRule(state, loadBalancer.id, listener.id, rule.id, {
                                  pattern: event.target.value,
                                }),
                              )
                            }
                          />
                        </td>
                        <td className="py-1 pr-2">
                          <Select
                            aria-label={`Rule ${rule.priority} target group`}
                            value={rule.targetGroupId}
                            inputSize="sm"
                            options={state.targetGroups.map((group) => ({ value: group.id, label: group.name }))}
                            onChange={(event: ChangeEvent<HTMLSelectElement>) =>
                              record(
                                updateListenerRule(state, loadBalancer.id, listener.id, rule.id, {
                                  targetGroupId: event.target.value,
                                }),
                              )
                            }
                          />
                        </td>
                        <td className="py-1">
                          <IconButton
                            label={`Delete rule ${rule.priority}`}
                            size="sm"
                            icon={<Trash2 aria-hidden size={12} strokeWidth={1.5} />}
                            onClick={() => record(removeListenerRule(state, loadBalancer.id, listener.id, rule.id))}
                          />
                        </td>
                      </tr>
                    ))}
                </tbody>
              </table>
              <div className="mt-2 flex flex-wrap gap-1.5">
                <Button
                  size="sm"
                  variant="ghost"
                  iconLeft={<Plus aria-hidden size={13} strokeWidth={1.7} />}
                  onClick={() =>
                    record(
                      addListenerRule(state, loadBalancer.id, listener.id, {
                        kind: 'path',
                        pattern: '/new/*',
                        targetGroupId: state.targetGroups[0]?.id ?? '',
                      }),
                    )
                  }
                >
                  Add path rule
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  iconLeft={<Plus aria-hidden size={13} strokeWidth={1.7} />}
                  onClick={() =>
                    record(
                      addListenerRule(state, loadBalancer.id, listener.id, {
                        kind: 'host',
                        pattern: '*.example.com',
                        targetGroupId: state.targetGroups[0]?.id ?? '',
                      }),
                    )
                  }
                >
                  Add host rule
                </Button>
              </div>
            </div>
          </Panel>
        ))}
      </div>

      <div className="flex flex-wrap gap-1.5 border-t border-[var(--line)] pt-3">
        {(['HTTP', 'HTTPS', 'TCP'] as const).map((protocol) => (
          <Button
            key={protocol}
            size="sm"
            variant="ghost"
            iconLeft={<Plus aria-hidden size={13} strokeWidth={1.7} />}
            onClick={() =>
              record(
                addListener(state, loadBalancer.id, {
                  protocol,
                  port: protocol === 'HTTPS' ? 8443 : protocol === 'HTTP' ? 8080 : 9000,
                }),
              )
            }
          >
            {protocol} listener
          </Button>
        ))}
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Targets                                                                     */
/* -------------------------------------------------------------------------- */

function TargetsPanel({
  state,
  group,
  onChange,
  onOperation,
}: {
  readonly state: ElbState;
  readonly group: ElbTargetGroup | null;
  readonly onChange: (next: ElbState) => void;
  readonly onOperation: SimulatorWorkspaceProps<ElbState>['onOperation'];
}): React.JSX.Element {
  const [newInstanceId, setNewInstanceId] = useState('');

  const record = useCallback(
    (result: OperationResult) => {
      onOperation({ label: result.record.label, status: result.record.status, detail: result.record.detail });
      if (result.ok) {
        onChange(result.state);
        announce(result.record.label);
        return result;
      }
      announce(result.problems[0] ?? 'The change was rejected', 'assertive');
      return result;
    },
    [onChange, onOperation],
  );

  if (!group) {
    return <EmptyZone title="No target group" description="Select a target group in the rail." />;
  }

  const health = evaluateGroupHealth(state, group);
  const healthCheck = group.healthCheck;
  const setHealthCheck = (patch: Partial<HealthCheckSettings>): void => {
    record(updateHealthCheck(state, group.id, patch));
  };

  return (
    <div className="space-y-4">
      <InspectorHeader
        title={group.name}
        subtitle={`${group.protocol}:${group.port} · ${formatCount(group.targets.length)} targets`}
        status={
          <StatusBadge
            label={`${formatCount(health.filter((entry) => entry.healthy).length)}/${formatCount(health.length)} healthy`}
            tone={
              health.length === 0
                ? 'warn'
                : health.every((entry) => entry.healthy)
                  ? 'allow'
                  : health.some((entry) => entry.healthy)
                    ? 'warn'
                    : 'deny'
            }
          />
        }
      />

      <PropertyGrid
        items={[
          { label: 'Protocol', value: group.protocol },
          { label: 'Port', value: String(group.port), mono: true },
          { label: 'Health check port', value: String(healthCheckPort(group)), mono: true },
          {
            label: 'Deregistration delay',
            value: `${formatCount(group.deregistrationDelaySeconds)} s`,
            mono: true,
          },
        ]}
        columns={2}
      />

      <div className="grid gap-2 sm:grid-cols-3">
        <TextInput
          label="Health check path"
          value={healthCheck.path}
          onChange={(event: ChangeEvent<HTMLInputElement>) => setHealthCheck({ path: event.target.value })}
        />
        <TextInput
          label="Success codes"
          hint="200, 200-299 or a list"
          value={healthCheck.successCodes}
          onChange={(event: ChangeEvent<HTMLInputElement>) => setHealthCheck({ successCodes: event.target.value })}
        />
        <div>
          <NumberInput
            label="Interval"
            unit="s"
            min={5}
            max={300}
            value={String(healthCheck.intervalSeconds)}
            onValueChange={(next) => setHealthCheck({ intervalSeconds: Number(next) })}
          />
        </div>
        <div>
          <NumberInput
            label="Timeout"
            unit="s"
            min={2}
            max={120}
            value={String(healthCheck.timeoutSeconds)}
            onValueChange={(next) => setHealthCheck({ timeoutSeconds: Number(next) })}
          />
        </div>
        <div>
          <NumberInput
            label="Healthy threshold"
            min={2}
            max={10}
            value={String(healthCheck.healthyThresholdCount)}
            onValueChange={(next) => setHealthCheck({ healthyThresholdCount: Number(next) })}
          />
        </div>
        <div>
          <NumberInput
            label="Unhealthy threshold"
            min={2}
            max={10}
            value={String(healthCheck.unhealthyThresholdCount)}
            onValueChange={(next) => setHealthCheck({ unhealthyThresholdCount: Number(next) })}
          />
        </div>
        <div>
          <NumberInput
            label="Deregistration delay"
            unit="s"
            min={0}
            max={3600}
            value={String(group.deregistrationDelaySeconds)}
            onValueChange={(next) =>
              record(updateTargetGroup(state, group.id, { deregistrationDelaySeconds: Number(next) }))
            }
          />
        </div>
        <Switch
          checked={group.slowDraining}
          onCheckedChange={(next) => record(updateTargetGroup(state, group.id, { slowDraining: next }))}
          label="Slow-draining workload"
          description="Long-lived requests need a longer deregistration delay"
        />
      </div>

      <div>
        <p className="text-[11px] text-[var(--text-faint)]">Registered targets</p>
        <table className="mt-1 w-full border-collapse text-[12px]">
          <caption className="sr-only">Targets registered in {group.name}</caption>
          <thead>
            <tr className="text-left text-[11px] text-[var(--text-faint)]">
              <th scope="col" className="py-1 pr-2 font-normal">
                Instance
              </th>
              <th scope="col" className="py-1 pr-2 font-normal">
                AZ
              </th>
              <th scope="col" className="py-1 pr-2 font-normal">
                Port
              </th>
              <th scope="col" className="py-1 pr-2 font-normal">
                /healthz answers
              </th>
              <th scope="col" className="py-1 pr-2 font-normal">
                Health
              </th>
              <th scope="col" className="py-1 font-normal">
                <span className="sr-only">Deregister</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {group.targets.map((target) => {
              const result = evaluateTargetHealth(state, group, target);
              const instance = findInstance(state, target.instanceId);
              return (
                <tr key={target.id} className="border-t border-[var(--line)]">
                  <td className="py-1 pr-2 text-[var(--text-secondary)]">{instance?.name ?? target.instanceId}</td>
                  <td className="py-1 pr-2 font-[family-name:var(--font-mono)] text-[11px] text-[var(--text-muted)]">
                    {instance?.az ?? '—'}
                  </td>
                  <td className="py-1 pr-2">
                    <NumberInput
                      aria-label={`Port for ${instance?.name ?? target.id}`}
                      min={1}
                      max={65535}
                      inputSize="sm"
                      value={String(target.port)}
                      onValueChange={(next) =>
                        record(updateTarget(state, group.id, target.id, { port: Number(next) }))
                      }
                    />
                  </td>
                  <td className="py-1 pr-2">
                    <NumberInput
                      aria-label={`Status code for ${instance?.name ?? target.id}`}
                      min={100}
                      max={599}
                      inputSize="sm"
                      value={String(target.respondsWith)}
                      onValueChange={(next) =>
                        record(updateTarget(state, group.id, target.id, { respondsWith: Number(next) }))
                      }
                    />
                  </td>
                  <td className="py-1 pr-2">
                    <StatusBadge
                      label={result.healthy ? 'Healthy' : 'Unhealthy'}
                      tone={result.healthy ? 'allow' : 'deny'}
                      title={result.trace.summary}
                    />
                  </td>
                  <td className="py-1">
                    <IconButton
                      label={`Deregister ${instance?.name ?? target.id}`}
                      size="sm"
                      icon={<Trash2 aria-hidden size={12} strokeWidth={1.5} />}
                      onClick={() => record(deregisterTarget(state, group.id, target.id))}
                    />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>

        <div className="mt-2 flex flex-wrap items-end gap-2">
          <Select
            label="Register instance"
            value={newInstanceId}
            options={state.instances.map((instance) => ({
              value: instance.id,
              label: `${instance.name} (${instance.az})`,
            }))}
            onChange={(event: ChangeEvent<HTMLSelectElement>) => setNewInstanceId(event.target.value)}
          />
          <Button
            size="sm"
            variant="primary"
            disabled={newInstanceId.length === 0}
            onClick={() => {
              record(
                registerTarget(state, group.id, {
                  instanceId: newInstanceId,
                  port: group.port,
                  respondsWith: 200,
                }),
              );
              setNewInstanceId('');
            }}
          >
            Register
          </Button>
        </div>
      </div>

      <div>
        <p className="text-[11px] text-[var(--text-faint)]">Instances</p>
        <ul className="mt-1 space-y-2">
          {state.instances.map((instance) => {
            const subnet = findSubnet(state, instance.subnetId);
            const routeTableId = subnet?.routeTableId ?? '';
            const securityGroupId = instance.securityGroupIds[0] ?? '';
            const loadBalancer = findLoadBalancer(
              state,
              state.loadBalancers.find((lb) =>
                lb.listeners.some(
                  (listener) =>
                    listener.defaultTargetGroupId === group.id ||
                    listener.rules.some((rule) => rule.targetGroupId === group.id),
                ),
              )?.id ?? '',
            );
            return (
              <li key={instance.id} className="border-t border-[var(--line)] pt-2 first:border-t-0 first:pt-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-[family-name:var(--font-mono)] text-[11.5px] text-[var(--text-secondary)]">
                    {instance.name}
                  </span>
                  <Badge tone={instance.running ? 'good' : 'deny'}>{instance.running ? 'running' : 'stopped'}</Badge>
                  <span className="text-[11px] text-[var(--text-muted)]">
                    {instance.privateIp} · {subnet?.name ?? 'unknown subnet'}
                  </span>
                  <Switch
                    checked={instance.running}
                    onCheckedChange={(next) => record(updateInstance(state, instance.id, { running: next }))}
                    label={`${instance.name} running`}
                  />
                </div>
                <div className="mt-1 grid gap-2 sm:grid-cols-3">
                  <Select
                    label="Subnet"
                    value={instance.subnetId}
                    inputSize="sm"
                    options={state.subnets.map((entry) => ({
                      value: entry.id,
                      label: `${entry.name} (${entry.az})`,
                    }))}
                    onChange={(event: ChangeEvent<HTMLSelectElement>) =>
                      record(updateInstance(state, instance.id, { subnetId: event.target.value }))
                    }
                  />
                  <Select
                    label="Security group"
                    value={securityGroupId}
                    inputSize="sm"
                    options={state.securityGroups.map((entry) => ({ value: entry.id, label: entry.name }))}
                    onChange={(event: ChangeEvent<HTMLSelectElement>) =>
                      record(
                        updateInstance(state, instance.id, { securityGroupIds: [event.target.value] }),
                      )
                    }
                  />
                  <Select
                    label="Route table"
                    value={routeTableId}
                    inputSize="sm"
                    options={state.routeTables.map((entry) => ({ value: entry.id, label: entry.name }))}
                    onChange={(event: ChangeEvent<HTMLSelectElement>) =>
                      record(setSubnetRouteTable(state, instance.subnetId, event.target.value))
                    }
                  />
                </div>
                {securityGroupId && loadBalancer ? (
                  <Button
                    size="sm"
                    variant="ghost"
                    className="mt-1"
                    iconLeft={<ShieldAlert aria-hidden size={12} strokeWidth={1.6} />}
                    onClick={() =>
                      record(
                        toggleHealthCheckAccess(
                          state,
                          securityGroupId,
                          loadBalancer.id,
                          healthCheckPort(group),
                        ),
                      )
                    }
                  >
                    Toggle health-check access from the load balancer
                  </Button>
                ) : null}
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Workspace                                                                   */
/* -------------------------------------------------------------------------- */

export default function ElbWorkspace({
  state,
  onChange,
  onOperation,
  isCompact,
}: SimulatorWorkspaceProps<ElbState>): React.JSX.Element {
  const [selectedGroupId, setSelectedGroupId] = useState<string | null>(state.targetGroups[0]?.id ?? null);
  const [canvasTab, setCanvasTab] = useState<'listeners' | 'targets' | 'request'>('request');

  const report: SimulationResult = useMemo(() => evaluate(state), [state]);
  const loadBalancer = state.loadBalancers[0] ?? null;
  const group = selectedGroupId ? findTargetGroup(state, selectedGroupId) : (state.targetGroups[0] ?? null);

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

  const routing = loadBalancer
    ? evaluateListenerRouting(state, loadBalancer.id, state.sampleRequest)
    : null;
  const groupHealth = group ? evaluateGroupHealth(state, group) : [];
  const split = group ? distributeTraffic(state, group, 100) : null;

  const loadBalancerItems: readonly ResourceListItem[] = state.loadBalancers.map((entry) => ({
    id: entry.id,
    name: entry.name,
    kind: 'load balancer',
    meta: `${entry.type === 'application' ? 'ALB' : 'NLB'} · ${entry.scheme}`,
    status: 'ok',
    statusLabel: 'active',
    icon: <Waves aria-hidden size={13} strokeWidth={1.5} />,
  }));

  const groupItems: readonly ResourceListItem[] = state.targetGroups.map((entry) => {
    const health = evaluateGroupHealth(state, entry);
    const healthy = health.filter((item) => item.healthy).length;
    return {
      id: entry.id,
      name: entry.name,
      kind: 'target group',
      meta: `${healthy}/${health.length}`,
      status: health.length === 0 ? 'idle' : healthy === health.length ? 'ok' : healthy === 0 ? 'error' : 'warn',
      statusLabel: `${healthy} of ${health.length} healthy`,
      icon: <Route aria-hidden size={13} strokeWidth={1.5} />,
    } satisfies ResourceListItem;
  });

  return (
    <SimulatorWorkbench
      forceCompact={isCompact ? true : undefined}
      railLabel="Load balancers"
      canvasLabel="Configuration"
      inspectorLabel="Evaluation"
      topbar={
        <div className="flex flex-wrap items-center gap-3">
          <p className="text-[11px] text-[var(--text-faint)]">
            {formatCount(state.loadBalancers.length)} load balancer{state.loadBalancers.length === 1 ? '' : 's'} ·{' '}
            {formatCount(state.targetGroups.length)} target groups
          </p>
          <p className="text-[11px] text-[var(--text-muted)]" role="status">
            {report.headline}
          </p>
        </div>
      }
      rail={
        <div className="space-y-3">
          <ResourceList items={loadBalancerItems} selectedId={loadBalancer?.id ?? null} onSelect={() => setCanvasTab('listeners')} ariaLabel="Load balancers" />
          <div>
            <p className="text-[11px] text-[var(--text-faint)]">Target groups</p>
            <ResourceList
              items={groupItems}
              selectedId={group?.id ?? null}
              onSelect={(id) => {
                setSelectedGroupId(id);
                setCanvasTab('targets');
              }}
              ariaLabel="Target groups"
            />
          </div>
          <div className="flex flex-wrap gap-1.5">
            <Button
              size="sm"
              variant="ghost"
              iconLeft={<Plus aria-hidden size={13} strokeWidth={1.7} />}
              onClick={() =>
                record(
                  createLoadBalancer(state, {
                    name: `nlb-${state.loadBalancers.length + 1}`,
                    type: 'network',
                    scheme: 'internal',
                    subnetIds: ['subnet-public-1a'],
                  }),
                )
              }
            >
              Add network LB
            </Button>
          </div>
        </div>
      }
      canvas={
        <Tabs
          label="Load balancer configuration"
          value={canvasTab}
          onValueChange={(id) => setCanvasTab(id as 'listeners' | 'targets' | 'request')}
          items={[
            {
              id: 'request',
              label: 'Sample request',
              content: (
                <div className="space-y-3">
                  <div className="grid gap-2 sm:grid-cols-3">
                    <TextInput
                      label="Host"
                      value={state.sampleRequest.host}
                      onChange={(event: ChangeEvent<HTMLInputElement>) =>
                        record(setSampleRequest(state, { host: event.target.value }))
                      }
                    />
                    <TextInput
                      label="Path"
                      value={state.sampleRequest.path}
                      onChange={(event: ChangeEvent<HTMLInputElement>) =>
                        record(setSampleRequest(state, { path: event.target.value }))
                      }
                    />
                    <div>
                      <NumberInput
                        label="Port"
                        min={1}
                        max={65535}
                        value={String(state.sampleRequest.port)}
                        onValueChange={(next) => record(setSampleRequest(state, { port: Number(next) }))}
                      />
                    </div>
                  </div>
                  <Callout
                    variant={routing ? 'info' : 'warning'}
                    title={
                      routing
                        ? `${state.sampleRequest.host}:${state.sampleRequest.port}${state.sampleRequest.path} goes to the ${routing.targetGroupName} target group`
                        : 'No listener answers on that port'
                    }
                  >
                    <p className="text-[12px] leading-relaxed">
                      {routing?.trace.summary ?? 'No listener listens on this port, so the request is refused before any rule is evaluated.'}
                    </p>
                  </Callout>
                  {routing ? <TraceSteps steps={routing.trace.steps} label="Listener rule trace" /> : null}
                </div>
              ),
            },
            {
              id: 'listeners',
              label: 'Listeners',
              content: (
                <ListenersPanel state={state} loadBalancer={loadBalancer} onChange={onChange} onOperation={onOperation} />
              ),
            },
            {
              id: 'targets',
              label: 'Targets',
              content: <TargetsPanel state={state} group={group} onChange={onChange} onOperation={onOperation} />,
            },
          ]}
        />
      }
      inspector={
        <div className="space-y-4">
          <MetricStrip metrics={report.metrics} />
          {group ? (
            <Panel tone="sunken" padding="sm">
              <p className="text-[11px] text-[var(--text-faint)]">
                {group.name} · health checks
              </p>
              <ul className="mt-2 space-y-3">
                {groupHealth.map((entry) => (
                  <li key={entry.targetId}>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <StatusBadge
                        label={entry.healthy ? 'Healthy' : 'Unhealthy'}
                        tone={entry.healthy ? 'allow' : 'deny'}
                        title={entry.trace.summary}
                      />
                      <span className="font-[family-name:var(--font-mono)] text-[11.5px] text-[var(--text-secondary)]">
                        {entry.instanceName}
                      </span>
                      <span className="text-[11px] text-[var(--text-muted)]">{entry.az}</span>
                    </div>
                    <p className="mt-1 text-[12px] leading-relaxed text-[var(--text-muted)]">{entry.trace.summary}</p>
                    <TraceSteps steps={entry.trace.steps} label={`Health check trace for ${entry.instanceName}`} />
                  </li>
                ))}
              </ul>
            </Panel>
          ) : null}
          {split ? (
            <Panel tone="plain" padding="sm">
              <p className="text-[11px] text-[var(--text-faint)]">
                Traffic split · {formatCount(split.totalRequests)} requests, cross-zone {split.crossZone ? 'on' : 'off'}
              </p>
              <table className="mt-1 w-full border-collapse text-[12px]">
                <caption className="sr-only">Requests per healthy target</caption>
                <thead>
                  <tr className="text-left text-[11px] text-[var(--text-faint)]">
                    <th scope="col" className="py-1 pr-2 font-normal">
                      Target
                    </th>
                    <th scope="col" className="py-1 pr-2 font-normal">
                      AZ
                    </th>
                    <th scope="col" className="py-1 pr-2 font-normal">
                      Requests
                    </th>
                    <th scope="col" className="py-1 font-normal">
                      Share
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {split.perTarget.map((entry) => (
                    <tr key={entry.targetId} className="border-t border-[var(--line)]">
                      <td className="py-1 pr-2 text-[var(--text-secondary)]">{entry.instanceName}</td>
                      <td className="py-1 pr-2 font-[family-name:var(--font-mono)] text-[11px] text-[var(--text-muted)]">
                        {entry.az}
                      </td>
                      <td className="tnum py-1 pr-2 font-[family-name:var(--font-mono)] text-[11.5px]">
                        {formatCount(entry.requests)}
                      </td>
                      <td className="tnum py-1 font-[family-name:var(--font-mono)] text-[11.5px] text-[var(--text-muted)]">
                        {entry.healthy ? formatPercent(entry.requests / split.totalRequests) : 'unhealthy'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Panel>
          ) : null}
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
}
