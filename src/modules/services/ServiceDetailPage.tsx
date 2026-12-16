import { useCallback, useEffect, useMemo } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  Bookmark,
  Check,
  ChevronRight,
  ExternalLink,
  SquareTerminal,
  X,
} from 'lucide-react';
import {
  Button,
  ProgressMeter,
  SectionHeader,
  StatusDot,
} from '@design';
import { ServiceMark } from '@components/brand';
import { getService } from '@content/services';
import { formatCount, pluralise } from '@lib/format';
import type { ContentServiceId, ServiceEntry } from '@content/types';
import { useWorkspace } from '@modules/workspace/store';
import {
  CATEGORY_LABEL,
  DIFFICULTY_LABEL,
  SERVICES,
  getServiceEntry,
  nearestServiceIds,
} from './catalog';
import { ActionLink } from './ui/ActionLink';
import { InstrumentLine } from './ui/InstrumentLine';
import { SectionNav, type SectionNavItem } from './ui/SectionNav';
import { useSectionSpy } from './ui/useSectionSpy';

const SECTIONS: readonly SectionNavItem[] = [
  { id: 'what-it-does', label: 'What it does' },
  { id: 'when-to-use', label: 'When to use it' },
  { id: 'when-not-to-use', label: 'When not to use it' },
  { id: 'key-concepts', label: 'Key concepts' },
  { id: 'practical-example', label: 'Practical example' },
  { id: 'cost-drivers', label: 'Cost drivers' },
  { id: 'common-mistakes', label: 'Common mistakes' },
  { id: 'related-services', label: 'Related services' },
  { id: 'interview-questions', label: 'Interview questions' },
];

const SECTION_IDS = SECTIONS.map((section) => section.id);

interface DetailSectionProps {
  readonly id: string;
  readonly title: string;
  readonly description?: string;
  readonly children: React.ReactNode;
}

function DetailSection({ id, title, description, children }: DetailSectionProps): React.JSX.Element {
  return (
    <section
      id={id}
      data-section={id}
      tabIndex={-1}
      aria-labelledby={`${id}-heading`}
      data-reveal-item
      className="mt-12 scroll-mt-24 outline-none"
    >
      <SectionHeader id={`${id}-heading`} title={title} description={description} level={2} />
      <div className="mt-5">{children}</div>
    </section>
  );
}

function BulletList({
  items,
  marker,
}: {
  readonly items: readonly string[];
  readonly marker: 'check' | 'cross';
}): React.JSX.Element {
  const Icon = marker === 'check' ? Check : X;
  return (
    <ul className="space-y-3">
      {items.map((item) => (
        <li key={item} className="flex gap-3">
          <Icon
            aria-hidden="true"
            size={16}
            strokeWidth={1.5}
            className="mt-1 flex-none text-[var(--text-faint)]"
          />
          <span className="max-w-[64ch] text-[14px] leading-relaxed text-[var(--text-secondary)]">
            {item}
          </span>
        </li>
      ))}
    </ul>
  );
}

function ConceptList({
  entry,
  understoodCount,
  onMarkUnderstood,
  onReset,
}: {
  readonly entry: ServiceEntry;
  readonly understoodCount: number;
  readonly onMarkUnderstood: (nextCount: number) => void;
  readonly onReset: () => void;
}): React.JSX.Element {
  const total = entry.keyConcepts.length;
  const recorded = Math.min(understoodCount, total);

  return (
    <div>
      <p className="max-w-[62ch] text-[13px] leading-relaxed text-[var(--text-muted)]">
        Work through these in order. Each one you mark off feeds the concept counter in My
        Workspace, so the meter there is your own reading, not an invented percentage.
      </p>

      <dl className="mt-5 divide-y divide-[var(--line)] border-y border-[var(--line)]">
        {entry.keyConcepts.map((concept, index) => {
          const isUnderstood = index < recorded;
          const isNext = index === recorded;

          return (
            /* dt and dd must be children of the row, and the row a child of the
               dl: a definition list does not accept them any deeper, which is
               what `scripts/a11y-audit.mjs` flagged when they sat one level
               down inside a layout wrapper. */
            <div
              key={concept.term}
              className="grid gap-x-6 gap-y-2 py-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-start"
            >
              <dt className="text-[14px] font-medium text-[var(--text-primary)]">
                {concept.term}
              </dt>
              <dd className="mt-1 flex items-start justify-between gap-6">
                <span className="max-w-[64ch] text-[13.5px] leading-relaxed text-[var(--text-secondary)] sm:col-start-1">
                  {concept.definition}
                </span>

                <span className="shrink-0">
                  {isUnderstood ? (
                    <StatusDot tone="good" label="Understood" />
                  ) : isNext ? (
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => onMarkUnderstood(index + 1)}
                    >
                      Mark understood
                    </Button>
                  ) : null}
                </span>
              </dd>
            </div>
          );
        })}
      </dl>

      <div className="mt-5 flex flex-wrap items-center gap-x-6 gap-y-3">
        <div className="min-w-[16rem] flex-1">
          <ProgressMeter
            label="Concepts understood"
            value={recorded}
            max={total}
            valueLabel={`${formatCount(recorded)} of ${formatCount(total)}`}
            size="sm"
          />
        </div>
        {recorded > 0 ? (
          <Button variant="ghost" size="sm" onClick={onReset}>
            Reset concept progress
          </Button>
        ) : null}
      </div>
    </div>
  );
}

