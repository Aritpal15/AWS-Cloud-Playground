import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import { CONSOLE_HIGHLIGHTS, CONSOLE_ROWS } from '../content';
import { cn } from '@lib/dom';

/**
 * The six consoles, as a ledger rather than a card grid: one row each, the
 * numeral carrying the composition. Hovering or focusing a row swaps the detail
 * column; on small screens each row carries its own list instead.
 */
export function ConsolesSection(): React.JSX.Element {
  const simulators = CONSOLE_ROWS;
  const [activeId, setActiveId] = useState<string>(simulators[0]?.id ?? 's3');
  const active = simulators.find((simulator) => simulator.id === activeId) ?? simulators[0];
  const highlights = CONSOLE_HIGHLIGHTS[activeId] ?? [];

  return (
    <section aria-labelledby="consoles-title" className="border-b border-[var(--line)] py-24 sm:py-28">
      <div className="mx-auto max-w-[var(--shell-max)] px-[var(--shell-gutter)]">
        <div className="flex flex-wrap items-end justify-between gap-6">
          <div className="max-w-[52ch]">
            <p className="font-[family-name:var(--font-mono)] text-[11px] text-[var(--text-faint)]">
              03 — the consoles
            </p>
            <h2
              id="consoles-title"
              className="mt-5 font-[family-name:var(--font-display)] text-[clamp(1.9rem,3.4vw,2.9rem)] leading-[1.02] tracking-[-0.02em] text-[var(--text-primary)]"
            >
              Six services, close enough to argue with.
            </h2>
          </div>
          <Link
            to="/labs"
            className="inline-flex items-center gap-1.5 text-[13px] text-[var(--text-secondary)] transition-colors duration-[120ms] hover:text-[var(--text-primary)]"
          >
            All consoles
            <ArrowRight aria-hidden size={14} strokeWidth={1.5} />
          </Link>
        </div>

        <div className="mt-12 grid gap-12 lg:grid-cols-[minmax(0,1fr)_22rem] lg:gap-16">
          <ul className="border-t border-[var(--line)]">
            {simulators.map((simulator, index) => {
              const isActive = simulator.id === activeId;
              const rows = CONSOLE_HIGHLIGHTS[simulator.id] ?? [];
              return (
                <li key={simulator.id} data-reveal-item className="border-b border-[var(--line)]">
                  <Link
                    to={`/labs/${simulator.id}`}
                    onMouseEnter={() => setActiveId(simulator.id)}
                    onFocus={() => setActiveId(simulator.id)}
                    className="group grid grid-cols-[3.5rem_1fr] items-start gap-x-4 py-5 transition-colors duration-[120ms] ease-[var(--ease-storm)] hover:bg-[var(--surface-raised)] sm:grid-cols-[4.5rem_1fr_auto]"
                  >
                    <span
                      aria-hidden
                      className={cn(
                        'font-[family-name:var(--font-display)] text-[28px] leading-none tnum transition-colors duration-[120ms]',
                        isActive
                          ? 'text-[var(--color-signal-300)]'
                          : 'text-[var(--color-ink-300)] group-hover:text-[var(--color-ink-100)]',
                      )}
                    >
                      {String(index + 1).padStart(2, '0')}
                    </span>
                    <span className="min-w-0">
                      <span className="block font-[family-name:var(--font-display)] text-[clamp(1.25rem,2.2vw,1.7rem)] leading-none text-[var(--text-primary)]">
                        {simulator.title}
                      </span>
                      <span className="mt-2 block max-w-[52ch] text-[13px] leading-relaxed text-[var(--text-muted)]">
                        {simulator.tagline}
                      </span>
                      {/* Small screens carry the capability list inline. */}
                      <span className="mt-3 block lg:hidden">
                        <span className="flex flex-wrap gap-x-3 gap-y-1 text-[11.5px] text-[var(--text-faint)]">
                          {rows.map((row) => (
                            <span key={row}>{row}</span>
                          ))}
                        </span>
                      </span>
                    </span>
                    <span className="hidden items-center gap-2 pt-1.5 text-[var(--text-faint)] transition-colors duration-[120ms] group-hover:text-[var(--color-signal-300)] sm:flex">
                      <span className="font-[family-name:var(--font-mono)] text-[11px] tnum">
                        {simulator.minutes} min
                      </span>
                      <ArrowRight aria-hidden size={14} strokeWidth={1.5} />
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>

          <aside aria-hidden className="hidden lg:block">
            <div className="sticky top-24 rounded-[var(--radius-xl)] border border-[var(--line)] bg-[var(--surface-raised)] p-5">
              <p className="font-[family-name:var(--font-mono)] text-[11px] text-[var(--text-faint)]">
                what you operate
              </p>
              <p className="mt-2 font-[family-name:var(--font-display)] text-[20px] leading-none text-[var(--text-primary)]">
                {active?.shortTitle}
              </p>
              <ul className="mt-4 space-y-2.5">
                {highlights.map((item) => (
                  <li key={item} className="flex gap-2.5 text-[12.5px] leading-snug text-[var(--text-muted)]">
                    <span
                      aria-hidden
                      className="mt-[7px] h-px w-2.5 shrink-0 bg-[var(--color-ink-500)]"
                    />
                    {item}
                  </li>
                ))}
              </ul>
              <p className="mt-5 border-t border-[var(--line-quiet)] pt-4 font-[family-name:var(--font-mono)] text-[11px] text-[var(--text-faint)]">
                {active?.difficulty} · {active?.minutes} min
              </p>
            </div>
          </aside>
        </div>
      </div>
    </section>
  );
}

