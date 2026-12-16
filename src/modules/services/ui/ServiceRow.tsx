import { Bookmark, SquareTerminal } from 'lucide-react';
import { Link } from 'react-router-dom';
import { IconButton } from '@design';
import { cn } from '@lib/dom';
import type { ContentServiceId, ServiceEntry } from '@content/types';
import { CATEGORY_LABEL, DIFFICULTY_LABEL } from '../catalog';
import { ServiceMark } from '@components/brand';

interface ServiceRowProps {
  readonly entry: ServiceEntry;
  readonly bookmarked: boolean;
  readonly density: 'comfortable' | 'compact';
  readonly onToggleBookmark: (serviceId: ContentServiceId) => void;
}

/**
 * One line of the atlas. Not a card: a mark, the name, one sentence, and the two
 * facts that decide whether you can operate it here.
 *
 * The name carries a stretched hit area so the whole row is clickable, while the
 * bookmark stays a separate, real control on top of it.
 */
export function ServiceRow({
  entry,
  bookmarked,
  density,
  onToggleBookmark,
}: ServiceRowProps): React.JSX.Element {
  const hasSimulator = entry.simulatorId !== undefined;

  return (
    <li
      data-reveal-item
      className="relative border-b border-[var(--line)] transition-colors duration-[120ms] ease-[var(--ease-storm)] hover:bg-[var(--surface-raised)] focus-within:bg-[var(--surface-raised)]"
    >
      <div
        className={cn(
          'grid grid-cols-[1.75rem_minmax(0,1fr)_auto] items-start gap-x-4 gap-y-1',
          'sm:grid-cols-[2rem_minmax(0,1fr)_8rem_2.25rem]',
          density === 'compact' ? 'py-3' : 'py-5',
        )}
      >
        <span aria-hidden="true" className="mt-0.5 text-[var(--text-muted)]">
          <ServiceMark serviceId={entry.id} size={20} />
        </span>

        <div className="min-w-0">
          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <Link
              to={`/library/${entry.id}`}
              className="font-[family-name:var(--font-display)] text-[1.0625rem] leading-snug text-[var(--text-primary)] no-underline after:absolute after:inset-0 after:content-['']"
            >
              {entry.name}
            </Link>
            <span className="font-[family-name:var(--font-mono)] text-[11px] text-[var(--text-muted)]">
              {entry.shortName}
            </span>
            <span aria-hidden="true" className="text-[11px] text-[var(--text-faint)]">
              ·
            </span>
            <span className="font-[family-name:var(--font-mono)] text-[11px] text-[var(--text-muted)]">
              {CATEGORY_LABEL[entry.category]}
            </span>
            {bookmarked ? (
              <span className="font-[family-name:var(--font-mono)] text-[11px] text-[var(--text-accent)]">
                bookmarked
              </span>
            ) : null}
          </div>

          <p className="mt-1 max-w-[62ch] text-[13px] leading-relaxed text-[var(--text-muted)]">
            {entry.oneLiner}
          </p>

          <p className="mt-2 flex flex-wrap items-center gap-x-3 font-[family-name:var(--font-mono)] text-[11px] text-[var(--text-muted)] sm:hidden">
            <span>{DIFFICULTY_LABEL[entry.difficulty]}</span>
            <span aria-hidden="true">·</span>
            <span className={hasSimulator ? 'text-[var(--text-accent)]' : undefined}>
              {hasSimulator ? 'console' : 'read only'}
            </span>
          </p>
        </div>

        <div className="hidden pt-1 font-[family-name:var(--font-mono)] text-[11px] sm:flex sm:flex-col sm:gap-1">
          <span className="text-[var(--text-muted)]">{DIFFICULTY_LABEL[entry.difficulty]}</span>
          {hasSimulator ? (
            <span className="flex items-center gap-1.5 text-[var(--text-accent)]">
              <SquareTerminal aria-hidden="true" size={12} strokeWidth={1.5} />
              console
            </span>
          ) : (
            <span className="text-[var(--text-muted)]">read only</span>
          )}
        </div>

        <div className="relative z-10 col-start-3 row-start-1 justify-self-end sm:col-start-4">
          <IconButton
            label={`Bookmark ${entry.shortName}`}
            aria-pressed={bookmarked}
            onClick={() => onToggleBookmark(entry.id)}
            variant="ghost"
            size="sm"
            icon={
              <Bookmark
                aria-hidden="true"
                size={16}
                strokeWidth={1.5}
                fill={bookmarked ? 'currentColor' : 'none'}
              />
            }
            className={bookmarked ? 'text-[var(--text-accent)]' : undefined}
          />
        </div>
      </div>
    </li>
  );
}
