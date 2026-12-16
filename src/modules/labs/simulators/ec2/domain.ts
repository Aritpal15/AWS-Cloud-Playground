/**
 * Domain helpers for EC2: what is live, what is reachable, and the spread of a
 * deployment across availability zones. Pure functions only.
 */
import type { Ec2Instance, Ec2State, SecurityGroup, SecurityGroupRule, Subnet } from './types';

/** Instances that still exist as running capacity (terminated ones are history). */
export function liveInstances(state: Ec2State): Ec2Instance[] {
  return state.instances.filter((instance) => instance.state !== 'terminated');
}

export function runningInstances(state: Ec2State): Ec2Instance[] {
  return state.instances.filter((instance) => instance.state === 'running');
}

export function instanceVolumes(state: Ec2State, instanceId: string) {
  return state.volumes.filter((volume) => volume.instanceId === instanceId);
}

export function orphanedVolumes(state: Ec2State) {
  return state.volumes.filter((volume) => volume.orphaned);
}

export function hasPublicAddress(instance: Ec2Instance): boolean {
  return instance.publicIp !== null;
}

/** A production tag is what makes "monitoring is off" worth flagging. */
export function productionTagged(instance: Ec2Instance): boolean {
  return instance.tags.some((tag) => tag.key === 'env' && tag.value === 'production');
}

export function securityGroupsFor(state: Ec2State, instance: Ec2Instance): SecurityGroup[] {
  return state.securityGroups.filter((group) => instance.securityGroupIds.includes(group.id));
}

export function subnetFor(state: Ec2State, subnetId: string): Subnet | undefined {
  return state.subnets.find((subnet) => subnet.id === subnetId);
}

/** Rules that accept traffic from every address on the internet. */
export function rulesOpenToWorld(group: SecurityGroup): SecurityGroupRule[] {
  return group.ingress.filter((rule) => rule.cidr === '0.0.0.0/0' || rule.cidr === '::/0');
}

const ADMIN_PORTS = [22, 3389];

function ruleCoversAdminPort(rule: SecurityGroupRule): boolean {
  if (rule.protocol !== 'tcp') return false;
  if (rule.fromPort === 0 && rule.toPort === 65535) return true;
  return ADMIN_PORTS.some((port) => port >= rule.fromPort && port <= rule.toPort);
}

function ruleOpensEverything(rule: SecurityGroupRule): boolean {
  return rule.protocol === '-1' || (rule.fromPort === 0 && rule.toPort === 65535);
}

/**
 * True when the instance is reachable from the whole internet on SSH, RDP or
 * every port. This is the combination the S3-style "open on purpose" mistakes
 * are made of: a public address plus a permissive group.
 */
export function reachableFromInternet(state: Ec2State, instance: Ec2Instance): boolean {
  if (!hasPublicAddress(instance)) return false;
  return securityGroupsFor(state, instance).some((group) =>
    rulesOpenToWorld(group).some(
      (rule) => ruleCoversAdminPort(rule) || ruleOpensEverything(rule),
    ),
  );
}

/** A readable list of what is open to the world on this instance. */
export function openToWorldSummary(state: Ec2State, instance: Ec2Instance): string[] {
  const summary: string[] = [];
  for (const group of securityGroupsFor(state, instance)) {
    for (const rule of rulesOpenToWorld(group)) {
      const ports =
        rule.protocol === '-1'
          ? 'all protocols'
          : ruleCoversAdminPort(rule)
            ? `port ${rule.fromPort === rule.toPort ? rule.fromPort : `${rule.fromPort}-${rule.toPort}`}`
            : `${rule.protocol} ${rule.fromPort}-${rule.toPort}`;
      summary.push(`${group.name} allows ${ports} from ${rule.cidr}`);
    }
  }
  return summary;
}

/** Availability zones that hold at least one live instance. */
export function azSpread(state: Ec2State): string[] {
  return [...new Set(liveInstances(state).map((instance) => instance.availabilityZone))].sort();
}
