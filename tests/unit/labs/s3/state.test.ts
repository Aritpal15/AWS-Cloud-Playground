import { describe, expect, it } from 'vitest';
import { createState, migrate, S3_SCHEMA_VERSION } from '@modules/labs/simulators/s3/state';
import { s3Simulator } from '@modules/labs/simulators/s3';

describe('createState', () => {
  it('seeds two buckets that already teach something', () => {
    const state = createState();

    expect(state.buckets).toHaveLength(2);
    expect(state.buckets.map((bucket) => bucket.name)).toEqual(['media-origin', 'logs-archive']);
  });

  it('seeds media-origin with versioning on, SSE-KMS and one publicly readable object', () => {
    const media = createState().buckets[0];

    expect(media.versioning).toBe('enabled');
    expect(media.defaultEncryption).toBe('SSE-KMS');
    expect(media.blockPublicAccess.restrictPublicBuckets).toBe(false);
    expect(media.policy.some((statement) => statement.principal === '*')).toBe(true);
    expect(media.objects.some((object) => object.key === 'renders/hero-cloud-deck.jpg')).toBe(
      true,
    );
  });

  it('seeds logs-archive with versioning off, no lifecycle rule and archive classes', () => {
    const logs = createState().buckets[1];

    expect(logs.versioning).toBe('off');
    expect(logs.defaultEncryption).toBe('none');
    expect(logs.lifecycleRules).toHaveLength(0);
    expect(logs.objects.some((object) => object.storageClass === 'DEEP_ARCHIVE')).toBe(true);
    expect(logs.deletesLast30Days).toBeGreaterThan(0);
  });

  it('returns a fresh graph so a mutation cannot leak between calls', () => {
    const first = createState();
    const second = createState();

    expect(first).not.toBe(second);
    expect(first.buckets[0]).not.toBe(second.buckets[0]);
    expect(first.buckets[0].objects).not.toBe(second.buckets[0].objects);
    expect(first).toEqual(second);
  });

  it('is described as a simulator the registry can load lazily', () => {
    expect(s3Simulator.id).toBe('s3');
    expect(s3Simulator.schemaVersion).toBe(S3_SCHEMA_VERSION);
    expect(s3Simulator.capabilities.length).toBeGreaterThan(3);
  });
});

describe('migrate', () => {
  it('round-trips the seeded state', () => {
    const state = createState();
    const migrated = migrate(state, S3_SCHEMA_VERSION);

    expect(migrated).toEqual(state);
  });

  it('accepts JSON that has been through storage', () => {
    const state = createState();
    const parsed: unknown = JSON.parse(JSON.stringify(state));

    expect(migrate(parsed, S3_SCHEMA_VERSION)).toEqual(state);
  });

  it.each([
    ['null', null],
    ['a string', 'buckets please'],
    ['an empty object', {}],
    ['buckets of the wrong type', { buckets: 'none' }],
    ['a bucket missing its name', { buckets: [{ id: 'b1' }] }],
    [
      'an unknown storage class',
      {
        buckets: [
          {
            id: 'b1',
            name: 'a-bucket',
            versioning: 'off',
            mfaDelete: false,
            defaultEncryption: 'none',
            blockPublicAccess: {
              blockPublicAcls: true,
              ignorePublicAcls: true,
              blockPublicPolicy: true,
              restrictPublicBuckets: true,
            },
            publicAclRead: false,
            policy: [],
            lifecycleRules: [],
            objects: [
              {
                id: 'o1',
                key: 'a.bin',
                versionId: 'null',
                isDeleteMarker: false,
                sizeBytes: 1,
                storageClass: 'TAPE_DRIVE',
                ageDays: 1,
                monthlyReads: 0,
              },
            ],
            tags: [],
            growthGbPerMonth: 0,
            deletesLast30Days: 0,
          },
        ],
      },
    ],
    [
      'a negative object size',
      {
        buckets: [
          {
            id: 'b1',
            name: 'a-bucket',
            versioning: 'off',
            mfaDelete: false,
            defaultEncryption: 'none',
            blockPublicAccess: {
              blockPublicAcls: true,
              ignorePublicAcls: true,
              blockPublicPolicy: true,
              restrictPublicBuckets: true,
            },
            publicAclRead: false,
            policy: [],
            lifecycleRules: [],
            objects: [
              {
                id: 'o1',
                key: 'a.bin',
                versionId: 'null',
                isDeleteMarker: false,
                sizeBytes: -5,
                storageClass: 'STANDARD',
                ageDays: 1,
                monthlyReads: 0,
              },
            ],
            tags: [],
            growthGbPerMonth: 0,
            deletesLast30Days: 0,
          },
        ],
      },
    ],
  ])('returns null for %s', (_label, raw) => {
    expect(migrate(raw, S3_SCHEMA_VERSION)).toBeNull();
  });

  it('returns null for a version this build cannot understand', () => {
    expect(migrate(createState(), S3_SCHEMA_VERSION + 1)).toBeNull();
    expect(migrate(createState(), 0)).toBeNull();
  });
});
