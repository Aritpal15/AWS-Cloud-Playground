import { describe, expect, it } from 'vitest';
import {
  computeCost,
  REQUEST_ASSUMPTIONS,
  STORAGE_CLASSES,
} from '@modules/labs/simulators/s3/cost';
import { billableVersions, visibleObjects } from '@modules/labs/simulators/s3/domain';
import { BPA_ALL_ON, makeBucket, makeObject, makeState } from './fixtures';

const GIB = 1024 ** 3;

describe('storage class catalogue', () => {
  it('states the durability, availability and minimum duration AWS documents', () => {
    expect(STORAGE_CLASSES.STANDARD.availability).toBe('99.99%');
    expect(STORAGE_CLASSES.STANDARD_IA.minStorageDays).toBe(30);
    expect(STORAGE_CLASSES.ONEZONE_IA.minStorageDays).toBe(30);
    expect(STORAGE_CLASSES.GLACIER_IR.minStorageDays).toBe(90);
    expect(STORAGE_CLASSES.GLACIER_FLEXIBLE_RETRIEVAL.minStorageDays).toBe(90);
    expect(STORAGE_CLASSES.DEEP_ARCHIVE.minStorageDays).toBe(180);
    expect(STORAGE_CLASSES.INTELLIGENT_TIERING.pricePerGbMonth).toBeCloseTo(0.023, 6);
  });

  it('bills small objects in the infrequent-access classes as 128 KB', () => {
    for (const id of ['STANDARD_IA', 'ONEZONE_IA', 'GLACIER_IR'] as const) {
      expect(STORAGE_CLASSES[id].minBillableBytes).toBe(131_072);
    }
    expect(STORAGE_CLASSES.STANDARD.minBillableBytes).toBe(0);
  });

  it('publishes the request assumption the cost metric quotes', () => {
    expect(REQUEST_ASSUMPTIONS.putsPerMonth).toBe(10_000);
    expect(REQUEST_ASSUMPTIONS.perThousandPutUsd).toBeCloseTo(0.005, 6);
  });
});

describe('visibleObjects and billableVersions', () => {
  it('hides keys whose current version is a delete marker', () => {
    const bucket = makeBucket({
      versioning: 'enabled',
      objects: [
        makeObject({ key: 'a.jpg', versionId: 'v1', sizeBytes: 2048 }),
        makeObject({ key: 'a.jpg', versionId: 'v2', isDeleteMarker: true, sizeBytes: 0 }),
      ],
    });

    expect(visibleObjects(bucket)).toHaveLength(0);
  });

  it('bills every stored version but counts only visible keys', () => {
    const bucket = makeBucket({
      versioning: 'enabled',
      objects: [
        makeObject({ key: 'a.jpg', versionId: 'v1', sizeBytes: 2048 }),
        makeObject({ key: 'a.jpg', versionId: 'v2', sizeBytes: 4096 }),
      ],
    });

    expect(visibleObjects(bucket)).toHaveLength(1);
    expect(billableVersions(bucket)).toHaveLength(2);
    expect(computeCost([bucket]).storedBytes).toBe(6144);
  });
});

describe('computeCost', () => {
  it('prices one GiB of Standard storage, one thousand GETs and the PUT assumption', () => {
    const bucket = makeBucket({
      objects: [
        makeObject({
          key: 'a.bin',
          sizeBytes: GIB,
          storageClass: 'STANDARD',
          ageDays: 30,
          monthlyReads: 1000,
        }),
      ],
    });

    const cost = computeCost([bucket]);

    expect(cost.storageUsd).toBeCloseTo(0.023, 9);
    expect(cost.requestUsd).toBeCloseTo(0.05 + 0.0004, 9);
    expect(cost.retrievalUsd).toBe(0);
    expect(cost.monthlyUsd).toBeCloseTo(0.0734, 9);
  });

  it('charges the 128 KB minimum for a 64 KB object in Standard-IA', () => {
    const bucket = makeBucket({
      objects: [
        makeObject({
          key: 'manifest.json',
          sizeBytes: 65_536,
          storageClass: 'STANDARD_IA',
          ageDays: 40,
        }),
      ],
    });

    const cost = computeCost([bucket]);
    const ia = cost.byClass.find((entry) => entry.storageClass === 'STANDARD_IA');

    expect(ia?.billableBytes).toBe(131_072);
    expect(ia?.storageUsd).toBeCloseTo((131_072 / GIB) * 0.0125, 12);
  });

  it('reports the early-deletion charge for Deep Archive objects younger than 180 days', () => {
    const bucket = makeBucket({
      objects: [
        makeObject({
          key: 'cold.bin',
          sizeBytes: GIB,
          storageClass: 'DEEP_ARCHIVE',
          ageDays: 20,
        }),
      ],
    });

    const cost = computeCost([bucket]);

    expect(cost.storageUsd).toBeCloseTo(0.00099, 9);
    expect(cost.earlyDeletionUsd).toBeCloseTo(((180 - 20) / 30) * 0.00099, 9);
  });

  it('charges retrieval bytes and GET requests for archive classes', () => {
    const bucket = makeBucket({
      objects: [
        makeObject({
          key: 'cold.bin',
          sizeBytes: GIB,
          storageClass: 'GLACIER_FLEXIBLE_RETRIEVAL',
          ageDays: 200,
          monthlyReads: 4000,
        }),
      ],
    });

    const cost = computeCost([bucket]);

    // 4000 reads x 1 GiB x $0.01/GB retrieved, plus 4 x $0.01 per 1000 GETs.
    expect(cost.retrievalUsd).toBeCloseTo(40, 6);
    expect(cost.requestUsd).toBeCloseTo(0.05 + 0.04, 9);
  });

  it('adds the Intelligent-Tiering monitoring fee per 1000 objects', () => {
    const objects = Array.from({ length: 1000 }, (_, index) =>
      makeObject({
        key: `f-${index}`,
        id: `it-${index}`,
        storageClass: 'INTELLIGENT_TIERING',
        ageDays: 40,
      }),
    );

    const cost = computeCost([makeBucket({ objects })]);

    expect(cost.monitoringUsd).toBeCloseTo(0.0025, 9);
  });

  it('charges the PUT assumption once per bucket', () => {
    const empty = makeBucket({ name: 'a', blockPublicAccess: BPA_ALL_ON });
    const other = makeBucket({ name: 'b', id: 'bucket-b', blockPublicAccess: BPA_ALL_ON });

    const cost = computeCost(makeState(empty, other).buckets);

    expect(cost.requestUsd).toBeCloseTo(0.1, 9);
    expect(cost.monthlyUsd).toBeCloseTo(0.1, 9);
  });

  it('never bills a delete marker', () => {
    const bucket = makeBucket({
      versioning: 'enabled',
      objects: [makeObject({ key: 'gone.bin', isDeleteMarker: true, sizeBytes: 0 })],
    });

    const cost = computeCost([bucket]);

    expect(cost.storedBytes).toBe(0);
    expect(cost.storageUsd).toBe(0);
  });
});
