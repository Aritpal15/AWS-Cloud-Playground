import { describe, expect, it } from 'vitest';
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
} from '@modules/labs/simulators/s3/operations';
import { visibleObjects } from '@modules/labs/simulators/s3/domain';
import {
  BPA_ALL_OFF,
  makeBucket,
  makeLifecycleRule,
  makeObject,
  makePublicReadStatement,
  makeState,
} from './fixtures';

const FIVE_TIB = 5 * 1024 ** 4;

describe('createBucket', () => {
  it('adds a bucket that is private, versioned-off and encrypted with SSE-S3 by default', () => {
    const outcome = createBucket(makeState(), { name: '  analytics-raw  ' });

    expect(outcome.status).toBe('applied');
    expect(outcome.label).toBe('Created bucket');
    expect(outcome.state.buckets).toHaveLength(1);

    const created = outcome.state.buckets[0];
    expect(created.name).toBe('analytics-raw');
    expect(created.versioning).toBe('off');
    expect(created.defaultEncryption).toBe('SSE-S3');
    expect(created.blockPublicAccess.restrictPublicBuckets).toBe(true);
    expect(created.objects).toHaveLength(0);
    expect(outcome.detail).toContain('Block Public Access');
  });

  it.each([
    ['an upper-case name', 'Media-Origin', 'lowercase'],
    ['a two-character name', 'ab', 'between 3 and 63 characters'],
    ['a name with an underscore', 'my_bucket', 'lowercase letters'],
    ['a name formatted as an IP address', '192.168.0.1', 'IP address'],
    ['a name with two dots in a row', 'media..origin', 'two dots'],
  ])('rejects %s with the exact failing rule', (_label, name, reason) => {
    const outcome = createBucket(makeState(), { name });

    expect(outcome.status).toBe('rejected');
    expect(outcome.label).toBe('Create bucket');
    expect(outcome.detail).toContain(reason);
    expect(outcome.state.buckets).toHaveLength(0);
    expect(outcome.trace?.outcome).toBe('deny');
    expect(outcome.trace?.steps.some((step) => step.verdict === 'deny')).toBe(true);
  });

  it('rejects a duplicate bucket name because S3 names are globally unique', () => {
    const state = makeState(makeBucket({ name: 'media-origin' }));
    const outcome = createBucket(state, { name: 'media-origin' });

    expect(outcome.status).toBe('rejected');
    expect(outcome.detail).toContain('already exists');
    expect(outcome.detail).toContain('globally unique');
    expect(outcome.state).toBe(state);
  });
});

describe('deleteBucket', () => {
  it('explains that a bucket must be emptied before it can be deleted', () => {
    const state = makeState(
      makeBucket({
        objects: [
          makeObject({ key: 'a.jpg', sizeBytes: 10, versionId: 'v1' }),
          makeObject({ key: 'a.jpg', sizeBytes: 10, versionId: 'v2' }),
          makeObject({ key: 'b.jpg', versionId: 'v3', isDeleteMarker: true, sizeBytes: 0 }),
        ],
      }),
    );

    const outcome = deleteBucket(state, 'bucket-fixture');

    expect(outcome.status).toBe('rejected');
    expect(outcome.detail).toContain('3 object versions');
    expect(outcome.detail).toContain('including delete markers');
    expect(outcome.trace?.steps.at(-1)?.verdict).toBe('deny');
    expect(outcome.state).toBe(state);
  });

  it('deletes an empty bucket', () => {
    const outcome = deleteBucket(makeState(makeBucket()), 'bucket-fixture');

    expect(outcome.status).toBe('applied');
    expect(outcome.label).toBe('Deleted bucket');
    expect(outcome.state.buckets).toHaveLength(0);
  });

  it('rejects an unknown bucket', () => {
    const outcome = deleteBucket(makeState(), 'does-not-exist');

    expect(outcome.status).toBe('rejected');
    expect(outcome.detail).toContain('not found');
  });
});

