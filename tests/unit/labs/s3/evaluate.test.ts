import { describe, expect, it } from 'vitest';
import { evaluate } from '@modules/labs/simulators/s3/evaluate';
import { evaluatePublicAccess } from '@modules/labs/simulators/s3/domain';
import { createState } from '@modules/labs/simulators/s3/state';
import { formatUsd } from '@lib/format';
import {
  BPA_ALL_OFF,
  BPA_ALL_ON,
  findingById,
  findingIds,
  makeBucket,
  makeLifecycleRule,
  makeObject,
  makePublicReadStatement,
  makeState,
  metricById,
} from './fixtures';

describe('evaluate · seeded state', () => {
  it('finds the publicly readable media-origin bucket and names the decisive statement', () => {
    const result = evaluate(createState());
    const finding = findingById(result, 's3:public-bucket:media-origin');

    expect(finding).toBeDefined();
    expect(finding?.severity).toBe('critical');
    expect(finding?.detail).toContain('AllowPublicRead');
    expect(
      finding?.evidence?.some((item) => item.label === 'Decisive statement'),
    ).toBe(true);
  });

  it('is deterministic across calls and stamps a readable timestamp', () => {
    const state = createState();
    const first = evaluate(state);
    const second = evaluate(state);

    expect(second.headline).toBe(first.headline);
    expect(second.findings).toEqual(first.findings);
    expect(second.metrics).toEqual(first.metrics);
    expect(Number.isNaN(Date.parse(first.evaluatedAt))).toBe(false);
  });

  it('never repeats a finding id', () => {
    const ids = findingIds(evaluate(createState()));

    expect(new Set(ids).size).toBe(ids.length);
  });

  it('reports a monthly estimate with the USD formatter and a stated assumption', () => {
    const result = evaluate(createState());
    const metric = metricById(result, 's3:cost:monthly');

    expect(metric?.value.startsWith('$')).toBe(true);
    expect(metric?.hint).toContain('10,000 PUT requests');
  });

  it('does not throw and stays honest on an empty account', () => {
    const result = evaluate(makeState());

    expect(result.findings.some((finding) => finding.id === 's3:no-buckets:account')).toBe(true);
    expect(metricById(result, 's3:cost:monthly')?.value).toBe(formatUsd(0));
  });
});

describe('evaluate · public access', () => {
  it('detects a public policy and explains every gate it passed', () => {
    const bucket = makeBucket({
      name: 'public-bucket',
      blockPublicAccess: BPA_ALL_OFF,
      policy: [makePublicReadStatement()],
    });

    const access = evaluatePublicAccess(bucket);

    expect(access.publicRead).toBe(true);
    expect(access.decisiveStatementId).toBe('stmt-public-read');
    expect(access.trace.outcome).toBe('allow');
    expect(access.trace.steps.map((step) => step.source)).toEqual(
      expect.arrayContaining(['Block Public Access', 'Bucket policy']),
    );
  });

  it('does not call a bucket public when Restrict public buckets is on', () => {
    const bucket = makeBucket({
      name: 'guarded',
      blockPublicAccess: { ...BPA_ALL_OFF, restrictPublicBuckets: true },
      policy: [makePublicReadStatement()],
    });

    const access = evaluatePublicAccess(bucket);

    expect(access.publicRead).toBe(false);
    expect(access.trace.outcome).toBe('deny');
    expect(access.trace.steps.at(-1)?.detail).toContain('Restrict public buckets');
    expect(evaluate(makeState(bucket)).findings.some((f) => f.id === 's3:public-bucket:guarded')).toBe(
      false,
    );
  });

  it('treats a public ACL as exposure only while Ignore public ACLs is off', () => {
    const exposed = makeBucket({
      name: 'acl-bucket',
      publicAclRead: true,
      blockPublicAccess: BPA_ALL_OFF,
    });
    expect(evaluatePublicAccess(exposed).publicRead).toBe(true);

    const ignored = makeBucket({
      name: 'acl-bucket',
      publicAclRead: true,
      blockPublicAccess: { ...BPA_ALL_OFF, ignorePublicAcls: true },
    });
    expect(evaluatePublicAccess(ignored).publicRead).toBe(false);
    expect(evaluatePublicAccess(ignored).trace.outcome).toBe('deny');
  });

  it('lets an explicit Deny override the public Allow', () => {
    const bucket = makeBucket({
      name: 'denied',
      blockPublicAccess: BPA_ALL_OFF,
      policy: [
        makePublicReadStatement(),
        makePublicReadStatement({
          id: 'stmt-deny',
          sid: 'DenyEverything',
          effect: 'Deny',
          actions: ['s3:GetObject', 's3:PutObject', 's3:DeleteObject'],
        }),
      ],
    });

    const access = evaluatePublicAccess(bucket);

    expect(access.publicRead).toBe(false);
    expect(access.decisiveStatementId).toBe('stmt-deny');
    expect(access.trace.steps.some((step) => step.verdict === 'deny')).toBe(true);
  });

  it('ignores a public Grant that only allows ListBucket', () => {
    const bucket = makeBucket({
      name: 'list-only',
      blockPublicAccess: BPA_ALL_OFF,
      policy: [makePublicReadStatement({ actions: ['s3:ListBucket'], resource: 'bucket' })],
    });

    expect(evaluatePublicAccess(bucket).publicRead).toBe(false);
  });

  it('counts genuinely public buckets in the metric', () => {
    const state = makeState(
      makeBucket({ name: 'one', blockPublicAccess: BPA_ALL_OFF, policy: [makePublicReadStatement()] }),
      makeBucket({ id: 'b2', name: 'two', blockPublicAccess: BPA_ALL_ON }),
    );

    expect(metricById(evaluate(state), 's3:security:public-buckets')?.value).toBe('1');
  });
});

