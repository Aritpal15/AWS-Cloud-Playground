import { useRef } from 'react';
import { TRACE_HOPS } from '../content';
import { useScrollAnimation } from '@motion/useScrollAnimation';
import { isReducedMotion } from '@motion/reducedMotion';
import { cn } from '@lib/dom';

/**
 * "How a decision resolves" — the teaching core of the product, drawn as the
 * request's journey. The scrub is a reading aid, not a gate: with reduced motion
 * or no JavaScript every hop is simply visible.
 */
export function TraceSection(): React.JSX.Element {
  const sectionRef = useRef<HTMLDivElement | null>(null);

  useScrollAnimation({
    trigger: sectionRef,
    start: 'top 72%',
    end: 'bottom 72%',
    scrub: 0.7,
    disabled: isReducedMotion(),
    build: (timeline) => {
      timeline
        .from('[data-trace-line]', { scaleY: 0, transformOrigin: 'top center', ease: 'none' }, 0)
        .from(
          '[data-trace-hop]',
          { opacity: 0.32, y: 6, ease: 'none', stagger: 0.12 },
          0,
        );
    },
  });

  const deniedAt = TRACE_HOPS.find((hop) => hop.verdict === 'deny');

  return (
    <section aria-labelledby="trace-title" className="border-b border-[var(--line)] py-24 sm:py-28">
      <div ref={sectionRef} className="mx-auto max-w-[var(--shell-max)] px-[var(--shell-gutter)]">
        <div className="max-w-[64ch]">
          <p className="font-[family-name:var(--font-mono)] text-[11px] text-[var(--text-faint)]">
            02 — how a decision resolves
          </p>
          <h2
            id="trace-title"
            className="mt-5 font-[family-name:var(--font-display)] text-[clamp(1.9rem,3.4vw,2.9rem)] leading-[1.02] tracking-[-0.02em] text-[var(--text-primary)]"
          >
            A request does not fail. It fails somewhere.
          </h2>
          <p className="mt-5 max-w-[58ch] text-[14px] leading-relaxed text-[var(--text-secondary)]">
            Below is a real connection attempt modelled by the VPC and security-group consoles:
            a client on the internet asking a private instance for HTTPS. Follow the hops to see the
            exact component that ends the request.
          </p>
        </div>

        <div className="mt-14 grid gap-10 lg:grid-cols-[minmax(0,1fr)_20rem] lg:gap-16">
          <ol className="relative pl-8 sm:pl-10">
            <span
              aria-hidden
              className="absolute left-[7px] top-2 bottom-2 w-px bg-[var(--line)] sm:left-[9px]"
            />
            <span
              aria-hidden
              data-trace-line
              className="absolute left-[7px] top-2 bottom-2 w-px bg-[var(--color-signal-500)] sm:left-[9px]"
            />

            {TRACE_HOPS.map((hop) => (
              <li
                key={hop.id}
                data-trace-hop
                className="relative pb-9 last:pb-0"
                aria-label={`Step ${hop.step}: ${hop.name} — ${hop.verdict}`}
              >
                <span
                  aria-hidden
                  className={cn(
                    'absolute -left-8 top-1.5 block h-2 w-2 rounded-full ring-4 ring-[var(--surface-base)] sm:-left-10',
                    hop.verdict === 'allow'
                      ? 'bg-[var(--color-allow-400)]'
                      : 'bg-[var(--color-deny-400)]',
                  )}
                />
                <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                  <span className="font-[family-name:var(--font-mono)] text-[11px] text-[var(--text-faint)] tnum">
                    {hop.step}
                  </span>
                  <h3 className="text-[15px] font-medium text-[var(--text-primary)]">{hop.name}</h3>
                  <span
                    className={cn(
                      'font-[family-name:var(--font-mono)] text-[11px]',
                      hop.verdict === 'allow'
                        ? 'text-[var(--color-allow-300)]'
                        : 'text-[var(--color-deny-300)]',
                    )}
                  >
                    {hop.verdict === 'allow' ? 'passes' : 'stops here'}
                  </span>
                </div>
                <p className="mt-2 max-w-[64ch] text-[13.5px] leading-relaxed text-[var(--text-muted)]">
                  {hop.detail}
                </p>
              </li>
            ))}
          </ol>

          <aside className="lg:pt-2">
            <div className="rounded-[var(--radius-xl)] border border-[var(--line)] bg-[var(--surface-raised)] p-5">
              <p className="font-[family-name:var(--font-mono)] text-[11px] text-[var(--text-faint)]">
                verdict
              </p>
              <p className="mt-2 font-[family-name:var(--font-display)] text-[26px] leading-none text-[var(--color-deny-300)]">
                Denied
              </p>
              <p className="mt-3 text-[12.5px] leading-relaxed text-[var(--text-muted)]">
                {deniedAt
                  ? `Stopped at step ${deniedAt.step}, ${deniedAt.name.toLowerCase()}. The console reports the same trace, with the rule that would have allowed it.`
                  : 'Every hop allowed.'}
              </p>
              <div className="mt-5 border-t border-[var(--line-quiet)] pt-4">
                <p className="text-[12px] leading-relaxed text-[var(--text-faint)]">
                  Security groups are stateful: once the request is allowed in, the response is
                  allowed out without a matching outbound rule.
                </p>
              </div>
            </div>
          </aside>
        </div>
      </div>
    </section>
  );
}
