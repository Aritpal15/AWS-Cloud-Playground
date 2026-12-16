import { cn } from '@lib/dom';
import { formatCount } from '@lib/format';
import type { ServiceCategory } from '@content/types';
import type { CategoryCount } from '../catalog';

interface CategoryIndexProps {
  readonly counts: readonly CategoryCount[];
  readonly total: number;
  readonly active: ServiceCategory | null;
  readonly onSelect: (next: ServiceCategory | null) => void;
}

const ROW =
  'flex w-auto items-center justify-between gap-3 rounded-[var(--radius-sm)] px-2 py-1.5 text-[13px] transition-colors duration-[120ms] ease-[var(--ease-storm)] lg:w-full';

/**
 * The left index of the atlas: the eight categories, their counts, and a way back
 * to the whole list. Counts include zero so the index never lies about coverage.
 */
export function CategoryIndex({
  counts,
  total,
  active,
  onSelect,
}: CategoryIndexProps): React.JSX.Element {
  return (
    <nav data-reveal-item aria-label="Service categories" className="lg:sticky lg:top-20">
      <p className="font-[family-name:var(--font-mono)] text-[11px] text-[var(--text-faint)]">
        Categories
      </p>

      <ul className="mt-3 flex flex-wrap gap-1 lg:mt-4 lg:flex-col lg:gap-0">
        <li>
          <button
            type="button"
            aria-pressed={active === null}
            onClick={() => onSelect(null)}
            className={cn(
              ROW,
              active === null
                ? 'bg-[var(--surface-control)] text-[var(--text-primary)]'
                : 'text-[var(--text-secondary)] hover:bg-[var(--surface-raised)] hover:text-[var(--text-primary)]',
            )}
          >
            <span>All services</span>{' '}
            <span className="tnum text-[11px] text-[var(--text-muted)]">{formatCount(total)}</span>
          </button>
        </li>

        {counts.map((category) => {
          const isActive = active === category.id;

          if (category.count === 0) {
            return (
              <li key={category.id}>
                <span
                  aria-disabled="true"
                  title={`No ${category.label.toLowerCase()} entry yet`}
                  className={cn(ROW, 'cursor-not-allowed text-[var(--text-faint)]')}
                >
                  <span>{category.label}</span>
                  <span className="tnum text-[11px]">0</span>
                </span>
              </li>
            );
          }

          return (
            <li key={category.id}>
              <button
                type="button"
                aria-pressed={isActive}
                onClick={() => onSelect(isActive ? null : category.id)}
                className={cn(
                  ROW,
                  isActive
                    ? 'bg-[var(--surface-control)] text-[var(--text-primary)]'
                    : 'text-[var(--text-secondary)] hover:bg-[var(--surface-raised)] hover:text-[var(--text-primary)]',
                )}
              >
                <span>{category.label}</span>{' '}
                <span className="tnum text-[11px] text-[var(--text-muted)]">
                  {formatCount(category.count)}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