describe('evaluate · durability and cost findings', () => {
  it('flags deletes that cannot be recovered when versioning is off', () => {
    const unsafe = evaluate(
      makeState(makeBucket({ name: 'deleted-bucket', versioning: 'off', deletesLast30Days: 12 })),
    );
    expect(findingById(unsafe, 's3:versioning-off:deleted-bucket')?.severity).toBe('high');

    const safe = evaluate(
      makeState(makeBucket({ name: 'deleted-bucket', versioning: 'enabled', deletesLast30Days: 12 })),
    );
    expect(safe.findings.some((finding) => finding.id === 's3:versioning-off:deleted-bucket')).toBe(
      false,
    );
  });

  it('flags a growing bucket with no lifecycle rule and clears it once a rule expires objects', () => {
    const bucket = makeBucket({
      name: 'growing',
      growthGbPerMonth: 40,
      objects: [makeObject({ key: 'a.log', sizeBytes: 1024 ** 3 })],
    });

    expect(findingById(evaluate(makeState(bucket)), 's3:no-lifecycle:growing')?.severity).toBe(
      'medium',
    );

    const withRule = makeState({
      ...bucket,
      lifecycleRules: [makeLifecycleRule({ expirationDays: 90 })],
    });
    expect(
      evaluate(withRule).findings.some((finding) => finding.id === 's3:no-lifecycle:growing'),
    ).toBe(false);
  });

  it('flags archive storage that is read often and quotes the retrieval charge', () => {
    const hot = makeBucket({
      name: 'cold-but-hot',
      objects: [
        makeObject({
          key: 'archive.bin',
          sizeBytes: 1024 ** 3,
          storageClass: 'DEEP_ARCHIVE',
          ageDays: 400,
          monthlyReads: 5000,
        }),
      ],
    });

    const finding = findingById(evaluate(makeState(hot)), 's3:archive-hot-reads:cold-but-hot');

    expect(finding?.severity).toBe('medium');
    expect(finding?.detail).toContain('retrieval');
    expect(finding?.evidence?.some((item) => item.label === 'Monthly reads')).toBe(true);

    const cold = makeBucket({
      name: 'cold-but-hot',
      objects: [
        makeObject({
          key: 'archive.bin',
          sizeBytes: 1024 ** 3,
          storageClass: 'DEEP_ARCHIVE',
          ageDays: 400,
          monthlyReads: 2,
        }),
      ],
    });
    expect(
      evaluate(makeState(cold)).findings.some(
        (item) => item.id === 's3:archive-hot-reads:cold-but-hot',
      ),
    ).toBe(false);
  });

  it('flags the minimum-duration charge for objects deleted before the minimum', () => {
    const state = makeState(
      makeBucket({
        name: 'early-delete',
        objects: [
          makeObject({
            key: 'young.bin',
            sizeBytes: 1024 ** 3,
            storageClass: 'STANDARD_IA',
            ageDays: 5,
          }),
        ],
      }),
    );

    const finding = findingById(evaluate(state), 's3:ia-minimum-duration:early-delete');

    expect(finding?.severity).toBe('low');
    expect(finding?.detail).toContain('30 days');
    expect(finding?.evidence?.some((item) => item.label === 'Billed minimum')).toBe(true);
  });

  it('flags objects smaller than 128 KB in an infrequent-access class', () => {
    const state = makeState(
      makeBucket({
        name: 'tiny',
        objects: [
          makeObject({ key: 'manifest.json', sizeBytes: 65_536, storageClass: 'STANDARD_IA', ageDays: 40 }),
          makeObject({ key: 'big.bin', sizeBytes: 4 * 1024 ** 2, storageClass: 'STANDARD_IA', ageDays: 40 }),
        ],
      }),
    );

    const finding = findingById(evaluate(state), 's3:ia-small-object:tiny');

    expect(finding).toBeDefined();
    expect(finding?.evidence?.some((item) => item.value === '64.0 KiB')).toBe(true);
    expect(finding?.detail).toContain('128 KB');
  });
});

