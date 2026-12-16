import { describe, expect, it } from 'vitest';
import { computeCost, EBS_PRICES, INSTANCE_TYPES, PRICE_TABLE } from '@modules/labs/simulators/ec2/cost';
import { makeInstance, makeState, makeVolume, stateWith } from './fixtures';

describe('price table', () => {
  it('states the hours-per-month and IPv4 assumptions the metric quotes', () => {
    expect(PRICE_TABLE.hoursPerMonth).toBe(730);
    expect(PRICE_TABLE.publicIpv4PerHour).toBeCloseTo(0.005, 6);
  });

  it('publishes the curated instance types with their shape and price', () => {
    expect(INSTANCE_TYPES['t3.small']).toMatchObject({ vcpu: 2, memoryGiB: 2, burstable: true });
    expect(INSTANCE_TYPES['t3.small'].hourlyUsd).toBeCloseTo(0.0208, 6);
    expect(INSTANCE_TYPES['r7i.large'].memoryGiB).toBeGreaterThan(
      INSTANCE_TYPES['c5.large'].memoryGiB,
    );
    expect(EBS_PRICES.gp3).toBeCloseTo(0.08, 6);
    expect(EBS_PRICES.gp2).toBeGreaterThan(EBS_PRICES.gp3);
  });
});

describe('computeCost', () => {
  it('prices a running instance, its EBS volume and its public IPv4 address', () => {
    const state = stateWith(
      makeInstance(),
      makeVolume({ sizeGb: 20, type: 'gp3' }),
    );

    const cost = computeCost(state);

    // t3.small 0.0208 x 730 = 15.184, gp3 20 GB x 0.08 = 1.60, IPv4 0.005 x 730 = 3.65
    expect(cost.computeUsd).toBeCloseTo(15.184, 6);
    expect(cost.storageUsd).toBeCloseTo(1.6, 6);
    expect(cost.ipv4Usd).toBeCloseTo(3.65, 6);
    expect(cost.monthlyUsd).toBeCloseTo(20.434, 6);
  });

  it('does not charge compute for a stopped instance but still charges its volumes', () => {
    const state = stateWith(
      makeInstance({ state: 'stopped', publicIp: null }),
      makeVolume({ sizeGb: 100, type: 'gp2' }),
    );

    const cost = computeCost(state);

    expect(cost.computeUsd).toBe(0);
    expect(cost.storageUsd).toBeCloseTo(10, 6);
    expect(cost.ipv4Usd).toBe(0);
    expect(cost.monthlyUsd).toBeCloseTo(10, 6);
  });

  it('bills a pending instance because AWS starts charging when the launch begins', () => {
    const state = stateWith(makeInstance({ state: 'pending', publicIp: null }));
    expect(computeCost(state).computeUsd).toBeCloseTo(15.184, 6);
  });

  it('charges nothing for a terminated instance and keeps billing an orphaned volume', () => {
    const state = makeState({
      instances: [makeInstance({ state: 'terminated', publicIp: null })],
      volumes: [
        makeVolume({
          id: 'vol-orphan',
          name: 'orphan-data',
          sizeGb: 100,
          type: 'io2',
          instanceId: null,
          orphaned: true,
        }),
      ],
    });

    const cost = computeCost(state);

    expect(cost.computeUsd).toBe(0);
    expect(cost.storageUsd).toBeCloseTo(12.5, 6);
    expect(cost.volumeGb).toBe(100);
  });

  it('breaks the bill down per instance so the workspace can show where it comes from', () => {
    const state = stateWith(
      makeInstance(),
      makeVolume({ sizeGb: 20, type: 'gp3' }),
    );

    const row = computeCost(state).byInstance[0];

    expect(row.name).toBe('fixture-web');
    expect(row.computeUsd).toBeCloseTo(15.184, 6);
    expect(row.storageUsd).toBeCloseTo(1.6, 6);
    expect(row.totalUsd).toBeCloseTo(20.434, 6);
  });

  it('counts running and stopped instances for the strip', () => {
    const state = makeState({
      instances: [
        makeInstance({ id: 'i-1', name: 'a', state: 'running' }),
        makeInstance({ id: 'i-2', name: 'b', state: 'stopped', publicIp: null }),
        makeInstance({ id: 'i-3', name: 'c', state: 'terminated', publicIp: null }),
      ],
      volumes: [],
    });

    const cost = computeCost(state);

    expect(cost.runningCount).toBe(1);
    expect(cost.stoppedCount).toBe(1);
    expect(cost.monthlyUsd).toBeGreaterThan(0);
  });
});
