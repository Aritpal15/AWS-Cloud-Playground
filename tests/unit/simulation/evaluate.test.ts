import { describe, expect, it } from 'vitest';
import {
  bytesMetric,
  countMetric,
  createMetric,
  createResult,
  dedupeFindings,
  percentMetric,
  postureLabel,
  scoreFromFindings,
  severityRank,
  sortFindings,
  summarise,
  usdMetric,
  type CreateResultInput,
} from '@simulation/evaluate';
import type { Finding, Metric, Severity } from '@simulation/types';

function finding(id: string, severity: Severity, extra: Partial<Finding> = {}): Finding {
  return {
    id,
    area: 'security',
    severity,
    title: `Finding ${id}`,
    detail: 'Detail for the finding',
    ...extra,
  };
}

const sample: readonly Finding[] = [
  finding('a:medium', 'medium'),
  finding('b:critical', 'critical'),
  finding('c:good', 'good'),
  finding('d:low', 'low'),
  finding('e:high', 'high'),
  finding('f:info', 'info'),
];

describe('severityRank', () => {
  it('orders severities from most to least urgent, with good last', () => {
    expect(severityRank('critical')).toBe(0);
    expect(severityRank('high')).toBe(1);
    expect(severityRank('medium')).toBe(2);
    expect(severityRank('low')).toBe(3);
    expect(severityRank('info')).toBe(4);
    expect(severityRank('good')).toBe(5);
  });
});

describe('dedupeFindings', () => {
  it('keeps one finding per id and keeps the most severe', () => {
    const deduped = dedupeFindings([
      finding('dup', 'low'),
      finding('dup', 'critical'),
      finding('other', 'medium'),
    ]);
    expect(deduped).toHaveLength(2);
    expect(deduped[0]?.severity).toBe('critical');
  });

  it('keeps the first of two findings at the same severity', () => {
    const deduped = dedupeFindings([
      finding('dup', 'high', { title: 'First' }),
      finding('dup', 'high', { title: 'Second' }),
    ]);
    expect(deduped).toHaveLength(1);
    expect(deduped[0]?.title).toBe('First');
  });

  it('leaves an already-unique list alone and does not mutate the input', () => {
    const input = [finding('x', 'low')];
    const deduped = dedupeFindings(input);
    expect(deduped).toHaveLength(1);
    expect(input).toHaveLength(1);
  });
});

describe('sortFindings', () => {
  it('sorts by severity and removes duplicates', () => {
    const sorted = sortFindings([...sample, finding('b:critical', 'low')]);
    expect(sorted.map((entry) => entry.severity)).toEqual([
      'critical',
      'high',
      'medium',
      'low',
      'info',
      'good',
    ]);
    expect(sorted[0]?.id).toBe('b:critical');
  });

  it('is stable for equal severities', () => {
    const sorted = sortFindings([finding('first', 'medium'), finding('second', 'medium')]);
    expect(sorted.map((entry) => entry.id)).toEqual(['first', 'second']);
  });
});

describe('summarise', () => {
  it('counts every severity', () => {
    expect(summarise(sample)).toEqual({
      critical: 1,
      high: 1,
      medium: 1,
      low: 1,
      info: 1,
      good: 1,
    });
  });

  it('returns zeroes for an empty report', () => {
    expect(summarise([])).toEqual({
      critical: 0,
      high: 0,
      medium: 0,
      low: 0,
      info: 0,
      good: 0,
    });
  });

  it('counts unique findings once', () => {
    expect(summarise([finding('dup', 'high'), finding('dup', 'critical')]).critical).toBe(1);
    expect(summarise([finding('dup', 'high'), finding('dup', 'critical')]).high).toBe(0);
  });
});