describe('evaluate · security findings', () => {
  it('flags a bucket with default encryption turned off', () => {
    const unencrypted = evaluate(
      makeState(makeBucket({ name: 'plain', defaultEncryption: 'none', objects: [makeObject({ key: 'a' })] })),
    );
    expect(findingById(unencrypted, 's3:encryption-off:plain')?.severity).toBe('high');

    const encrypted = evaluate(
      makeState(makeBucket({ name: 'plain', defaultEncryption: 'SSE-S3', objects: [makeObject({ key: 'a' })] })),
    );
    expect(encrypted.findings.some((finding) => finding.id === 's3:encryption-off:plain')).toBe(
      false,
    );
  });

  it('flags MFA delete as missing once versioning is on', () => {
    const state = makeState(
      makeBucket({ name: 'versioned', versioning: 'enabled', mfaDelete: false }),
    );

    expect(findingById(evaluate(state), 's3:mfa-delete-off:versioned')?.severity).toBe('medium');

    const withMfa = makeState(
      makeBucket({ name: 'versioned', versioning: 'enabled', mfaDelete: true }),
    );
    expect(
      evaluate(withMfa).findings.some((finding) => finding.id === 's3:mfa-delete-off:versioned'),
    ).toBe(false);
  });

  it('flags a lifecycle rule that state no longer validates', () => {
    const state = makeState(
      makeBucket({
        name: 'bad-rules',
        lifecycleRules: [
          makeLifecycleRule({
            id: 'rule-bad',
            transitions: [{ id: 'tr-1', afterDays: 3, storageClass: 'GLACIER_FLEXIBLE_RETRIEVAL' }],
          }),
        ],
      }),
    );

    const finding = findingById(evaluate(state), 's3:invalid-lifecycle:bad-rules');

    expect(finding).toBeDefined();
    expect(finding?.detail).toContain('90 days');
  });

  it('confirms good posture instead of staying silent', () => {
    const state = makeState(
      makeBucket({
        name: 'good-bucket',
        versioning: 'enabled',
        mfaDelete: true,
        defaultEncryption: 'SSE-S3',
        growthGbPerMonth: 10,
        lifecycleRules: [makeLifecycleRule({ expirationDays: 120 })],
        objects: [makeObject({ key: 'a.bin' })],
      }),
    );

    const result = evaluate(state);

    expect(findingById(result, 's3:encryption-on:good-bucket')?.severity).toBe('good');
    expect(findingById(result, 's3:lifecycle-covered:good-bucket')?.severity).toBe('good');
    expect(result.headline).toContain('bucket');
  });
});
