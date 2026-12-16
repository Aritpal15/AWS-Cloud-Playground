/**
 * The shared shell for the two legal pages.
 *
 * Both policies are data (`legal-content.ts`) and this layout is the only thing
 * that knows how a policy looks: a display header, a sticky on-page index built
 * from the same section list, hairline-ruled sections at a readable measure, and
 * one way back into the studio. Nothing here is specific to privacy or to terms,
 * so a third policy would need no new layout work.
 */
import { useEffect, useState, type ReactNode } from 'react';
import { ArrowLeft, ArrowRight } from 'lucide-react';
import { Button, SectionHeader } from '@design';
import { APP } from '@lib/constants';
import { cn } from '@lib/dom';
import type { LegalDocument, LegalSection } from './legal-content';

/** `acp:v1:preferences` and friends, so identifiers read as data, not prose. */
const INLINE_IDENTIFIER = /(acp:v1:[A-Za-z0-9:_<>-]+)/g;
const IS_IDENTIFIER = /^acp:v1:[A-Za-z0-9:_<>-]+$/;

function renderInline(text: string): ReactNode[] {
  return text
    .split(INLINE_IDENTIFIER)
    .filter((chunk) => chunk.length > 0)
    .map((chunk, index) =>
      IS_IDENTIFIER.test(chunk) ? (
        <code
          key={index}
          className="rounded-[var(--radius-xs)] bg-[var(--surface-control)] px-1 py-px font-[family-name:var(--font-mono)] text-[0.92em] text-[var(--text-primary)]"
        >
          {chunk}
        </code>
      ) : (
        chunk
      ),
    );
}

interface OnThisPageProps {
  readonly sections: readonly LegalSection[];
  readonly activeId: string;
  readonly onSelect: (id: string) => void;
  /** `strip` is the horizontal scroller below `lg`, `rail` the sticky column. */
  readonly variant: 'strip' | 'rail';
}

/**
 * The index. One list of anchors in two presentations, chosen once per
 * breakpoint by the layout: a vertical rail beside the text at `lg`, a
 * horizontal strip above it below that. `aria-current="location"` marks the
 * section being read, so the strip and the rail never disagree.
 */