function MissingEntry({ serviceId }: { readonly serviceId: string }): React.JSX.Element {
  const suggestions = nearestServiceIds(serviceId);

  return (
    <div className="mx-auto max-w-[var(--shell-max)] px-[var(--shell-gutter)] pt-12 pb-24">
      <InstrumentLine label="service library" />

      <h1 className="mt-6 max-w-[24ch] font-[family-name:var(--font-display)] text-[clamp(2.2rem,4.6vw,3.6rem)] leading-[0.95] tracking-[-0.02em] text-[var(--text-primary)]">
        No library entry for “{serviceId}”
      </h1>

      <p className="mt-5 max-w-[58ch] text-[15px] leading-relaxed text-[var(--text-secondary)]">
        The library covers {pluralise(SERVICES.length, 'service')} and none of them answers to this
        address. A link into the library can go stale when an entry is renamed, and a typed address
        only needs one wrong character.
      </p>

      {suggestions.length > 0 ? (
        <p className="mt-6 flex flex-wrap items-baseline gap-x-3 gap-y-2 text-[13px] text-[var(--text-muted)]">
          <span>Closest entries</span>
          {suggestions.map((id) => {
            const suggested = getService(id);
            return (
              <Link
                key={id}
                to={`/library/${id}`}
                className="text-[var(--text-primary)] underline decoration-[var(--line-strong)] underline-offset-4 hover:decoration-[var(--text-primary)]"
              >
                {suggested?.name ?? id}
              </Link>
            );
          })}
        </p>
      ) : null}

      <ActionLink to="/library" variant="primary" className="mt-8">
        Browse the service library
      </ActionLink>
    </div>
  );
}

/**
 * A single service-library entry.
 *
 * Editorial column on the right, sticky section index on the left, every branch
 * of the entry rendered as its own heading so the page can be read by section
 * and revisited at an anchor.
 */
