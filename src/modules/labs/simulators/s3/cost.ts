/**
 * Storage-class catalogue and monthly cost model.
 *
 * PRICING SOURCE: Amazon S3 pricing for the us-east-1 Region, published list
 * prices, read from https://aws.amazon.com/s3/pricing/ (retrieved 2026-12).
 * These are approximations of a bill, not a bill: every price below is a flat
 * rate, the free tier is ignored, and request counts are a stated assumption.
 *
 *   Standard                     $0.023 / GB-month   GET $0.0004/1k  PUT $0.005/1k
 *   Intelligent-Tiering          $0.023 / GB-month   GET $0.0004/1k  PUT $0.005/1k
 *                                 + $0.0025 per 1,000 objects monitored
 *   Standard-IA                  $0.0125 / GB-month  GET $0.001/1k   PUT $0.01/1k
 *   One Zone-IA                  $0.01 / GB-month    GET $0.001/1k   PUT $0.01/1k
 *   Glacier Instant Retrieval    $0.004 / GB-month   GET $0.01/1k    PUT $0.02/1k
 *   Glacier Flexible Retrieval   $0.0036 / GB-month  GET $0.01/1k    PUT $0.03/1k
 *   Glacier Deep Archive         $0.00099 / GB-month GET $0.025/1k   PUT $0.05/1k
 *
 * Retrieval (per GB retrieved, standard tier): IA and One Zone-IA $0.01,
 * Glacier Instant Retrieval $0.01, Glacier Flexible Retrieval $0.01,
 * Deep Archive $0.02, Standard and Intelligent-Tiering $0.
 *
 * S3 bills storage in GiB (1 GB = 2^30 bytes), so every conversion here uses
 * 1024^3. Minimum billable object sizes and minimum storage durations follow
 * the AWS documentation for each class.
 */
import type { Bucket, S3State, StorageClassId } from './types';
import { billableVersions, visibleObjects } from './domain';

const GIB = 1024 ** 3;

/** The stated request assumption quoted in the UI and in the cost metric hint. */
export const REQUEST_ASSUMPTIONS = {
  /** PUT-class requests simulated per bucket per month. */
  putsPerMonth: 10_000,
  perThousandPutUsd: 0.005,
  /** Where the assumption is shown, so the number is never hidden. */
  statement: '10,000 PUT requests per bucket per month; GET volume comes from the reads you set on each object',
} as const;

export interface StorageClassSpec {
  readonly id: StorageClassId;
  readonly label: string;
  readonly shortLabel: string;
  readonly durability: string;
  readonly availability: string;
  readonly azScope: string;
  readonly retrievalLatency: string;
  /** USD per GB-month of billable storage. */
  readonly pricePerGbMonth: number;
  /** Objects deleted earlier than this are still billed for the full window. */
  readonly minStorageDays: number;
  /** Objects smaller than this are billed as if they were this size. */
  readonly minBillableBytes: number;
  /** USD per GB retrieved. */
  readonly retrievalPerGb: number;
  readonly getPer1kRequests: number;
  readonly putPer1kRequests: number;
  readonly monitoringPer1kObjects: number;
  readonly note: string;
}

const ELEVEN_NINES = '99.999999999% (11 nines)';