describe('uploadObject', () => {
  it('replaces the object when versioning is off and there is no previous version', () => {
    const state = makeState(makeBucket({ versioning: 'off' }));
    const first = uploadObject(state, 'bucket-fixture', {
      key: 'renders/a.jpg',
      sizeBytes: 10,
      storageClass: 'STANDARD',
    });
    expect(first.status).toBe('applied');

    const second = uploadObject(first.state, 'bucket-fixture', {
      key: 'renders/a.jpg',
      sizeBytes: 20,
      storageClass: 'STANDARD_IA',
    });

    const bucket = second.state.buckets[0];
    expect(bucket.objects).toHaveLength(1);
    expect(bucket.objects[0].versionId).toBe('null');
    expect(bucket.objects[0].sizeBytes).toBe(20);
    expect(second.detail).toContain('Versioning is off');
  });

  it('keeps the previous version when versioning is enabled', () => {
    const state = makeState(makeBucket({ versioning: 'enabled' }));
    const first = uploadObject(state, 'bucket-fixture', {
      key: 'renders/a.jpg',
      sizeBytes: 10,
      storageClass: 'STANDARD',
    });
    const second = uploadObject(first.state, 'bucket-fixture', {
      key: 'renders/a.jpg',
      sizeBytes: 20,
      storageClass: 'STANDARD',
    });

    const bucket = second.state.buckets[0];
    expect(bucket.objects).toHaveLength(2);
    expect(bucket.objects[0].versionId).not.toBe(bucket.objects[1].versionId);
    expect(bucket.objects.every((object) => object.versionId !== 'null')).toBe(true);
    expect(visibleObjects(bucket)).toHaveLength(1);
    expect(second.detail).toContain('previous version');
  });

  it('replaces only the null version when versioning is suspended', () => {
    const state = makeState(
      makeBucket({
        versioning: 'suspended',
        objects: [makeObject({ key: 'a.jpg', versionId: 'old-version', sizeBytes: 5 })],
      }),
    );

    const outcome = uploadObject(state, 'bucket-fixture', {
      key: 'a.jpg',
      sizeBytes: 42,
      storageClass: 'STANDARD',
    });

    const bucket = outcome.state.buckets[0];
    expect(bucket.objects).toHaveLength(2);
    expect(bucket.objects.some((object) => object.versionId === 'old-version')).toBe(true);
    expect(bucket.objects.find((object) => object.versionId === 'null')?.sizeBytes).toBe(42);
    expect(outcome.detail).toContain('suspended');
  });

  it.each([
    ['an empty key', { key: '   ' }],
    ['a key with a leading slash', { key: '/renders/a.jpg' }],
    ['a key longer than 1024 bytes', { key: 'a'.repeat(1025) }],
    ['a negative size', { sizeBytes: -1 }],
    ['a size above the 5 TiB object limit', { sizeBytes: FIVE_TIB + 1 }],
  ])('rejects %s', (_label, patch) => {
    const state = makeState(makeBucket());
    const outcome = uploadObject(state, 'bucket-fixture', {
      key: 'renders/a.jpg',
      sizeBytes: 1024,
      storageClass: 'STANDARD',
      ...patch,
    });

    expect(outcome.status).toBe('rejected');
    expect(outcome.state).toBe(state);
  });

  it('rejects an unknown bucket', () => {
    const outcome = uploadObject(makeState(), 'nope', {
      key: 'a.jpg',
      sizeBytes: 1024,
      storageClass: 'STANDARD',
    });

    expect(outcome.status).toBe('rejected');
    expect(outcome.detail).toContain('not found');
  });
});