export default function ServiceDetailPage(): React.JSX.Element {
  const { serviceId } = useParams<{ serviceId: string }>();
  const entry = getServiceEntry(serviceId);

  const bookmarked = useWorkspace((state) =>
    entry ? state.bookmarkedServices.includes(entry.id) : false,
  );
  const understoodCount = useWorkspace((state) =>
    entry ? (state.progress.conceptsUnderstood[entry.id] ?? 0) : 0,
  );
  // Store actions are invoked through `getState()` so they never leave their object.
  const toggleBookmark = useCallback((serviceId: ContentServiceId) => {
    useWorkspace.getState().toggleBookmark(serviceId);
  }, []);
  const recordServiceVisit = useCallback((serviceId: ContentServiceId) => {
    useWorkspace.getState().recordServiceVisit(serviceId);
  }, []);
  const setConceptsUnderstood = useCallback((serviceId: ContentServiceId, count: number) => {
    useWorkspace.getState().setConceptsUnderstood(serviceId, count);
  }, []);

  const activeId = useSectionSpy(SECTION_IDS);

  useEffect(() => {
    if (entry) recordServiceVisit(entry.id);
  }, [entry, recordServiceVisit]);

  const activeIndex = useMemo(
    () => SECTIONS.findIndex((section) => section.id === activeId),
    [activeId],
  );
  const activePosition = activeIndex < 0 ? 1 : activeIndex + 1;

  if (!entry) {
    return <MissingEntry serviceId={serviceId ?? ''} />;
  }

  const handleBookmark = (): void => {
    toggleBookmark(entry.id);
  };

  return (
    <div className="mx-auto max-w-[var(--shell-max)] px-[var(--shell-gutter)] pt-8 pb-24">
      <Link
        to="/library"
        className="inline-flex items-center gap-1.5 font-[family-name:var(--font-mono)] text-[11px] text-[var(--text-faint)] no-underline hover:text-[var(--text-secondary)]"
      >
        <ChevronRight aria-hidden="true" size={12} strokeWidth={1.5} className="rotate-180" />
        Service library
      </Link>

      <header className="mt-6 border-b border-[var(--line)] pb-10">
        <InstrumentLine label={`${CATEGORY_LABEL[entry.category].toLowerCase()} entry`} />

        <div className="mt-6 flex items-start gap-5">
          <span aria-hidden="true" className="mt-1.5 text-[var(--text-secondary)]">
            <ServiceMark serviceId={entry.id} size={40} />
          </span>

          <div className="min-w-0">
            <h1 className="font-[family-name:var(--font-display)] text-[clamp(2rem,3.8vw,3.1rem)] leading-[1.02] tracking-[-0.02em] text-[var(--text-primary)]">
              {entry.name}
            </h1>
            <p className="mt-3 max-w-[58ch] text-[15px] leading-relaxed text-[var(--text-secondary)]">
              {entry.oneLiner}
            </p>
          </div>
        </div>

        <div className="mt-6 flex flex-wrap items-center gap-3">
          {entry.simulatorId ? (
            <ActionLink to={`/labs/${entry.simulatorId}`} variant="primary">
              <SquareTerminal aria-hidden="true" size={16} strokeWidth={1.5} />
              Open the {entry.shortName} console
            </ActionLink>
          ) : null}

          <Button
            variant="secondary"
            aria-pressed={bookmarked}
            onClick={handleBookmark}
            iconLeft={
              <Bookmark
                aria-hidden="true"
                size={16}
                strokeWidth={1.5}
                fill={bookmarked ? 'currentColor' : 'none'}
              />
            }
          >
            Bookmark {entry.shortName}
          </Button>

          <a
            href={entry.docsUrl}
            target="_blank"
            rel="noreferrer noopener"
            className="inline-flex items-center gap-1.5 text-[13px] text-[var(--text-secondary)] underline-offset-4 hover:text-[var(--text-primary)] hover:underline"
          >
            AWS documentation
            <ExternalLink aria-hidden="true" size={16} strokeWidth={1.5} />
            <span className="acp-visually-hidden">(opens in a new tab)</span>
          </a>
        </div>

        <dl className="mt-6 flex flex-wrap items-center gap-x-6 gap-y-2 font-[family-name:var(--font-mono)] text-[11px] text-[var(--text-muted)]">
          <div className="flex items-center gap-2">
            <dt>Category</dt>
            <dd className="text-[var(--text-muted)]">{CATEGORY_LABEL[entry.category]}</dd>
          </div>
          <div className="flex items-center gap-2">
            <dt>Level</dt>
            <dd className="text-[var(--text-muted)]">{DIFFICULTY_LABEL[entry.difficulty]}</dd>
          </div>
          <div className="flex items-center gap-2">
            <dt>Concepts</dt>
            <dd className="tnum text-[var(--text-muted)]">
              {formatCount(entry.keyConcepts.length)}
            </dd>
          </div>
        </dl>
      </header>

      <div className="mt-8 grid gap-10 lg:grid-cols-[12rem_minmax(0,1fr)] lg:items-start lg:gap-14">
        <SectionNav items={SECTIONS} activeId={activeId} activePosition={activePosition} />

        <article className="min-w-0">
          <DetailSection id="what-it-does" title="What it does">
            <p className="max-w-[68ch] text-[15px] leading-[1.75] text-[var(--text-secondary)]">
              {entry.whatItDoes}
            </p>
          </DetailSection>

          <DetailSection
            id="when-to-use"
            title="When to use it"
            description="The shape of problem this service is built for."
          >
            <BulletList items={entry.whenToUse} marker="check" />
          </DetailSection>

          <DetailSection
            id="when-not-to-use"
            title="When not to use it"
            description="The cases where a neighbouring service is the honest answer."
          >
            <BulletList items={entry.whenNotToUse} marker="cross" />
          </DetailSection>

          <DetailSection
            id="key-concepts"
            title="Key concepts"
            description="The terms an interview will use without explaining them."
          >
            <ConceptList
              entry={entry}
              understoodCount={understoodCount}
              onMarkUnderstood={(next) => setConceptsUnderstood(entry.id, next)}
              onReset={() => setConceptsUnderstood(entry.id, 0)}
            />
          </DetailSection>

          <DetailSection id="practical-example" title="Practical example">
            <div className="rounded-[var(--radius-lg)] border border-[var(--line)] bg-[var(--surface-panel)] p-5">
              <p className="whitespace-pre-wrap font-[family-name:var(--font-mono)] text-[12.5px] leading-[1.75] text-[var(--text-secondary)]">
                {entry.practicalExample}
              </p>
            </div>
          </DetailSection>

          <DetailSection
            id="cost-drivers"
            title="Cost drivers"
            description="What moves the bill, not what the bill is."
          >
            <BulletList items={entry.costDrivers} marker="check" />
          </DetailSection>

          <DetailSection
            id="common-mistakes"
            title="Common mistakes"
            description="Each one with the consequence, because the consequence is the lesson."
          >
            <ul className="space-y-5">
              {entry.commonMistakes.map((mistake) => (
                <li
                  key={mistake.mistake}
                  className="border-l border-[var(--line-strong)] pl-4"
                >
                  <p className="max-w-[62ch] text-[14px] leading-relaxed text-[var(--text-primary)]">
                    {mistake.mistake}
                  </p>
                  <p className="mt-1 max-w-[64ch] text-[13px] leading-relaxed text-[var(--text-muted)]">
                    {mistake.consequence}
                  </p>
                </li>
              ))}
            </ul>
          </DetailSection>

          <DetailSection
            id="related-services"
            title="Related services"
            description="What you reach for instead, or alongside it."
          >
            <ul className="divide-y divide-[var(--line)] border-y border-[var(--line)]">
              {entry.relatedServices.map((related) => {
                const target = getService(related.id);
                return (
                  <li key={related.id} className="py-4">
                    <Link
                      to={`/library/${related.id}`}
                      className="group flex flex-wrap items-baseline gap-x-3 gap-y-1"
                    >
                      <span className="text-[14px] text-[var(--text-primary)] underline decoration-transparent underline-offset-4 transition-colors duration-[120ms] group-hover:decoration-[var(--text-primary)]">
                        {target?.name ?? related.id}
                      </span>
                      <span className="font-[family-name:var(--font-mono)] text-[11px] text-[var(--text-faint)]">
                        {target?.shortName ?? ''}
                      </span>
                    </Link>
                    <p className="mt-1 max-w-[64ch] text-[13px] leading-relaxed text-[var(--text-muted)]">
                      {related.why}
                    </p>
                  </li>
                );
              })}
            </ul>
          </DetailSection>

          <DetailSection
            id="interview-questions"
            title="Interview questions"
            description="Answer first, then read the model answer."
          >
            <ul className="space-y-3">
              {entry.interviewQuestions.map((item) => (
                <li key={item.question}>
                  <details className="group rounded-[var(--radius-lg)] border border-[var(--line)] px-4 py-3 open:bg-[var(--surface-panel)]">
                    <summary className="flex cursor-pointer list-none items-start gap-3 text-[14px] leading-relaxed text-[var(--text-primary)] marker:content-none [&::-webkit-details-marker]:hidden">
                      <ChevronRight
                        aria-hidden="true"
                        size={16}
                        strokeWidth={1.5}
                        className="mt-0.5 flex-none text-[var(--text-faint)] transition-transform duration-[120ms] ease-[var(--ease-storm)] group-open:rotate-90"
                      />
                      <span>{item.question}</span>
                    </summary>
                    <p className="mt-3 max-w-[64ch] pl-7 text-[13.5px] leading-[1.75] text-[var(--text-secondary)]">
                      {item.answer}
                    </p>
                  </details>
                </li>
              ))}
            </ul>
          </DetailSection>

          <footer className="mt-14 flex flex-wrap items-center justify-between gap-4 border-t border-[var(--line)] pt-6">
            <Link
              to="/library"
              className="font-[family-name:var(--font-mono)] text-[11px] text-[var(--text-muted)] no-underline hover:text-[var(--text-primary)]"
            >
              Back to the library index
            </Link>
            <a
              href={entry.docsUrl}
              target="_blank"
              rel="noreferrer noopener"
              className="inline-flex items-center gap-1.5 font-[family-name:var(--font-mono)] text-[11px] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
            >
              {entry.shortName} in the AWS documentation
              <ExternalLink aria-hidden="true" size={12} strokeWidth={1.5} />
              <span className="acp-visually-hidden">(opens in a new tab)</span>
            </a>
          </footer>
        </article>
      </div>
    </div>
  );
}
