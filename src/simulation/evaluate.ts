/**
 * Shared report helpers: ordering, de-duplication, scoring and the metric/form
 * builders every simulator uses.
 *
 * Public API:
 *  - `SEVERITY_ORDER`, `severityRank(severity)`
 *  - `dedupeFindings(findings)` / `sortFindings(findings)`
 *  - `summarise(findings)` → `{ critical, high, medium, low, info, good }`
 *  - `scoreFromFindings(findings)` → 0–100 posture score (formula below)
 *  - `postureLabel(score)` → `'strong' | 'fair' | 'weak' | 'critical'`
 *  - `createResult({ headline, findings, metrics })` → `SimulationResult` with
 *    `evaluatedAt` stamped here, so `evaluate(state)` stays a pure function
 *  - `createMetric` / `countMetric` / `percentMetric` / `usdMetric` / `bytesMetric`
 *
 * ## Scoring formula
 *
 * The score starts at 100 and loses points per **unique** finding:
 *
 *   critical −25   high −12   medium −6   low −2   info −0
 *
 * Verified-good findings add 3 points each, capped at +12, because a design with
 * many things right should not be pushed past a clean 100 — and a clean design
 * with one critical problem should not be rescued by good findings. The result
 * is rounded and clamped to 0–100, so no combination of findings can produce an
 * out-of-range score. A report with no findings scores 100.
 */
import { formatBytes, formatCount, formatPercent, formatUsd } from '@lib/format';
import type { Finding, Metric, Severity, SimulationResult } from './types';

/** Most urgent first; `good` is a verified-correct finding, so it sorts last. */
export const SEVERITY_ORDER: readonly Severity[] = [
  'critical',
  'high',
  'medium',
  'low',
  'info',
  'good',
];

const SEVERITY_WEIGHT: Readonly<Record<Severity, number>> = {
  critical: -25,
  high: -12,
  medium: -6,
  low: -2,
  info: 0,
  good: 0,
};

const GOOD_BONUS_PER_FINDING = 3;
const GOOD_BONUS_CAP = 12;

/** 0 for `critical` … 5 for `good`. Unknown severities sort last. */
export function severityRank(severity: Severity): number {
  const index = SEVERITY_ORDER.indexOf(severity);
  return index === -1 ? SEVERITY_ORDER.length : index;
}

/**
 * One finding per id. When the same id arrives twice the more severe copy is
 * kept; at equal severity the first one wins, so the report never depends on
 * sort order.
 */
export function dedupeFindings(findings: readonly Finding[]): Finding[] {
  const byId = new Map<string, { finding: Finding; order: number }>();
  findings.forEach((finding, order) => {
    const existing = byId.get(finding.id);
    if (!existing) {
      byId.set(finding.id, { finding, order });
      return;
    }
    if (severityRank(finding.severity) < severityRank(existing.finding.severity)) {
      byId.set(finding.id, { finding, order: existing.order });
    }
  });
  return [...byId.values()].sort((a, b) => a.order - b.order).map((entry) => entry.finding);
}

/** De-duplicate, then order most urgent first. Stable for equal severities. */
export function sortFindings(findings: readonly Finding[]): Finding[] {
  return dedupeFindings(findings).sort(
    (a, b) => severityRank(a.severity) - severityRank(b.severity),
  );
}

export interface FindingSummary {
  readonly critical: number;
  readonly high: number;
  readonly medium: number;
  readonly low: number;
  readonly info: number;
  readonly good: number;
}

/** Counts per severity, counting each finding id once. */
export function summarise(findings: readonly Finding[]): FindingSummary {
  const summary = { critical: 0, high: 0, medium: 0, low: 0, info: 0, good: 0 };
  for (const finding of dedupeFindings(findings)) {
    summary[finding.severity] += 1;
  }
  return summary;
}

/**
 * 0–100 posture score. Severity-weighted, with a capped credit for verified-good
 * findings; see the formula in the module header.
 */
export function scoreFromFindings(findings: readonly Finding[]): number {
  const unique = dedupeFindings(findings);
  let score = 100;
  let goodCount = 0;

  for (const finding of unique) {
    if (finding.severity === 'good') {
      goodCount += 1;
      continue;
    }
    score += SEVERITY_WEIGHT[finding.severity];
  }

  score += Math.min(GOOD_BONUS_CAP, goodCount * GOOD_BONUS_PER_FINDING);
  return Math.max(0, Math.min(100, Math.round(score)));
}

export type PostureLabel = 'strong' | 'fair' | 'weak' | 'critical';

/** Buckets a score for the headline sentence. */
export function postureLabel(score: number): PostureLabel {
  if (score >= 90) return 'strong';
  if (score >= 70) return 'fair';
  if (score >= 40) return 'weak';
  return 'critical';
}

export interface CreateResultInput {
  readonly headline: string;
  readonly findings: readonly Finding[];
  readonly metrics: readonly Metric[];
}

/** One finding per id, keeping the first, so a metric is never rendered twice. */
function dedupeMetrics(metrics: readonly Metric[]): Metric[] {
  const seen = new Set<string>();
  const result: Metric[] = [];
  for (const metric of metrics) {
    if (seen.has(metric.id)) continue;
    seen.add(metric.id);
    result.push(metric);
  }
  return result;
}

/**
 * Build the `SimulationResult` every simulator returns. Sorting, de-duplication
 * and the timestamp live here so `evaluate` stays pure and deterministic.
 */
export function createResult(input: CreateResultInput): SimulationResult {
  return {
    headline: input.headline,
    findings: sortFindings(input.findings),
    metrics: dedupeMetrics(input.metrics),
    evaluatedAt: new Date().toISOString(),
  };
}

/** A metric with the caller's own formatted value. */
export function createMetric(id: string, label: string, value: string, hint?: string): Metric {
  return hint === undefined ? { id, label, value } : { id, label, value, hint };
}

/** Whole-number metric formatted with `formatCount` (`12,345`). */
export function countMetric(id: string, label: string, count: number, hint?: string): Metric {
  return createMetric(id, label, formatCount(count), hint);
}

/** Ratio metric formatted with `formatPercent` (`0.75` → `75%`, `NaN` → `—`). */
export function percentMetric(
  id: string,
  label: string,
  ratio: number,
  hint?: string,
  fractionDigits = 0,
): Metric {
  return createMetric(id, label, formatPercent(ratio, fractionDigits), hint);
}

/** Money metric in USD, always two decimals. */
export function usdMetric(id: string, label: string, amount: number, hint?: string): Metric {
  return createMetric(id, label, formatUsd(amount), hint);
}

/** Storage metric in binary units. */
export function bytesMetric(id: string, label: string, bytes: number, hint?: string): Metric {
  return createMetric(id, label, formatBytes(bytes), hint);
}