describe('deleteObject', () => {
  it('permanently removes the object when versioning is off', () => {
    const state = makeState(
      makeBucket({ versioning: 'off', objects: [makeObject({ key: 'a.jpg' })] }),
    );

    const outcome = deleteObject(state, 'bucket-fixture', 'a.jpg');
    const bucket = outcome.state.buckets[0];

    expect(outcome.status).toBe('applied');
    expect(outcome.label).toBe('Deleted object');
    expect(bucket.objects).toHaveLength(0);
    expect(outcome.detail).toContain('no previous version');
    expect(bucket.deletesLast30Days).toBe(1);
  });

  it('adds a delete marker and keeps the previous version when versioning is enabled', () => {
    const state = makeState(
      makeBucket({ versioning: 'enabled', objects: [makeObject({ key: 'a.jpg' })] }),
    );

    const outcome = deleteObject(state, 'bucket-fixture', 'a.jpg');
    const bucket = outcome.state.buckets[0];

    expect(outcome.label).toBe('Added delete marker');
    expect(bucket.objects).toHaveLength(2);
    expect(visibleObjects(bucket)).toHaveLength(0);
    expect(bucket.objects.at(-1)!.isDeleteMarker).toBe(true);
    expect(outcome.detail).toContain('previous versions are retained');
  });

  it('adds a delete marker while suspended and keeps every existing version', () => {
    const state = makeState(
      makeBucket({
        versioning: 'suspended',
        objects: [
          makeObject({ key: 'a.jpg', versionId: 'v1' }),
          makeObject({ key: 'a.jpg', versionId: 'v2' }),
        ],
      }),
    );

    const outcome = deleteObject(state, 'bucket-fixture', 'a.jpg');
    const bucket = outcome.state.buckets[0];

    expect(bucket.objects).toHaveLength(3);
    expect(bucket.objects.filter((object) => !object.isDeleteMarker)).toHaveLength(2);
    expect(outcome.detail).toContain('suspended');
  });

  it('rejects a key that has no visible object', () => {
    const state = makeState(
      makeBucket({
        versioning: 'enabled',
        objects: [makeObject({ key: 'a.jpg', isDeleteMarker: true, sizeBytes: 0 })],
      }),
    );

    const outcome = deleteObject(state, 'bucket-fixture', 'a.jpg');

    expect(outcome.status).toBe('rejected');
    expect(outcome.detail).toContain('no visible object');
  });
});

describe('permanentlyDeleteVersion', () => {
  it('removes a delete marker and restores the previous version', () => {
    const state = makeState(
      makeBucket({
        versioning: 'enabled',
        objects: [
          makeObject({ key: 'a.jpg', versionId: 'v1', sizeBytes: 100 }),
          makeObject({ key: 'a.jpg', versionId: 'v2', isDeleteMarker: true, sizeBytes: 0 }),
        ],
      }),
    );

    const outcome = permanentlyDeleteVersion(state, 'bucket-fixture', {
      key: 'a.jpg',
      versionId: 'v2',
    });
    const bucket = outcome.state.buckets[0];

    expect(outcome.status).toBe('applied');
    expect(outcome.label).toBe('Removed delete marker');
    expect(bucket.objects).toHaveLength(1);
    expect(visibleObjects(bucket)).toHaveLength(1);
    expect(outcome.detail).toContain('restored');
  });

  it('rejects when versioning is off because there are no versions to delete', () => {
    const state = makeState(
      makeBucket({ versioning: 'off', objects: [makeObject({ key: 'a.jpg' })] }),
    );

    const outcome = permanentlyDeleteVersion(state, 'bucket-fixture', {
      key: 'a.jpg',
      versionId: 'null',
    });

    expect(outcome.status).toBe('rejected');
    expect(outcome.detail).toContain('Versioning is off');
  });

  it('rejects an unknown version id', () => {
    const state = makeState(
      makeBucket({ versioning: 'enabled', objects: [makeObject({ key: 'a.jpg' })] }),
    );

    const outcome = permanentlyDeleteVersion(state, 'bucket-fixture', {
      key: 'a.jpg',
      versionId: 'missing',
    });

    expect(outcome.status).toBe('rejected');
    expect(outcome.detail).toContain('not found');
  });
});

