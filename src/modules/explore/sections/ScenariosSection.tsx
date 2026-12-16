import { Link } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import { HOME_SCENARIOS } from '../content';

/**
 * Scenarios as incidents, not as cards. The lead incident gets the room; the
 * other two sit underneath as a narrow ledger so the composition has a rhythm.
 */
export function ScenariosSection(): React.JSX.Element {
  const [lead, ...rest] = HOME_SCENARIOS;
  if (!lead) return <></>;

  return (
    <section aria-labelledby="scenarios-title" className="border-b border-[var(--line)] py-24 sm:py-28">
      <div className="mx-auto max-w-[var(--shell-max)] px-[var(--shell-gutter)]">
        <div className="flex flex-wrap items-end justify-between gap-6">
          <div className="max-w-[52ch]">
            <p className="font-[family-name:var(--font-mono)] text-[11px] text-[var(--text-faint)]">
              04 — scenarios
            </p>
            <h2
              id="scenarios-title"
              className="mt-5 font-[family-name:var(--font-display)] text-[clamp(1.9rem,3.4vw,2.9rem)] leading-[1.02] tracking-[-0.02em] text-[var(--text-primary)]"
            >
              Incidents to diagnose, not quizzes to guess.
            </h2>
            <p className="mt-5 max-w-[56ch] text-[14px] leading-relaxed text-[var(--text-secondary)]">
              Each scenario describes a symptom and scores the configuration you build against the
              checks that actually matter. The explanation names the failing component, so being wrong
              is still worth something.
            </p>
          </div>
          <Link
            to="/scenarios"
            className="inline-flex items-center gap-1.5 text-[13px] text-[var(--text-secondary)] transition-colors duration-[120ms] hover:text-[var(--text-primary)]"
          >
            All scenarios
            <ArrowRight aria-hidden size={14} strokeWidth={1.5} />
          </Link>
        </div>

        <div className="mt-12 grid gap-10 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] lg:gap-16">
          <article
            data-reveal-item
            className="rounded-[var(--radius-2xl)] border border-[var(--line)] bg-[var(--surface-raised-gradient)] p-6 sm:p-8"
          >
            <div className="flex items-center gap-3 font-[family-name:var(--font-mono)] text-[11px] text-[var(--text-faint)]">
              <span>{lead.area}</span>
              <span aria-hidden>·</span>
              <span>lead incident</span>
            </div>
            <h3 className="mt-4 font-[family-name:var(--font-display)] text-[clamp(1.4rem,2.6vw,2rem)] leading-tight text-[var(--text-primary)]">
              {lead.title}
            </h3>
            <p className="mt-4 text-[13.5px] leading-relaxed text-[var(--text-secondary)]">
              {lead.situation}
            </p>
            <p className="mt-4 border-l-2 border-[var(--color-signal-600)] pl-4 text-[13px] leading-relaxed text-[var(--text-muted)]">
              {lead.outcome}
            </p>
            <Link
              to="/scenarios"
              className="mt-6 inline-flex items-center gap-1.5 text-[13px] text-[var(--text-primary)] underline decoration-[var(--color-ink-500)] decoration-1 underline-offset-4 transition-colors duration-[120ms] hover:decoration-[var(--color-signal-400)]"
            >
              Open the scenario runner
              <ArrowRight aria-hidden size={13} strokeWidth={1.5} />
            </Link>
          </article>

          <ul className="border-t border-[var(--line)]">
            {rest.map((scenario) => (
              <li key={scenario.id} data-reveal-item className="border-b border-[var(--line)] py-6">
                <div className="flex items-baseline justify-between gap-4">
                  <h3 className="text-[15px] font-medium text-[var(--text-primary)]">
                    {scenario.title}
                  </h3>
                  <span className="shrink-0 font-[family-name:var(--font-mono)] text-[11px] text-[var(--text-faint)]">
                    {scenario.area}
                  </span>
                </div>
                <p className="mt-2.5 max-w-[60ch] text-[13px] leading-relaxed text-[var(--text-muted)]">
                  {scenario.situation}
                </p>
                <p className="mt-2.5 max-w-[60ch] text-[12.5px] leading-relaxed text-[var(--text-faint)]">
                  {scenario.outcome}
                </p>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  );
}
