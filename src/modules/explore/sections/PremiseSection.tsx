import { useRef } from 'react';
import { PREMISE_POINTS } from '../content';
import { revealOnEnter } from '@motion/reveal';
import { useGsapContext } from '@motion/useGsapContext';

/**
 * The premise. Editorial, not a feature grid: one claim, then three rows that
 * each describe a mechanism the product actually implements.
 */
export function PremiseSection(): React.JSX.Element {
  const scopeRef = useRef<HTMLElement | null>(null);

  useGsapContext(
    ({ root }) => {
      if (!root) return;
      const revealables = root.querySelectorAll<HTMLElement>('[data-reveal]');
      const cleanups = Array.from(revealables).map((element) =>
        revealOnEnter(element, { distance: 12, duration: 0.28, stagger: 0.04 }),
      );
      return () => cleanups.forEach((cleanup) => cleanup());
    },
    { scope: scopeRef },
  );

  return (
    <section
      id="premise"
      ref={scopeRef}
      aria-labelledby="premise-title"
      className="border-b border-[var(--line)] py-24 sm:py-28"
    >
      <div className="mx-auto max-w-[var(--shell-max)] px-[var(--shell-gutter)]">
        <div className="grid gap-12 lg:grid-cols-[minmax(0,26rem)_minmax(0,1fr)] lg:gap-20">
          <div data-reveal>
            <p className="font-[family-name:var(--font-mono)] text-[11px] text-[var(--text-faint)]">
              01 — the premise
            </p>
            <h2
              id="premise-title"
              className="mt-5 font-[family-name:var(--font-display)] text-[clamp(1.9rem,3.4vw,2.9rem)] leading-[1.02] tracking-[-0.02em] text-[var(--text-primary)]"
            >
              Most AWS tutorials show you a diagram. This one lets you get it wrong.
            </h2>
            <p className="mt-5 max-w-[46ch] text-[14px] leading-relaxed text-[var(--text-secondary)]">
              Reading about a route table does not teach you a route table. Building one that quietly
              sends your private subnet to the internet does.
            </p>
          </div>

          <ol className="border-t border-[var(--line)]">
            {PREMISE_POINTS.map((point, index) => (
              <li
                key={point.id}
                data-reveal
                className="grid grid-cols-[2.5rem_1fr] gap-x-5 gap-y-2 border-b border-[var(--line)] py-7 sm:grid-cols-[3rem_14rem_1fr]"
              >
                <span className="pt-1 font-[family-name:var(--font-mono)] text-[11px] text-[var(--text-faint)] tnum">
                  {String(index + 1).padStart(2, '0')}
                </span>
                <h3 className="text-[15px] font-medium text-[var(--text-primary)]">{point.label}</h3>
                <p className="col-span-2 max-w-[62ch] text-[13.5px] leading-relaxed text-[var(--text-muted)] sm:col-span-1 sm:pt-0">
                  {point.detail}
                </p>
              </li>
            ))}
          </ol>
        </div>
      </div>
    </section>
  );
}