describe('setVersioning', () => {
  it('enables versioning and stops versioning ever being disabled again', () => {
    const enabled = setVersioning(makeState(makeBucket({ versioning: 'off' })), 'bucket-fixture', 'enabled');
    expect(enabled.status).toBe('applied');
    expect(enabled.state.buckets[0].versioning).toBe('enabled');

    const disabled = setVersioning(enabled.state, 'bucket-fixture', 'off');
    expect(disabled.status).toBe('rejected');
    expect(disabled.detail).toContain('cannot be disabled');
    expect(disabled.state).toBe(enabled.state);
  });

  it('rejects suspending versioning that was never enabled', () => {
    const outcome = setVersioning(
      makeState(makeBucket({ versioning: 'off' })),
      'bucket-fixture',
      'suspended',
    );

    expect(outcome.status).toBe('rejected');
    expect(outcome.detail).toContain('Enable versioning first');
  });

  it('suspends versioning while keeping every stored version', () => {
    const state = makeState(
      makeBucket({
        versioning: 'enabled',
        objects: [
          makeObject({ key: 'a.jpg', versionId: 'v1' }),
          makeObject({ key: 'a.jpg', versionId: 'v2' }),
        ],
      }),
    );

    const outcome = setVersioning(state, 'bucket-fixture', 'suspended');

    expect(outcome.status).toBe('applied');
    expect(outcome.state.buckets[0].versioning).toBe('suspended');
    expect(outcome.state.buckets[0].objects).toHaveLength(2);
    expect(outcome.detail).toContain('existing versions are retained');
  });

  it('rejects suspending versioning while MFA delete is on', () => {
    const state = makeState(makeBucket({ versioning: 'enabled', mfaDelete: true }));

    const outcome = setVersioning(state, 'bucket-fixture', 'suspended');

    expect(outcome.status).toBe('rejected');
    expect(outcome.detail).toContain('MFA delete');
  });
});

describe('setMfaDelete', () => {
  it('requires versioning to be enabled', () => {
    const off = setMfaDelete(makeState(makeBucket({ versioning: 'off' })), 'bucket-fixture', true);
    expect(off.status).toBe('rejected');
    expect(off.detail).toContain('Enable versioning');

    const on = setMfaDelete(
      makeState(makeBucket({ versioning: 'enabled' })),
      'bucket-fixture',
      true,
    );
    expect(on.status).toBe('applied');
    expect(on.state.buckets[0].mfaDelete).toBe(true);
  });
});

describe('setDefaultEncryption', () => {
  it('switches an unencrypted bucket to SSE-S3 and back', () => {
    const state = makeState(makeBucket({ defaultEncryption: 'none' }));

    const encrypted = setDefaultEncryption(state, 'bucket-fixture', 'SSE-S3');
    expect(encrypted.status).toBe('applied');
    expect(encrypted.state.buckets[0].defaultEncryption).toBe('SSE-S3');
    expect(encrypted.detail).toContain('SSE-S3');

    const cleared = setDefaultEncryption(encrypted.state, 'bucket-fixture', 'none');
    expect(cleared.state.buckets[0].defaultEncryption).toBe('none');
  });
});

describe('setBlockPublicAccess', () => {
  it('applies a partial patch and reports which switches changed', () => {
    const state = makeState(makeBucket({ blockPublicAccess: BPA_ALL_OFF }));

    const outcome = setBlockPublicAccess(state, 'bucket-fixture', {
      restrictPublicBuckets: true,
    });

    expect(outcome.status).toBe('applied');
    expect(outcome.state.buckets[0].blockPublicAccess.restrictPublicBuckets).toBe(true);
    expect(outcome.state.buckets[0].blockPublicAccess.blockPublicAcls).toBe(false);
    expect(outcome.detail).toContain('Restrict public buckets');
  });
});

describe('addPolicyStatement', () => {
  it('adds a statement and warns when it makes the bucket publicly readable', () => {
    const state = makeState(makeBucket({ blockPublicAccess: BPA_ALL_OFF }));

    const outcome = addPolicyStatement(state, 'bucket-fixture', makePublicReadStatement());

    expect(outcome.status).toBe('applied');
    expect(outcome.state.buckets[0].policy).toHaveLength(1);
    expect(outcome.detail).toContain('publicly readable');
  });

  it('rejects a statement with no actions', () => {
    const state = makeState(makeBucket({ blockPublicAccess: BPA_ALL_OFF }));

    const outcome = addPolicyStatement(state, 'bucket-fixture', {
      ...makePublicReadStatement(),
      actions: [],
    });

    expect(outcome.status).toBe('rejected');
    expect(outcome.detail).toContain('at least one action');
    expect(outcome.state).toBe(state);
  });
});

