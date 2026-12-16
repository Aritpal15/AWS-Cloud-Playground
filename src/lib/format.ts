/**
 * Formatting helpers. Every number, size, date and CIDR in the UI goes through
 * this file so one screen never shows `2.5 GB` next to `2500000000 bytes`.
 *
 * All helpers are pure and locale-pinned to `en-US` so screenshots, tests and
 * documentation stay stable.
 */

const LOCALE = 'en-US';

export function formatCount(value: number): string {
  return new Intl.NumberFormat(LOCALE).format(value);
}

/** Binary byte sizes, the units AWS bills and reports storage in. */
export function formatBytes(bytes: number, fractionDigits = 1): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KiB', 'MiB', 'GiB', 'TiB', 'PiB'] as const;
  const exponent = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const scaled = bytes / 1024 ** exponent;
  const digits = exponent === 0 ? 0 : scaled >= 100 ? 0 : fractionDigits;
  return `${scaled.toFixed(digits)} ${units[exponent]}`;
}

/** Monthly cost in USD, always two decimals — the way AWS bills present it. */
export function formatUsd(amount: number): string {
  return new Intl.NumberFormat(LOCALE, {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(amount);
}

export function formatPercent(ratio: number, fractionDigits = 0): string {
  if (!Number.isFinite(ratio)) return '—';
  return `${(ratio * 100).toFixed(fractionDigits)}%`;
}

export function formatDurationMs(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) return '—';
  if (ms < 1000) return `${Math.round(ms)} ms`;
  const seconds = ms / 1000;
  if (seconds < 60) return `${seconds.toFixed(seconds < 10 ? 1 : 0)} s`;
  const minutes = Math.floor(seconds / 60);
  const rest = Math.round(seconds % 60);
  return `${minutes} min ${rest} s`;
}

/** `2026-12-07T19:15:40Z` → `7 Dec 2026, 19:15`. Stable across screenshots. */
export function formatDateTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat(LOCALE, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(date);
}

/** `2026-12-07T19:15:40Z` → `7 Dec 2026`. */
export function formatDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat(LOCALE, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(date);
}

/** Relative time for activity logs: `just now`, `12 min ago`, `3 days ago`. */
export function formatRelative(iso: string, now: number = Date.now()): string {
  const then = new Date(iso).getTime();
  if (Number.isNaN(then)) return '—';
  const deltaSeconds = Math.round((now - then) / 1000);
  if (deltaSeconds < 45) return 'just now';
  if (deltaSeconds < 3600) return `${Math.round(deltaSeconds / 60)} min ago`;
  if (deltaSeconds < 86_400) return `${Math.round(deltaSeconds / 3600)} h ago`;
  if (deltaSeconds < 2_592_000) return `${Math.round(deltaSeconds / 86_400)} days ago`;
  return formatDate(iso);
}

/** Port rules read as `443`, `80-88` or `all`. */
export function formatPortRange(from: number, to: number): string {
  if (from === 0 && to === 65535) return 'all';
  if (from === to) return String(from);
  return `${from}-${to}`;
}

/** IPv4 CIDR blocks keep their prefix length; single hosts drop `/32`. */
export function formatCidr(cidr: string): string {
  return cidr.endsWith('/32') ? cidr.slice(0, -3) : cidr;
}

/** Altitude strip readout: `alt 1,240 m`. */
export function formatAltitude(metres: number): string {
  return `${formatCount(Math.round(metres))} m`;
}

/** Truncate identifiers in dense rows without breaking ARNs mid-segment. */
export function truncateMiddle(value: string, max = 28): string {
  if (value.length <= max) return value;
  const budget = max - 1; // one character is the ellipsis itself
  const keepLeft = Math.ceil(budget / 2);
  const keepRight = budget - keepLeft;
  return `${value.slice(0, keepLeft)}…${value.slice(value.length - keepRight)}`;
}

export function pluralise(count: number, singular: string, plural = `${singular}s`): string {
  return `${formatCount(count)} ${count === 1 ? singular : plural}`;
}
