/**
 * Security Groups simulator — state transitions.
 *
 * Every transition is pure and returns `SgOperationOutcome`. `addRule` and
 * `updateRule` route through `validateRule`, so AWS's constraints are enforced
 * in exactly one place and a rejected rule reports the reason verbatim.
 */
import { parseCidr } from '@simulation/net/ipv4';
import { formatRule } from '@simulation/net/protocols';
import { describePeer } from '@simulation/net/rules';
import { clampNumber } from '@lib/validation';
import { createId } from '@lib/ids';
import {
  attachedInstances,
  draftFromRule,
  groupsReferencing,
  rulesOf,
  validateRule,
} from './state';
import type { RuleDirection } from '@simulation/net/rules';
import type {
  RuleDraft,
  SecurityGroupsState,
  SgConnectivityTest,
  SgGroup,
  SgOperationOutcome,
  SgRule,
} from './types';

function reject(reason: string): SgOperationOutcome {
  return { ok: false, reason };
}

function accept(state: SecurityGroupsState, message: string): SgOperationOutcome {
  return { ok: true, state, message };
}

function withRules(
  state: SecurityGroupsState,
  groupId: string,
  direction: RuleDirection,
  rules: readonly SgRule[],
): readonly SgGroup[] {
  return state.groups.map((group) =>
    group.id === groupId
      ? direction === 'inbound'
        ? { ...group, inbound: rules }
        : { ...group, outbound: rules }
      : group,
  );
}

export interface CreateSecurityGroupInput {
  readonly name: string;
  readonly description: string;
}

/**
 * Creates a group with the AWS default egress rule — allow everything outbound —
 * which the user can then edit or delete.
 */
export function createSecurityGroup(
  state: SecurityGroupsState,
  input: CreateSecurityGroupInput,
): SgOperationOutcome {
  const name = input.name.trim();
  if (name.length === 0) return reject('A security group name is required.');
  const description = input.description.trim();
  if (description.length === 0) {
    return reject('A description is required — it is what your team reads when a rule is questioned.');
  }
  if (state.groups.some((entry) => entry.name === name)) {
    return reject(`A security group named ${name} already exists in ${state.vpcName}.`);
  }
  const group: SgGroup = {
    id: createId('sg'),
    name,
    description,
    vpcCidr: state.vpcCidr,
    inbound: [],
    outbound: [
      {
        id: createId('rule'),
        protocol: 'all',
        direction: 'outbound',
        peer: { kind: 'cidr', value: '0.0.0.0/0' },
        description: 'Allow all outbound traffic (AWS default)',
      },
    ],
  };
  return accept(
    { ...state, groups: [...state.groups, group], selectedGroupId: group.id },
    `Created ${name}. It starts with the default allow-all outbound rule and no inbound rules, exactly like the console.`,
  );
}

export interface AddRuleInput {
  readonly groupId: string;
  readonly direction: RuleDirection;
  readonly draft: RuleDraft;
}

export function addRule(
  state: SecurityGroupsState,
  input: AddRuleInput,
): SgOperationOutcome {
  const validated = validateRule(state, input.groupId, input.direction, input.draft);
  if (!validated.ok) return reject(validated.issue.message);
  const rules = [...rulesOf(state, input.groupId, input.direction), validated.value];
  const message = `Added ${formatRule(
    validated.value,
    input.direction === 'inbound' ? 'from' : 'to',
    describePeer(validated.value.peer),
  )} to ${input.groupId}.`;
  return accept(
    {
      ...state,
      groups: withRules(state, input.groupId, input.direction, rules),
    },
    message,
  );
}

export interface UpdateRuleInput {
  readonly groupId: string;
  readonly direction: RuleDirection;
  readonly ruleId: string;
  readonly patch: Partial<RuleDraft>;
}

export function updateRule(
  state: SecurityGroupsState,
  input: UpdateRuleInput,
): SgOperationOutcome {
  const rules = rulesOf(state, input.groupId, input.direction);
  const existing = rules.find((entry) => entry.id === input.ruleId);
  if (!existing) return reject(`No rule with id ${input.ruleId} in ${input.groupId}.`);
  const draft: RuleDraft = { ...draftFromRule(existing), ...input.patch };
  const validated = validateRule(state, input.groupId, input.direction, draft, {
    excludeRuleId: existing.id,
  });
  if (!validated.ok) return reject(validated.issue.message);
  const next = rules.map((entry) =>
    entry.id === existing.id ? { ...validated.value, id: existing.id } : entry,
  );
  return accept(
    { ...state, groups: withRules(state, input.groupId, input.direction, next) },
    `Updated rule ${existing.id} on ${input.groupId}.`,
  );
}

export interface RemoveRuleInput {
  readonly groupId: string;
  readonly direction: RuleDirection;
  readonly ruleId: string;
}

export function removeRule(
  state: SecurityGroupsState,
  input: RemoveRuleInput,
): SgOperationOutcome {
  const rules = rulesOf(state, input.groupId, input.direction);
  const existing = rules.find((entry) => entry.id === input.ruleId);
  if (!existing) return reject(`No rule with id ${input.ruleId} in ${input.groupId}.`);
  const next = rules.filter((entry) => entry.id !== existing.id);
  return accept(
    { ...state, groups: withRules(state, input.groupId, input.direction, next) },
    `Deleted ${existing.id} from ${input.groupId}.`,
  );
}