export const STORAGE_CLASSES: Readonly<Record<StorageClassId, StorageClassSpec>> = {
  STANDARD: {
    id: 'STANDARD',
    label: 'S3 Standard',
    shortLabel: 'Standard',
    durability: ELEVEN_NINES,
    availability: '99.99%',
    azScope: 'At least three availability zones',
    retrievalLatency: 'Milliseconds',
    pricePerGbMonth: 0.023,
    minStorageDays: 0,
    minBillableBytes: 0,
    retrievalPerGb: 0,
    getPer1kRequests: 0.0004,
    putPer1kRequests: 0.005,
    monitoringPer1kObjects: 0,
    note: 'General-purpose storage for data read at least once a month',
  },
  INTELLIGENT_TIERING: {
    id: 'INTELLIGENT_TIERING',
    label: 'S3 Intelligent-Tiering',
    shortLabel: 'Intelligent-Tiering',
    durability: ELEVEN_NINES,
    availability: '99.9%',
    azScope: 'At least three availability zones',
    retrievalLatency: 'Milliseconds',
    pricePerGbMonth: 0.023,
    minStorageDays: 0,
    minBillableBytes: 0,
    retrievalPerGb: 0,
    getPer1kRequests: 0.0004,
    putPer1kRequests: 0.005,
    monitoringPer1kObjects: 0.0025,
    note: 'Moves objects between access tiers automatically for a per-object monitoring fee',
  },
  STANDARD_IA: {
    id: 'STANDARD_IA',
    label: 'S3 Standard-IA',
    shortLabel: 'Standard-IA',
    durability: ELEVEN_NINES,
    availability: '99.9%',
    azScope: 'At least three availability zones',
    retrievalLatency: 'Milliseconds',
    pricePerGbMonth: 0.0125,
    minStorageDays: 30,
    minBillableBytes: 131_072,
    retrievalPerGb: 0.01,
    getPer1kRequests: 0.001,
    putPer1kRequests: 0.01,
    monitoringPer1kObjects: 0,
    note: 'For data read a few times a quarter; billed for 30 days even if deleted sooner',
  },
  ONEZONE_IA: {
    id: 'ONEZONE_IA',
    label: 'S3 One Zone-IA',
    shortLabel: 'One Zone-IA',
    durability: ELEVEN_NINES,
    availability: '99.5%',
    azScope: 'A single availability zone',
    retrievalLatency: 'Milliseconds',
    pricePerGbMonth: 0.01,
    minStorageDays: 30,
    minBillableBytes: 131_072,
    retrievalPerGb: 0.01,
    getPer1kRequests: 0.001,
    putPer1kRequests: 0.01,
    monitoringPer1kObjects: 0,
    note: 'Cheapest millisecond class, but the loss of a single AZ loses the data',
  },
  GLACIER_IR: {
    id: 'GLACIER_IR',
    label: 'S3 Glacier Instant Retrieval',
    shortLabel: 'Glacier Instant Retrieval',
    durability: ELEVEN_NINES,
    availability: '99.9%',
    azScope: 'At least three availability zones',
    retrievalLatency: 'Milliseconds',
    pricePerGbMonth: 0.004,
    minStorageDays: 90,
    minBillableBytes: 131_072,
    retrievalPerGb: 0.01,
    getPer1kRequests: 0.01,
    putPer1kRequests: 0.02,
    monitoringPer1kObjects: 0,
    note: 'Archive pricing with millisecond retrieval; 90-day minimum storage',
  },
  GLACIER_FLEXIBLE_RETRIEVAL: {
    id: 'GLACIER_FLEXIBLE_RETRIEVAL',
    label: 'S3 Glacier Flexible Retrieval',
    shortLabel: 'Glacier Flexible Retrieval',
    durability: ELEVEN_NINES,
    availability: '99.99%',
    azScope: 'At least three availability zones',
    retrievalLatency: 'Minutes to hours',
    pricePerGbMonth: 0.0036,
    minStorageDays: 90,
    minBillableBytes: 40_960,
    retrievalPerGb: 0.01,
    getPer1kRequests: 0.01,
    putPer1kRequests: 0.03,
    monitoringPer1kObjects: 0,
    note: 'Archived data retrieved in minutes to hours; 90-day minimum storage',
  },
  DEEP_ARCHIVE: {
    id: 'DEEP_ARCHIVE',
    label: 'S3 Glacier Deep Archive',
    shortLabel: 'Glacier Deep Archive',
    durability: ELEVEN_NINES,
    availability: '99.99%',
    azScope: 'At least three availability zones',
    retrievalLatency: 'Up to 12 hours',
    pricePerGbMonth: 0.00099,
    minStorageDays: 180,
    minBillableBytes: 40_960,
    retrievalPerGb: 0.02,
    getPer1kRequests: 0.025,
    putPer1kRequests: 0.05,
    monitoringPer1kObjects: 0,
    note: 'Lowest storage price in AWS; 180-day minimum and a 12-hour retrieval',
  },
};

/** The order classes are listed in, cheapest-to-move used first for menus. */
export const STORAGE_CLASS_ORDER: readonly StorageClassId[] = [
  'STANDARD',
  'INTELLIGENT_TIERING',
  'STANDARD_IA',
  'ONEZONE_IA',
  'GLACIER_IR',
  'GLACIER_FLEXIBLE_RETRIEVAL',
  'DEEP_ARCHIVE',
];

