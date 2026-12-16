import { describe, expect, it } from 'vitest';
import {
  formatBytes,
  formatCidr,
  formatCount,
  formatPercent,
  formatPortRange,
  formatRelative,
  formatUsd,
  pluralise,
  truncateMiddle,
} from '@lib/format';

describe('formatBytes', () => {
  it('returns 0 B for empty and invalid input', () => {
    expect(formatBytes(0)).toBe('0 B');
    expect(formatBytes(-5)).toBe('0 B');
    expect(formatBytes(Number.NaN)).toBe('0 B');
  });

  it('uses binary units the way S3 reports them', () => {
    expect(formatBytes(512)).toBe('512 B');
    expect(formatBytes(1024)).toBe('1.0 KiB');
    expect(formatBytes(1536)).toBe('1.5 KiB');
    expect(formatBytes(1024 ** 2)).toBe('1.0 MiB');
    expect(formatBytes(2.5 * 1024 ** 3)).toBe('2.5 GiB');
  });

  it('drops decimals once the magnitude is large enough to make them noise', () => {
    expect(formatBytes(150 * 1024 ** 2)).toBe('150 MiB');
  });
});

describe('formatUsd', () => {
  it('always shows two decimals, like an AWS bill', () => {
    expect(formatUsd(0)).toBe('$0.00');
    expect(formatUsd(1.5)).toBe('$1.50');
    expect(formatUsd(1234.567)).toBe('$1,234.57');
  });
});

describe('formatCount and percentage', () => {
  it('groups thousands', () => {
    expect(formatCount(1234567)).toBe('1,234,567');
  });

  it('handles a non-finite ratio without producing NaN', () => {
    expect(formatPercent(Number.NaN)).toBe('—');
    expect(formatPercent(2 / 3, 1)).toBe('66.7%');
    expect(formatPercent(1)).toBe('100%');
  });
});

describe('network formatting', () => {
  it('collapses full port ranges', () => {
    expect(formatPortRange(0, 65535)).toBe('all');
    expect(formatPortRange(443, 443)).toBe('443');
    expect(formatPortRange(80, 88)).toBe('80-88');
  });

  it('hides a /32 suffix but keeps other prefixes', () => {
    expect(formatCidr('10.0.1.5/32')).toBe('10.0.1.5');
    expect(formatCidr('10.0.0.0/16')).toBe('10.0.0.0/16');
  });
});

describe('formatRelative', () => {
  const now = Date.parse('2026-12-07T12:00:00Z');

  it('describes recent activity in human terms', () => {
    expect(formatRelative('2026-12-07T11:59:40Z', now)).toBe('just now');
    expect(formatRelative('2026-12-07T11:40:00Z', now)).toBe('20 min ago');
    expect(formatRelative('2026-12-07T08:00:00Z', now)).toBe('4 h ago');
    expect(formatRelative('2026-12-04T12:00:00Z', now)).toBe('3 days ago');
  });

  it('never prints Invalid Date', () => {
    expect(formatRelative('not-a-date', now)).toBe('—');
  });
});

describe('text helpers', () => {
  it('truncates in the middle so an ARN keeps both ends', () => {
    const arn = 'arn:aws:s3:::media-origin/2026/12/hero-image.jpg';
    const result = truncateMiddle(arn, 20);
    expect(result).toHaveLength(20);
    expect(result).toContain('…');
    expect(result.startsWith('arn:aws')).toBe(true);
  });

  it('pluralises by count', () => {
    expect(pluralise(1, 'bucket')).toBe('1 bucket');
    expect(pluralise(3, 'bucket')).toBe('3 buckets');
    expect(pluralise(2, 'entry', 'entries')).toBe('2 entries');
  });
});