export interface AttachSecurityGroupInput {
  readonly instanceId: string;
  readonly groupId: string;
}

export function attachSecurityGroup(
  state: SecurityGroupsState,
  input: AttachSecurityGroupInput,
): SgOperationOutcome {
  const instance = state.instances.find((entry) => entry.id === input.instanceId);
  if (!instance) return reject(`No instance with id ${input.instanceId}.`);
  const group = state.groups.find((entry) => entry.id === input.groupId);
  if (!group) return reject(`No security group with id ${input.groupId}.`);
  if (instance.securityGroupIds.includes(group.id)) {
    return reject(`${group.name} is already attached to ${instance.name}.`);
  }
  return accept(
    {
      ...state,
      instances: state.instances.map((entry) =>
        entry.id === instance.id
          ? { ...entry, securityGroupIds: [...entry.securityGroupIds, group.id] }
          : entry,
      ),
    },
    `Attached ${group.name} to ${instance.name}. Every group on the interface is evaluated and any one of them can allow traffic.`,
  );
}

export function detachSecurityGroup(
  state: SecurityGroupsState,
  input: AttachSecurityGroupInput,
): SgOperationOutcome {
  const instance = state.instances.find((entry) => entry.id === input.instanceId);
  if (!instance) return reject(`No instance with id ${input.instanceId}.`);
  const group = state.groups.find((entry) => entry.id === input.groupId);
  if (!group) return reject(`No security group with id ${input.groupId}.`);
  if (!instance.securityGroupIds.includes(group.id)) {
    return reject(`${group.name} is not attached to ${instance.name}.`);
  }
  return accept(
    {
      ...state,
      instances: state.instances.map((entry) =>
        entry.id === instance.id
          ? {
              ...entry,
              securityGroupIds: entry.securityGroupIds.filter((id) => id !== group.id),
            }
          : entry,
      ),
    },
    `Detached ${group.name} from ${instance.name}.`,
  );
}

export interface DeleteSecurityGroupInput {
  readonly groupId: string;
}

export function deleteSecurityGroup(
  state: SecurityGroupsState,
  input: DeleteSecurityGroupInput,
): SgOperationOutcome {
  const group = state.groups.find((entry) => entry.id === input.groupId);
  if (!group) return reject(`No security group with id ${input.groupId}.`);
  const attached = attachedInstances(state, group.id);
  const references = groupsReferencing(state, group.id);
  if (attached.length > 0 || references.length > 0) {
    const parts: string[] = [];
    if (attached.length > 0) {
      parts.push(`attached to ${attached.map((entry) => `${entry.id} (${entry.name})`).join(', ')}`);
    }
    if (references.length > 0) {
      parts.push(
        `referenced by ${references
          .map((entry) => `${entry.group.name} (${entry.ruleId})`)
          .join(', ')}`,
      );
    }
    return reject(
      `${group.name} cannot be deleted: it is ${parts.join(' and ')}. Detach it and delete every rule that references it first.`,
    );
  }
  return accept(
    {
      ...state,
      groups: state.groups.filter((entry) => entry.id !== group.id),
      selectedGroupId: null,
    },
    `Deleted ${group.name}.`,
  );
}

export interface SetSgTestInput {
  readonly sourceKind?: SgConnectivityTest['sourceKind'];
  readonly sourceInstanceId?: string | null;
  readonly sourceCidr?: string;
  readonly destinationInstanceId?: string | null;
  readonly protocol?: SgConnectivityTest['protocol'];
  readonly port?: number;
  readonly evaluateReplyPath?: boolean;
}

export function setConnectivityTest(
  state: SecurityGroupsState,
  input: SetSgTestInput,
): SgOperationOutcome {
  const sourceKind = input.sourceKind ?? state.test.sourceKind;
  const sourceInstanceId =
    input.sourceInstanceId === undefined
      ? sourceKind === 'instance'
        ? (state.test.sourceInstanceId ?? state.instances[0]?.id ?? null)
        : null
      : input.sourceInstanceId;
  if (sourceKind === 'instance' && sourceInstanceId !== null) {
    if (!state.instances.some((entry) => entry.id === sourceInstanceId)) {
      return reject(`No instance with id ${sourceInstanceId}.`);
    }
  }

  const sourceCidrText = input.sourceCidr ?? state.test.sourceCidr;
  const cidrBlock = parseCidr(sourceCidrText);
  if (input.sourceCidr !== undefined && !cidrBlock) {
    return reject(`"${sourceCidrText}" is not an IPv4 CIDR block.`);
  }

  const destinationInstanceId =
    input.destinationInstanceId === undefined
      ? state.test.destinationInstanceId
      : input.destinationInstanceId;
  if (destinationInstanceId !== null) {
    if (!state.instances.some((entry) => entry.id === destinationInstanceId)) {
      return reject(`No instance with id ${destinationInstanceId}.`);
    }
  }

  return accept(
    {
      ...state,
      test: {
        sourceKind,
        sourceInstanceId: sourceKind === 'instance' ? sourceInstanceId : null,
        sourceCidr: cidrBlock ? cidrBlock.text : state.test.sourceCidr,
        destinationInstanceId,
        protocol: input.protocol ?? state.test.protocol,
        port: clampNumber(Math.round(input.port ?? state.test.port), 0, 65_535),
        evaluateReplyPath: input.evaluateReplyPath ?? state.test.evaluateReplyPath,
      },
    },
    'Updated the connectivity test.',
  );
}
