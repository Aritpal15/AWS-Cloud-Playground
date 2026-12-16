import { useCallback, useEffect, useMemo, useRef } from 'react';
import { useSearchParams } from 'react-router-dom';
import { SearchX } from 'lucide-react';
import { Button, EmptyState, TextInput } from '@design';
import { announce } from '@lib/dom';
import { formatCount, pluralise } from '@lib/format';
import type { ContentServiceId, ServiceCategory } from '@content/types';
import { useWorkspace } from '@modules/workspace/store';
import {
  CATEGORY_DESCRIPTION,
  CATEGORY_LABEL,
  SERVICES,
  countByCategory,
  countWithSimulator,
  filterServices,
  isServiceCategory,
} from './catalog';
import { CategoryIndex } from './ui/CategoryIndex';
import { InstrumentLine } from './ui/InstrumentLine';
import { ServiceRow } from './ui/ServiceRow';

/**
 * The service library index.
 *
 * An atlas, not a card grid: a left index of the eight categories with counts and
 * a right column of entries on hairlines. The filter state lives in the address
 * bar (`?q=` and `?category=`), so a filtered view can be sent to someone else or
 * survive a reload.
 */
export default function LibraryPage(): React.JSX.Element {
  const [searchParams, setSearchParams] = useSearchParams();
  const bookmarks = useWorkspace((state) => state.bookmarkedServices);
  const density = useWorkspace((state) => state.preferences.density);
  // Actions are read from the store at call time: they never change identity, and
  // selecting a method off the store would detach it from its object.
  const toggleBookmark = useCallback((serviceId: ContentServiceId) => {
    useWorkspace.getState().toggleBookmark(serviceId);
  }, []);

  const query = searchParams.get('q') ?? '';
  const categoryParam = searchParams.get('category');
  const category: ServiceCategory | null = isServiceCategory(categoryParam) ? categoryParam : null;

  const updateParams = useCallback(
    (patch: { readonly q?: string; readonly category?: ServiceCategory | null }) => {
      const next = new URLSearchParams(searchParams);
      if (patch.q !== undefined) {
        if (patch.q.length > 0) next.set('q', patch.q);
        else next.delete('q');
      }
      if (patch.category !== undefined) {
        if (patch.category !== null) next.set('category', patch.category);
        else next.delete('category');
      }
      setSearchParams(next, { replace: true });
    },
    [searchParams, setSearchParams],
  );

  const filtered = useMemo(
    () => filterServices(SERVICES, { query, category }),
    [query, category],
  );
  const counts = useMemo(() => countByCategory(SERVICES), []);
  const simulatorCount = useMemo(() => countWithSimulator(SERVICES), []);

  const total = SERVICES.length;
  const hasFilters = query.trim().length > 0 || category !== null;

  const summary = (() => {
    if (query.trim().length > 0 && category) {
      return `${formatCount(filtered.length)} in ${CATEGORY_LABEL[category]} matching “${query.trim()}”`;
    }
    if (query.trim().length > 0) {
      return `${formatCount(filtered.length)} of ${pluralise(total, 'service')} matching “${query.trim()}”`;
    }
    if (category) {
      return `${pluralise(filtered.length, 'service')} in ${CATEGORY_LABEL[category]}`;
    }
    return `${pluralise(total, 'service')}, ${formatCount(simulatorCount)} with a console`;
  })();

  // Announce the result count once it changes, never on first paint.
  const lastAnnouncement = useRef<string | null>(null);
  useEffect(() => {
    const message = hasFilters
      ? `${pluralise(filtered.length, 'service')} shown. ${summary}`
      : `All ${pluralise(total, 'service')} shown`;
    if (lastAnnouncement.current === null) {
      lastAnnouncement.current = message;
      return;
    }
    if (lastAnnouncement.current === message) return;
    lastAnnouncement.current = message;
    announce(message);
  }, [filtered.length, hasFilters, summary, total]);

  const clearFilters = (): void => {
    updateParams({ q: '', category: null });
  };

  return (
    <div className="mx-auto max-w-[var(--shell-max)] px-[var(--shell-gutter)] pt-12 pb-24">
      <header className="max-w-[64rem]">
        <InstrumentLine label="service library" />

        <h1 className="mt-6 font-[family-name:var(--font-display)] text-[clamp(2.4rem,5vw,4.2rem)] leading-[0.94] tracking-[-0.02em] text-[var(--text-primary)]">
          A field guide to the services
          <span className="block text-[var(--text-muted)]">this studio actually models.</span>
        </h1>

        <p className="mt-6 max-w-[62ch] text-[15px] leading-relaxed text-[var(--text-secondary)]">
          Each entry explains the mechanism, the case where the service is the wrong tool, what
          drives its bill, and the mistake reviewers keep finding. {formatCount(simulatorCount)} of
          the {formatCount(total)} have a console you can operate.
        </p>
      </header>

      <div className="mt-10 flex flex-wrap items-end justify-between gap-4 border-t border-[var(--line)] pt-6">
        <div className="w-full max-w-[26rem]">
          <TextInput
            id="library-search"
            label="Search"
            type="search"
            placeholder="Name, one-liner or key concept"
            autoComplete="off"
            value={query}
            onChange={(event) => updateParams({ q: event.target.value })}
          />
        </div>

        <div className="flex items-center gap-3 pb-1">
          <p className="font-[family-name:var(--font-mono)] text-[11px] text-[var(--text-muted)]">
            {summary}
          </p>
          {hasFilters ? (
            <Button variant="ghost" size="sm" onClick={clearFilters}>
              Clear filters
            </Button>
          ) : null}
        </div>
      </div>

      {category ? (
        <p className="mt-4 font-[family-name:var(--font-mono)] text-[11px] text-[var(--text-muted)]">
          {CATEGORY_LABEL[category]} · {CATEGORY_DESCRIPTION[category]}
        </p>
      ) : null}

      <div className="mt-8 grid gap-10 lg:grid-cols-[14rem_minmax(0,1fr)] lg:items-start lg:gap-12">
        <CategoryIndex
          counts={counts}
          total={total}
          active={category}
          onSelect={(next) => updateParams({ category: next })}
        />

        <section className="min-w-0">
          {filtered.length === 0 ? (
            <EmptyState
              icon={<SearchX aria-hidden="true" size={18} strokeWidth={1.5} />}
              title={
                query.trim().length > 0
                  ? `No service matches “${query.trim()}”`
                  : `No ${category ? CATEGORY_LABEL[category].toLowerCase() : 'service'} entry yet`
              }
              body={
                query.trim().length > 0
                  ? `The search covers names, one-liners and key concepts across ${pluralise(total, 'service')}. Try fewer words, or a term such as “versioning”.`
                  : 'This category has no entry in the library. Clearing the filter shows the whole index.'
              }
              actions={
                <Button variant="secondary" onClick={clearFilters}>
                  Clear filters
                </Button>
              }
            />
          ) : (
            <ul aria-label="Service entries" className="border-t border-[var(--line)]">
              {filtered.map((entry) => (
                <ServiceRow
                  key={entry.id}
                  entry={entry}
                  density={density}
                  bookmarked={bookmarks.includes(entry.id)}
                  onToggleBookmark={toggleBookmark}
                />
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