function OnThisPage({
  sections,
  activeId,
  onSelect,
  variant,
}: OnThisPageProps): React.JSX.Element {
  const label = (
    <p className="font-[family-name:var(--font-mono)] text-[11px] text-[var(--text-faint)]">
      On this page
    </p>
  );

  if (variant === 'strip') {
    return (
      <nav aria-label="On this page" className="lg:hidden">
        {label}
        <ul className="-mx-[var(--shell-gutter)] mt-3 flex gap-2 overflow-x-auto px-[var(--shell-gutter)] pb-1">
          {sections.map((section) => {
            const isActive = section.id === activeId;
            return (
              <li key={section.id} className="shrink-0">
                <a
                  href={`#${section.id}`}
                  aria-current={isActive ? 'location' : undefined}
                  onClick={() => onSelect(section.id)}
                  className={cn(
                    'block whitespace-nowrap rounded-[var(--radius-sm)] border px-3 py-2 text-[12px] leading-snug transition-colors duration-[120ms] ease-[var(--ease-storm)]',
                    isActive
                      ? 'border-[var(--line-strong)] bg-[var(--surface-raised)] text-[var(--text-primary)]'
                      : 'border-[var(--line)] text-[var(--text-muted)] hover:text-[var(--text-secondary)]',
                  )}
                >
                  {section.title}
                </a>
              </li>
            );
          })}
        </ul>
      </nav>
    );
  }

  return (
    <nav aria-label="On this page" className="hidden lg:block">
      {label}
      <ul className="mt-4 border-l border-[var(--line)]">
        {sections.map((section) => {
          const isActive = section.id === activeId;
          return (
            <li key={section.id}>
              <a
                href={`#${section.id}`}
                aria-current={isActive ? 'location' : undefined}
                onClick={() => onSelect(section.id)}
                className={cn(
                  'block border-l py-2 pl-4 pr-2 text-[12.5px] leading-snug transition-colors duration-[120ms] ease-[var(--ease-storm)]',
                  isActive
                    ? '-ml-px border-[var(--color-signal-400)] text-[var(--text-primary)]'
                    : 'border-transparent text-[var(--text-muted)] hover:text-[var(--text-secondary)]',
                )}
              >
                {section.title}
              </a>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

function LegalSectionBody({ section }: { readonly section: LegalSection }): React.JSX.Element {
  return (
    <>
      {section.paragraphs.map((paragraph, index) => (
        <p
          key={index}
          className="mt-3 max-w-[68ch] text-[15px] leading-[1.7] text-[var(--text-secondary)]"
        >
          {renderInline(paragraph)}
        </p>
      ))}

      {section.entries ? (
        <dl className="mt-6 max-w-[68ch] border-t border-[var(--line-quiet)]">
          {section.entries.map((entry) => (
            <div
              key={entry.term}
              className="grid gap-1 border-b border-[var(--line-quiet)] py-3 sm:grid-cols-[13rem_minmax(0,1fr)] sm:gap-4"
            >
              <dt className="font-[family-name:var(--font-mono)] text-[12px] leading-relaxed text-[var(--text-primary)]">
                {entry.term}
              </dt>
              <dd className="text-[13.5px] leading-relaxed text-[var(--text-muted)]">
                {entry.detail}
              </dd>
            </div>
          ))}
        </dl>
      ) : null}

      {section.list ? (
        <ul className="mt-5 max-w-[68ch] space-y-3 border-l border-[var(--line)] pl-5">
          {section.list.map((item, index) => (
            <li key={index} className="text-[14px] leading-[1.7] text-[var(--text-secondary)]">
              {renderInline(item)}
            </li>
          ))}
        </ul>
      ) : null}

      {section.links ? (
        <ul className="mt-5 flex flex-wrap gap-x-6 gap-y-2">
          {section.links.map((link) => (
            <li key={link.href}>
              <a
                href={link.href}
                target="_blank"
                rel="noreferrer noopener"
                className="text-[13.5px] text-[var(--text-primary)] underline decoration-[var(--line-strong)] underline-offset-[3px] transition-colors duration-[120ms] hover:text-[var(--text-accent)]"
              >
                {link.label}
              </a>
            </li>
          ))}
        </ul>
      ) : null}
    </>
  );
}

export interface LegalLayoutProps {
  readonly document: LegalDocument;
  /** The other policy, so the pair links to each other. */
  readonly related?: { readonly label: string; readonly href: string };
}

export function LegalLayout({ document, related }: LegalLayoutProps): React.JSX.Element {
  const sections = document.sections;
  const [activeId, setActiveId] = useState<string>(sections.length > 0 ? sections[0].id : '');

  /**
   * Marks the section crossing a band near the top of the viewport. The band
   * rather than the full viewport keeps a short section from flickering the
   * marker while the reader is still on the one above it.
   */
  useEffect(() => {
    if (typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((entry) => entry.isIntersecting)
          .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
        const first = visible[0];
        if (first) setActiveId(first.target.id);
      },
      { rootMargin: '-96px 0px -62% 0px', threshold: 0 },
    );

    for (const section of sections) {
      const element = window.document.getElementById(section.id);
      if (element) observer.observe(element);
    }
    return () => {
      observer.disconnect();
    };
  }, [sections]);

  return (
    <div className="mx-auto max-w-[var(--shell-max)] px-[var(--shell-gutter)] pt-14 pb-24">
      <header className="max-w-[64rem]">
        <p className="flex flex-wrap items-center gap-x-3 gap-y-1 font-[family-name:var(--font-mono)] text-[11px] text-[var(--text-faint)]">
          <span>legal</span>
          <span aria-hidden="true">·</span>
          <span className="tnum">v{APP.version}</span>
          <span aria-hidden="true">·</span>
          <span>{document.sections.length} sections</span>
        </p>

        <h1 className="mt-6 font-[family-name:var(--font-display)] text-[clamp(2.4rem,5vw,4.2rem)] leading-[0.94] tracking-[-0.02em] text-[var(--text-primary)]">
          {document.title}
        </h1>

        <p className="mt-6 max-w-[62ch] text-[15px] leading-relaxed text-[var(--text-secondary)]">
          {document.summary}
        </p>

        <p className="mt-5 flex flex-wrap items-center gap-x-3 gap-y-1 font-[family-name:var(--font-mono)] text-[11px] text-[var(--text-muted)]">
          <span>
            Effective{' '}
            <time className="tnum" dateTime={document.effective.iso}>
              {document.effective.label}
            </time>
          </span>
          <span aria-hidden="true">·</span>
          <span>{APP.name}</span>
        </p>
      </header>

      <div className="mt-10 lg:hidden">
        <OnThisPage
          variant="strip"
          sections={sections}
          activeId={activeId}
          onSelect={setActiveId}
        />
      </div>

      <div className="mt-12 grid gap-12 lg:grid-cols-[minmax(0,1fr)_15rem] lg:items-start lg:gap-16">
        <article className="min-w-0 max-w-[68ch]">
          <div className="space-y-10">
            {sections.map((section) => (
              <section
                key={section.id}
                id={section.id}
                aria-labelledby={`${section.id}-title`}
                data-reveal-item
                className="scroll-mt-24 border-t border-[var(--line)] pt-8"
              >
                <SectionHeader
                  level={2}
                  rule={false}
                  id={`${section.id}-title`}
                  title={section.title}
                />
                <LegalSectionBody section={section} />
              </section>
            ))}
          </div>

          <footer className="mt-12 flex flex-wrap items-center gap-3 border-t border-[var(--line)] pt-8">
            <Button
              as="a"
              href="/"
              variant="secondary"
              iconLeft={<ArrowLeft aria-hidden="true" size={16} strokeWidth={1.5} />}
            >
              Back to the studio
            </Button>
            {related ? (
              <Button
                as="a"
                href={related.href}
                variant="ghost"
                iconRight={<ArrowRight aria-hidden="true" size={16} strokeWidth={1.5} />}
              >
                {related.label}
              </Button>
            ) : null}
          </footer>
        </article>

        <aside className="sticky top-20 hidden self-start lg:block">
          <OnThisPage
            variant="rail"
            sections={sections}
            activeId={activeId}
            onSelect={setActiveId}
          />
        </aside>
      </div>
    </div>
  );
}
