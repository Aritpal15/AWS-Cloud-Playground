import { cn } from '@lib/dom';

export interface SectionNavItem {
  readonly id: string;
  readonly label: string;
}

interface SectionNavProps {
  readonly items: readonly SectionNavItem[];
  readonly activeId: string | null;
  /** 1-based position of the active section, shown as an honest readout. */
  readonly activePosition: number;
}

/**
 * The sticky sub-navigation for a library entry.
 *
 * On wide screens it is a column of anchors beside the article; below `lg` the
 * same list becomes a horizontally scrollable strip under the top bar, so the
 * page can still be jumped through on a phone.
 */
export function SectionNav({
  items,
  activeId,
  activePosition,
}: SectionNavProps): React.JSX.Element {
  return (
    <nav
      aria-label="Sections of this entry"
      className={cn(
        'sticky top-14 z-10 -mx-[var(--shell-gutter)] border-b border-[var(--line)] bg-[var(--surface-base)]',
        'px-[var(--shell-gutter)] py-2',
        'lg:top-20 lg:mx-0 lg:border-0 lg:bg-transparent lg:px-0 lg:py-0',
      )}
    >
      <div className="hidden lg:block">
        <p className="font-[family-name:var(--font-mono)] text-[11px] text-[var(--text-faint)]">
          On this page
        </p>
        <p className="mt-1 font-[family-name:var(--font-mono)] text-[11px] text-[var(--text-muted)] tnum">
          {activePosition} of {items.length}
        </p>
      </div>

      <ol
        className={cn(
          'flex gap-1 overflow-x-auto pb-1 lg:mt-4 lg:flex-col lg:gap-0 lg:overflow-visible lg:pb-0',
        )}
      >
        {items.map((item, index) => {
          const isActive = item.id === activeId;
          const isRead = index + 1 < activePosition;
          return (
            <li key={item.id}>
              <a
                href={`#${item.id}`}
                aria-current={isActive ? 'location' : undefined}
                className={cn(
                  'block whitespace-nowrap rounded-[var(--radius-sm)] px-2 py-1 text-[12px] leading-snug no-underline transition-colors duration-[120ms] ease-[var(--ease-storm)]',
                  'lg:rounded-none lg:rounded-r-[var(--radius-sm)] lg:border-l lg:pl-3 lg:text-[12.5px]',
                  isActive
                    ? 'bg-[var(--surface-control)] text-[var(--text-primary)] lg:border-[var(--text-accent)]'
                    : isRead
                      ? 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] lg:border-[var(--line-strong)]'
                      : 'text-[var(--text-faint)] hover:text-[var(--text-secondary)] lg:border-[var(--line)]',
                )}
              >
                {item.label}
              </a>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