describe('scoreFromFindings', () => {
  it('scores an empty, clean report at 100', () => {
    expect(scoreFromFindings([])).toBe(100);
  });

  it('applies the documented severity weights', () => {
    expect(scoreFromFindings([finding('c', 'critical')])).toBe(75);
    expect(scoreFromFindings([finding('c', 'critical'), finding('h', 'high')])).toBe(63);
    expect(scoreFromFindings([finding('m', 'medium')])).toBe(94);
    expect(scoreFromFindings([finding('l', 'low')])).toBe(98);
    expect(scoreFromFindings([finding('i', 'info')])).toBe(100);
  });

  it('rewards verified-good findings, capped', () => {
    expect(scoreFromFindings([finding('l', 'low'), finding('g', 'good')])).toBe(100);
    expect(scoreFromFindings([finding('m', 'medium'), finding('g', 'good')])).toBe(97);
    const manyGood = Array.from({ length: 10 }, (_, index) => finding(`g${index}`, 'good'));
    expect(scoreFromFindings(manyGood)).toBe(100);
  });

  it('never leaves the 0-100 range', () => {
    const many = Array.from({ length: 12 }, (_, index) => finding(`c${index}`, 'critical'));
    expect(scoreFromFindings(many)).toBe(0);
  });

  it('counts duplicate ids once', () => {
    expect(scoreFromFindings([finding('dup', 'critical'), finding('dup', 'critical')])).toBe(75);
  });
});

describe('postureLabel', () => {
  it('maps a score to a label the headline can use', () => {
    expect(postureLabel(100)).toBe('strong');
    expect(postureLabel(90)).toBe('strong');
    expect(postureLabel(89)).toBe('fair');
    expect(postureLabel(70)).toBe('fair');
    expect(postureLabel(69)).toBe('weak');
    expect(postureLabel(40)).toBe('weak');
    expect(postureLabel(39)).toBe('critical');
    expect(postureLabel(0)).toBe('critical');
  });
});

describe('createResult', () => {
  const input: CreateResultInput = {
    headline: 'Two buckets are public',
    findings: [finding('a', 'low'), finding('b', 'critical'), finding('b', 'critical')],
    metrics: [
      createMetric('buckets', 'Buckets', '4'),
      createMetric('buckets', 'Buckets', '4'),
      createMetric('public', 'Public', '2'),
    ],
  };

  it('sorts, dedupes and stamps the evaluation time', () => {
    const result = createResult(input);
    expect(result.headline).toBe('Two buckets are public');
    expect(result.findings.map((entry) => entry.id)).toEqual(['b', 'a']);
    expect(result.metrics.map((metric) => metric.id)).toEqual(['buckets', 'public']);
    expect(Number.isNaN(Date.parse(result.evaluatedAt))).toBe(false);
    expect(new Date(result.evaluatedAt).toISOString()).toBe(result.evaluatedAt);
  });

  it('does not mutate the caller’s arrays', () => {
    createResult(input);
    expect(input.findings).toHaveLength(3);
    expect(input.metrics).toHaveLength(3);
  });

  it('returns readonly arrays that the workspace can render directly', () => {
    const result = createResult({ headline: 'Clean', findings: [], metrics: [] });
    expect(result.findings).toEqual([]);
    expect(result.metrics).toEqual([]);
  });
});

describe('metric helpers', () => {
  it('formats counts, percentages, money and bytes with the shared helpers', () => {
    expect(countMetric('buckets', 'Buckets', 12_345)).toEqual({
      id: 'buckets',
      label: 'Buckets',
      value: '12,345',
    });
    expect(percentMetric('reach', 'Reachable', 0.75).value).toBe('75%');
    expect(usdMetric('cost', 'Monthly cost', 12.5).value).toBe('$12.50');
    expect(bytesMetric('size', 'Stored', 1024).value).toBe('1.0 KiB');
  });

  it('keeps the optional hint only when it is given', () => {
    const metric: Metric = createMetric('id', 'Label', 'value', 'Hint');
    expect(metric).toEqual({ id: 'id', label: 'Label', value: 'value', hint: 'Hint' });
    expect(createMetric('id', 'Label', 'value').hint).toBeUndefined();
  });

  it('handles a non-finite ratio without printing NaN', () => {
    expect(percentMetric('r', 'Ratio', Number.NaN).value).toBe('—');
  });
});
