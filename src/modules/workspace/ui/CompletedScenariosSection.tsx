import { useMemo } from 'react';
import { EmptyState, SectionHeader } from '@design';
import { formatCount, formatDateTime, formatRelative } from '@lib/format';
import { useWorkspace } from '@modules/workspace/store';
import { ActionLink } from './ActionLink';

/**
 * Completed scenarios.
 *
 * The store keeps a score and a timestamp per scenario id, so that is exactly
 * what this section shows: the id, the best score and when it was recorded. The
 * id is rendered in mono because it is an identifier, not a title.
 */
export function CompletedScenariosSection(): React.JSX.Element {
  const scenariosCompleted = useWorkspace((state) => state.progress.scenariosCompleted);

  const rows = useMemo(
    () =>
      Object.entries(scenariosCompleted)
        .map(([id, result]) => ({ id, ...result }))
        .sort((a, b) => b.completedAt.localeCompare(a.completedAt)),
    [scenariosCompleted],
  );

  return (
    <section aria-labelledby="completed-scenarios-heading" id="completed-scenarios">
      <SectionHeader
        id="completed-scenarios-heading"
        title="Completed scenarios"
        description="Your best score for each scenario, kept by scenario id."
        meta={rows.length === 0 ? 'none completed' : `${formatCount(rows.length)} completed`}
        level={2}
      />

      {rows.length === 0 ? (
        <EmptyState
          className="mt-6"
          title="No completed scenarios"
          body="A scenario scores the state you build against a brief. Finish one and the result is recorded here."
          actions={
            <ActionLink to="/scenarios" variant="secondary">
              Open Scenarios
            </ActionLink>
          }
        />
      ) : (
        <ul className="mt-2 border-t border-[var(--line)]">
          {rows.map((row) => (
            <li
              key={row.id}
              className="flex flex-wrap items-baseline gap-x-4 gap-y-1 border-b border-[var(--line)] py-3"
            >
              <span className="min-w-0 flex-1 font-[family-name:var(--font-mono)] text-[12.5px] text-[var(--text-primary)]">
                {row.id}
              </span>
              <span className="font-[family-name:var(--font-mono)] text-[11px] text-[var(--text-accent)] tnum">
                {formatCount(row.score)}/100
              </span>
              <span
                className="font-[family-name:var(--font-mono)] text-[11px] text-[var(--text-muted)]"
                title={formatDateTime(row.completedAt)}
              >
                {formatRelative(row.completedAt)}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