describe('removePolicyStatement', () => {
  it('removes a statement by id', () => {
    const state = makeState(
      makeBucket({ policy: [makePublicReadStatement({ id: 'stmt-1' })] }),
    );

    const outcome = removePolicyStatement(state, 'bucket-fixture', 'stmt-1');

    expect(outcome.status).toBe('applied');
    expect(outcome.state.buckets[0].policy).toHaveLength(0);
  });

  it('rejects an unknown statement', () => {
    const outcome = removePolicyStatement(makeState(makeBucket()), 'bucket-fixture', 'stmt-1');

    expect(outcome.status).toBe('rejected');
    expect(outcome.detail).toContain('not found');
  });
});

describe('lifecycle rules', () => {
  it('adds a valid rule with a generated id', () => {
    const outcome = addLifecycleRule(makeState(makeBucket()), 'bucket-fixture', {
      name: 'Archive older objects',
      prefix: 'renders/',
      enabled: true,
      transitions: [{ id: 'tr-1', afterDays: 30, storageClass: 'STANDARD_IA' }],
      expirationDays: 365,
      noncurrentExpirationDays: 90,
    });

    expect(outcome.status).toBe('applied');
    expect(outcome.state.buckets[0].lifecycleRules).toHaveLength(1);
    expect(outcome.state.buckets[0].lifecycleRules[0].name).toBe('Archive older objects');
  });

  it('rejects a transition to Standard-IA earlier than 30 days', () => {
    const outcome = addLifecycleRule(makeState(makeBucket()), 'bucket-fixture', {
      name: 'Move too early',
      prefix: '',
      enabled: true,
      transitions: [{ id: 'tr-1', afterDays: 10, storageClass: 'STANDARD_IA' }],
      expirationDays: null,
      noncurrentExpirationDays: null,
    });

    expect(outcome.status).toBe('rejected');
    expect(outcome.detail).toContain('30 days');
    expect(outcome.trace?.steps.some((step) => step.verdict === 'deny')).toBe(true);
  });

  it('rejects an expiration that lands before the last transition', () => {
    const outcome = addLifecycleRule(makeState(makeBucket()), 'bucket-fixture', {
      name: 'Expire too early',
      prefix: '',
      enabled: true,
      transitions: [{ id: 'tr-1', afterDays: 90, storageClass: 'GLACIER_FLEXIBLE_RETRIEVAL' }],
      expirationDays: 30,
      noncurrentExpirationDays: null,
    });

    expect(outcome.status).toBe('rejected');
    expect(outcome.detail).toContain('after the last transition');
  });

  it('rejects a rule with no action at all', () => {
    const outcome = addLifecycleRule(makeState(makeBucket()), 'bucket-fixture', {
      name: 'Does nothing',
      prefix: '',
      enabled: true,
      transitions: [],
      expirationDays: null,
      noncurrentExpirationDays: null,
    });

    expect(outcome.status).toBe('rejected');
    expect(outcome.detail).toContain('at least one action');
  });

  it('toggles and removes a rule', () => {
    const state = makeState(makeBucket({ lifecycleRules: [makeLifecycleRule()] }));

    const disabled = setLifecycleRuleEnabled(state, 'bucket-fixture', 'rule-1', false);
    expect(disabled.status).toBe('applied');
    expect(disabled.state.buckets[0].lifecycleRules[0].enabled).toBe(false);

    const removed = removeLifecycleRule(disabled.state, 'bucket-fixture', 'rule-1');
    expect(removed.status).toBe('applied');
    expect(removed.state.buckets[0].lifecycleRules).toHaveLength(0);
  });
});
