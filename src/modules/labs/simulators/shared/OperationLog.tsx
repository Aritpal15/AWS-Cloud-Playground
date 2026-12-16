import type { OperationRecord, OperationStatus } from '@simulation/types';
import { formatRelative } from '@lib/format';
import { EmptyZone } from './EmptyZone';
import { StatusBadge, type StatusTone } from './StatusBadge';

export interface OperationLogProps {
  readonly records: readonly OperationRecord[];
  /** Shown when nothing has happened yet. Defaults to `No operations yet`. */
  readonly emptyLabel?: string;
  /** How many of the most recent entries to show. Defaults to 8. */
  readonly limit?: number;
  readonly className?: string;
}

const STATUS_LABEL: Readonly<Record<OperationStatus, string>> = {
  applied: 'Applied',
  rejected: 'Rejected',
  denied: 'Denied',
  pending: 'Pending',
};

const STATUS_TONE: Readonly<Record<OperationStatus, StatusTone>> = {
  applied: 'allow',
  rejected: 'warn',
  denied: 'deny',
  pending: 'neutral',
};

/**
 * The activity log for one simulator: what the user did, in the order it
 * matters.
 *
 * Newest first, because the last action is the one being reasoned about; capped
 * at `limit` so the rail stays scannable. Every entry carries a status word —
 * `Applied`, `Rejected`, `Denied` — and the shell owns the list, so all six
 * simulators record operations identically.
 */
export function OperationLog({ records, emptyLabel, limit = 8, className }: OperationLogProps) {
  if (records.length === 0) {
    return <EmptyZone title={emptyLabel ?? 'No operations yet'} />;
  }

  const ordered = [...records]
    .sort((a, b) => Date.parse(b.at) - Date.parse(a.at))
    .slice(0, Math.max(1, limit));

  return (
    <ol className={className ? `acp-ops ${className}` : 'acp-ops'}>
      {ordered.map((record) => (
        <li key={record.id} className="acp-ops__row">
          <time className="acp-ops__time" dateTime={record.at}>
            {formatRelative(record.at)}
          </time>
          <span className="acp-ops__label">
            {record.label}
            {record.detail ? <span className="acp-ops__detail">{record.detail}</span> : null}
          </span>
          <StatusBadge label={STATUS_LABEL[record.status]} tone={STATUS_TONE[record.status]} />
        </li>
      ))}
    </ol>
  );
}