export interface StorageClassCost {
  readonly storageClass: StorageClassId;
  readonly objectCount: number;
  /** Bytes actually billed, after the class minimum size is applied. */
  readonly billableBytes: number;
  readonly storageUsd: number;
  readonly retrievalUsd: number;
  readonly getRequests: number;
}

export interface S3CostBreakdown {
  readonly monthlyUsd: number;
  readonly storageUsd: number;
  readonly requestUsd: number;
  readonly retrievalUsd: number;
  readonly monitoringUsd: number;
  /** What deleting everything today would still bill, from minimum durations. */
  readonly earlyDeletionUsd: number;
  readonly storedBytes: number;
  readonly visibleObjectCount: number;
  readonly storedVersionCount: number;
  readonly byClass: readonly StorageClassCost[];
}

interface MutableClassCost {
  objectCount: number;
  billableBytes: number;
  storageUsd: number;
  retrievalUsd: number;
  getRequests: number;
}

/**
 * Monthly estimate from stored bytes per class, request volume and minimum
 * durations. Every input comes from state, so any configuration change moves it.
 */
export function computeCost(buckets: readonly Bucket[]): S3CostBreakdown {
  const perClass = new Map<StorageClassId, MutableClassCost>();
  let storageUsd = 0;
  let requestUsd = 0;
  let retrievalUsd = 0;
  let monitoringUsd = 0;
  let earlyDeletionUsd = 0;
  let storedBytes = 0;
  let visibleObjectCount = 0;
  let storedVersionCount = 0;

  for (const bucket of buckets) {
    // One PUT burst per bucket per month, at the Standard rate.
    requestUsd +=
      (REQUEST_ASSUMPTIONS.putsPerMonth / 1000) * REQUEST_ASSUMPTIONS.perThousandPutUsd;
    visibleObjectCount += visibleObjects(bucket).length;

    for (const object of billableVersions(bucket)) {
      const spec = STORAGE_CLASSES[object.storageClass];
      const billableBytes = Math.max(object.sizeBytes, spec.minBillableBytes);
      const gib = billableBytes / GIB;
      const objectStorageUsd = gib * spec.pricePerGbMonth;

      storageUsd += objectStorageUsd;
      storedBytes += object.sizeBytes;
      storedVersionCount += 1;

      const objectRetrievalUsd =
        object.monthlyReads * (object.sizeBytes / GIB) * spec.retrievalPerGb;
      const objectGetUsd = (object.monthlyReads / 1000) * spec.getPer1kRequests;
      retrievalUsd += objectRetrievalUsd;
      requestUsd += objectGetUsd;
      monitoringUsd += spec.monitoringPer1kObjects / 1000;

      if (spec.minStorageDays > object.ageDays) {
        earlyDeletionUsd +=
          objectStorageUsd * ((spec.minStorageDays - object.ageDays) / 30);
      }

      const entry = perClass.get(object.storageClass) ?? {
        objectCount: 0,
        billableBytes: 0,
        storageUsd: 0,
        retrievalUsd: 0,
        getRequests: 0,
      };
      entry.objectCount += 1;
      entry.billableBytes += billableBytes;
      entry.storageUsd += objectStorageUsd;
      entry.retrievalUsd += objectRetrievalUsd;
      entry.getRequests += object.monthlyReads;
      perClass.set(object.storageClass, entry);
    }
  }

  const byClass: StorageClassCost[] = [];
  for (const id of STORAGE_CLASS_ORDER) {
    const entry = perClass.get(id);
    if (!entry) continue;
    byClass.push({ storageClass: id, ...entry });
  }

  return {
    monthlyUsd: storageUsd + requestUsd + retrievalUsd + monitoringUsd,
    storageUsd,
    requestUsd,
    retrievalUsd,
    monitoringUsd,
    earlyDeletionUsd,
    storedBytes,
    visibleObjectCount,
    storedVersionCount,
    byClass,
  };
}

/** Cost for a whole simulated account, used by the metric strip. */
export function computeAccountCost(state: S3State): S3CostBreakdown {
  return computeCost(state.buckets);
}
