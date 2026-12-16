import { describe, expect, it } from 'vitest';
import { validateBucketName, validateResourceName, createId, slugify } from '@lib/ids';

describe('validateBucketName', () => {
  it('accepts names S3 accepts', () => {
    for (const name of ['media-origin', 'logs.archive.2026', 'a-b-c', 'bucket123']) {
      expect(validateBucketName(name)).toEqual({ ok: true });
    }
  });

  it('rejects names that are too short or too long', () => {
    expect(validateBucketName('ab')).toMatchObject({ ok: false });
    expect(validateBucketName('a'.repeat(64))).toMatchObject({ ok: false });
  });

  it('rejects uppercase, underscores and trailing hyphens', () => {
    for (const name of ['Media-Origin', 'media_origin', 'media-origin-', '-media']) {
      expect(validateBucketName(name)).toMatchObject({ ok: false });
    }
  });

  it('rejects consecutive dots and IP-address shaped names', () => {
    expect(validateBucketName('media..origin')).toMatchObject({
      ok: false,
      reason: expect.stringContaining('two dots'),
    });
    expect(validateBucketName('192.168.0.1')).toMatchObject({
      ok: false,
      reason: expect.stringContaining('IP address'),
    });
  });

  it('rejects reserved prefixes and suffixes', () => {
    expect(validateBucketName('xn--bucket')).toMatchObject({ ok: false });
    expect(validateBucketName('bucket-s3alias')).toMatchObject({ ok: false });
  });

  it('returns a reason a learner can act on', () => {
    const result = validateBucketName('Bad_Name');
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason.length).toBeGreaterThan(10);
  });
});

describe('validateResourceName', () => {
  it('requires something to name', () => {
    expect(validateResourceName('   ')).toMatchObject({ ok: false });
  });

  it('rejects over-long and control-character names', () => {
    expect(validateResourceName('x'.repeat(65))).toMatchObject({ ok: false });
    expect(validateResourceName('<script>')).toMatchObject({ ok: false });
  });

  it('accepts realistic tag names', () => {
    expect(validateResourceName('web-prod-01')).toEqual({ ok: true });
    expect(validateResourceName('Web Prod 01')).toEqual({ ok: true });
  });
});

describe('createId and slugify', () => {
  it('produces unique prefixed ids', () => {
    const ids = new Set(Array.from({ length: 50 }, () => createId('op')));
    expect(ids.size).toBe(50);
    expect([...ids][0]?.startsWith('op-')).toBe(true);
  });

  it('slugifies without leaving stray separators', () => {
    expect(slugify('Health check: timed out!')).toBe('health-check-timed-out');
    expect(slugify('  --Edge--  ')).toBe('edge');
  });
});
