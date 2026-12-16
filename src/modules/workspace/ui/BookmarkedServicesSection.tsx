import { useCallback, useMemo } from 'react';
import { Link } from 'react-router-dom';
import { Bookmark } from 'lucide-react';
import { EmptyState, IconButton, SectionHeader } from '@design';
import { formatCount, pluralise } from '@lib/format';
import type { ContentServiceId, ServiceEntry } from '@content/types';
import { useWorkspace } from '@modules/workspace/store';
import { ServiceMark } from '@components/brand';
import { ActionLink } from './ActionLink';
import { categoryLabel, serviceEntry } from './content-lookup';

/** Bookmarks from the service library, in the order they were saved. */
export function BookmarkedServicesSection(): React.JSX.Element {
  const bookmarks = useWorkspace((state) => state.bookmarkedServices);

  const toggleBookmark = useCallback((serviceId: ContentServiceId) => {
    useWorkspace.getState().toggleBookmark(serviceId);
  }, []);

  const entries = useMemo(
    () =>
      bookmarks
        .map((id) => serviceEntry(id))
        .filter((entry): entry is ServiceEntry => entry !== undefined),
    [bookmarks],
  );

  return (
    <section aria-labelledby="bookmarks-heading" id="bookmarks">
      <SectionHeader
        id="bookmarks-heading"
        title="Bookmarked services"
        description="Entries you marked in the library, ready to read again."
        meta={
          bookmarks.length === 0
            ? 'none bookmarked'
            : pluralise(entries.length, 'entry', 'entries')
        }
        level={2}
      />

      {entries.length === 0 ? (
        <EmptyState
          className="mt-6"
          title="No bookmarked services"
          body="Use the bookmark control on any library row. It stays pressed here until you clear it."
          actions={
            <ActionLink to="/library" variant="secondary">
              Browse the service library
            </ActionLink>
          }
        />
      ) : (
        <ul className="mt-2 border-t border-[var(--line)]">
          {entries.map((entry) => (
            <li
              key={entry.id}
              className="flex items-center gap-3 border-b border-[var(--line)] py-3"
            >
              <span aria-hidden="true" className="text-[var(--text-muted)]">
                <ServiceMark serviceId={entry.id} size={16} />
              </span>

              <div className="min-w-0 flex-1">
                <Link
                  to={`/library/${entry.id}`}
                  className="text-[14px] text-[var(--text-primary)] no-underline underline-offset-4 hover:underline"
                >
                  {entry.name}
                </Link>
                <p className="font-[family-name:var(--font-mono)] text-[11px] text-[var(--text-muted)]">
                  {categoryLabel(entry.category)} · {entry.shortName}
                </p>
              </div>

              <IconButton
                label={`Bookmark ${entry.shortName}`}
                aria-pressed
                variant="ghost"
                size="sm"
                icon={
                  <Bookmark aria-hidden="true" size={16} strokeWidth={1.5} fill="currentColor" />
                }
                className="text-[var(--text-accent)]"
                onClick={() => toggleBookmark(entry.id)}
              />
            </li>
          ))}
        </ul>
      )}

      {bookmarks.length > 0 && entries.length < bookmarks.length ? (
        <p className="mt-3 font-[family-name:var(--font-mono)] text-[11px] text-[var(--text-faint)]">
          {formatCount(bookmarks.length - entries.length)} saved bookmark
          {bookmarks.length - entries.length === 1 ? '' : 's'} no longer match a library entry.
        </p>
      ) : null}
    </section>
  );
}
