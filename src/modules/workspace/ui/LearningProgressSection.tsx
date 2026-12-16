import { useMemo } from 'react';
import { EmptyState, ProgressMeter, SectionHeader } from '@design';
import { formatCount, formatDateTime, formatRelative } from '@lib/format';
import { useWorkspace } from '@modules/workspace/store';
import { ActionLink } from './ActionLink';
import { conceptTotal, serviceEntry, simulatorLabel } from './content-lookup';

/**
 * Learning progress, from the two records the studio actually keeps: how often a
 * console was opened, and how many of a service's key concepts you marked off.
 *
 * No composite score and no invented percentage: the meter counts concepts in the
 * entry against key concepts in that same entry.
 */
export function LearningProgressSection(): React.JSX.Element {
  const simulators = useWorkspace((state) => state.progress.simulators);
  const conceptsUnderstood = useWorkspace((state) => state.progress.conceptsUnderstood);
  const servicesVisited = useWorkspace((state) => state.progress.servicesVisited);

  const consoleRows = useMemo(
    () =>
      Object.entries(simulators)
        .map(([id, record]) => ({ id, ...record }))
        .sort((a, b) => b.lastOpenedAt.localeCompare(a.lastOpenedAt)),
    [simulators],
  );

  const serviceRows = useMemo(() => {
    const ids = new Set([...Object.keys(servicesVisited), ...Object.keys(conceptsUnderstood)]);
    return [...ids]
      .map((id) => {
        const entry = serviceEntry(id);
        if (!entry) return null;
        const total = conceptTotal(id);
        const understood = Math.min(conceptsUnderstood[id] ?? 0, total);
        return {
          id,
          entry,
          understood,
          total,
          lastRead: servicesVisited[id],
        };
      })
      .filter((row): row is NonNullable<typeof row> => row !== null)
      .sort((a, b) => (b.lastRead ?? '').localeCompare(a.lastRead ?? ''));
  }, [conceptsUnderstood, servicesVisited]);

  const nothingRecorded = consoleRows.length === 0 && serviceRows.length === 0;

  return (
    <section aria-labelledby="progress-heading" id="progress">
      <SectionHeader
        id="progress-heading"
        title="Learning progress"
        description="Console visits and concept counters, as recorded from your own reading."
        meta={
          nothingRecorded
            ? 'nothing recorded'
            : `${formatCount(consoleRows.length)} consoles · ${formatCount(serviceRows.length)} services`
        }
        level={2}
      />

      {nothingRecorded ? (
        <EmptyState
          className="mt-6"
          title="No activity recorded yet"
          body="Open a console or read a library entry and the record starts here. It stays in this browser."
          actions={
            <ActionLink to="/labs" variant="secondary">
              Open a console
            </ActionLink>
          }
        />
      ) : (
        <div className="mt-2">
          {consoleRows.length > 0 ? (
            <div>
              <p className="border-b border-[var(--line)] pb-2 font-[family-name:var(--font-mono)] text-[11px] text-[var(--text-faint)]">
                Consoles opened
              </p>
              <ul>
                {consoleRows.map((row) => (
                  <li
                    key={row.id}
                    className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 border-b border-[var(--line)] py-3"
                  >
                    <span className="text-[13.5px] text-[var(--text-primary)]">
                      {simulatorLabel(row.id)}
                    </span>
                    <span className="flex items-baseline gap-3 font-[family-name:var(--font-mono)] text-[11px] text-[var(--text-muted)]">
                      <span className="tnum">
                        {formatCount(row.opens)} {row.opens === 1 ? 'open' : 'opens'}
                      </span>
                      <span
                        className="text-[var(--text-muted)]"
                        title={formatDateTime(row.lastOpenedAt)}
                      >
                        {formatRelative(row.lastOpenedAt)}
                      </span>
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          {serviceRows.length > 0 ? (
            <div className="mt-8">
              <p className="border-b border-[var(--line)] pb-2 font-[family-name:var(--font-mono)] text-[11px] text-[var(--text-faint)]">
                Key concepts understood
              </p>
              <ul className="divide-y divide-[var(--line)]">
                {serviceRows.map((row) => (
                  <li key={row.id} className="py-4">
                    <ProgressMeter
                      label={row.entry.shortName}
                      value={row.understood}
                      max={row.total}
                      valueLabel={`${formatCount(row.understood)} of ${formatCount(row.total)} concepts`}
                      hint={
                        row.lastRead
                          ? `Last read ${formatRelative(row.lastRead)}`
                          : 'Read in the library, not opened recently'
                      }
                      size="sm"
                    />
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </div>
      )}
    </section>
  );
}
