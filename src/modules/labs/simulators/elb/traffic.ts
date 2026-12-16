/**
 * Traffic distribution for one target group.
 *
 * Only healthy targets receive requests. With cross-zone load balancing on,
 * requests are split evenly across healthy targets, round robin across
 * availability zones; with it off, each AZ with healthy targets receives an
 * equal share and the targets inside that AZ split it. Integer arithmetic is
 * explicit so the totals always add up to the request count.
 */
import { evaluateGroupHealth } from './health';
import { findLoadBalancer, loadBalancerForGroup } from './state';
import type { ElbState, ElbTargetGroup, HealthConditionId } from './types';

export interface TargetLoad {
  readonly targetId: string;
  readonly instanceId: string;
  readonly instanceName: string;
  readonly az: string;
  readonly healthy: boolean;
  readonly failedCondition: HealthConditionId | null;
  readonly requests: number;
}

export interface TrafficSplit {
  readonly totalRequests: number;
  readonly healthyTargets: number;
  readonly totalTargets: number;
  readonly azs: readonly string[];
  readonly crossZone: boolean;
  readonly perTarget: readonly TargetLoad[];
}

function addShare(counts: number[], indexes: readonly number[], share: number): void {
  const base = indexes.length === 0 ? 0 : Math.floor(share / indexes.length);
  const remainder = indexes.length === 0 ? 0 : share - base * indexes.length;
  indexes.forEach((index, position) => {
    counts[index] = base + (position < remainder ? 1 : 0);
  });
}

/** Split `total` requests across the healthy targets of one group. */
export function distributeTraffic(
  state: ElbState,
  group: ElbTargetGroup,
  total = 100,
): TrafficSplit {
  const health = evaluateGroupHealth(state, group);
  const loadBalancer = findLoadBalancer(state, loadBalancerForGroup(state, group.id)?.id ?? '');
  const crossZone = loadBalancer?.crossZoneEnabled ?? true;

  const healthyIndexes = health
    .map((entry, index) => ({ entry, index }))
    .filter(({ entry }) => entry.healthy)
    .map(({ index }) => index);

  const counts = health.map(() => 0);

  if (healthyIndexes.length > 0) {
    if (crossZone) {
      // Round robin across AZs: interleave one target per AZ, then the next.
      const byAz = new Map<string, number[]>();
      for (const index of healthyIndexes) {
        const az = health[index]?.az ?? 'unknown';
        const list = byAz.get(az) ?? [];
        list.push(index);
        byAz.set(az, list);
      }
      const interleaved: number[] = [];
      let cursor = 0;
      let added = true;
      while (added) {
        added = false;
        for (const list of byAz.values()) {
          const index = list[cursor];
          if (index !== undefined) {
            interleaved.push(index);
            added = true;
          }
        }
        cursor += 1;
      }
      addShare(counts, interleaved, total);
    } else {
      const byAz = new Map<string, number[]>();
      for (const index of healthyIndexes) {
        const az = health[index]?.az ?? 'unknown';
        const list = byAz.get(az) ?? [];
        list.push(index);
        byAz.set(az, list);
      }
      const azLists = [...byAz.values()];
      const azBase = Math.floor(total / azLists.length);
      const azRemainder = total - azBase * azLists.length;
      azLists.forEach((list, azIndex) => {
        addShare(counts, list, azBase + (azIndex < azRemainder ? 1 : 0));
      });
    }
  }

  return {
    totalRequests: total,
    healthyTargets: healthyIndexes.length,
    totalTargets: health.length,
    azs: [...new Set(health.map((entry) => entry.az))],
    crossZone,
    perTarget: health.map((entry, index) => ({
      targetId: entry.targetId,
      instanceId: entry.instanceId,
      instanceName: entry.instanceName,
      az: entry.az,
      healthy: entry.healthy,
      failedCondition: entry.failedCondition,
      requests: counts[index] ?? 0,
    })),
  };
}
