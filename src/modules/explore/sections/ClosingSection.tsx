import { Link } from 'react-router-dom';
import { GALLERY_STATS } from '../content';
import { APP, SAFETY_NOTICE } from '@lib/constants';

/**
 * Closing section: the frame ends where it started, on the altitude strip, with
 * one decision left to make.
 */
export function ClosingSection(): React.JSX.Element {
  return (
    <section aria-labelledby="closing-title" className="py-24 sm:py-28">
      <div className="mx-auto max-w-[var(--shell-max)] px-[var(--shell-gutter)]">
        <div
          data-reveal-item
          className="rounded-[var(--radius-3xl)] border border-[var(--line)] bg-[var(--surface-raised-gradient)] px-6 py-12 sm:px-12 sm:py-16"
        >
          <div className="grid gap-10 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-end">
            <div>
              <p className="font-[family-name:var(--font-mono)] text-[11px] text-[var(--text-faint)]">
                05 — begin
              </p>
              <h2
                id="closing-title"
                className="mt-5 max-w-[24ch] font-[family-name:var(--font-display)] text-[clamp(2rem,4.4vw,3.6rem)] leading-[0.96] tracking-[-0.025em] text-[var(--text-primary)]"
              >
                Start with a bucket. Leave with a route table you understand.
              </h2>
              <p className="mt-5 max-w-[54ch] text-[14px] leading-relaxed text-[var(--text-secondary)]">
                Every console starts from a working configuration with a real problem in it. Change
                one thing, read the verdict, change it back.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <Link
                to="/labs"
                className="inline-flex items-center rounded-[var(--radius-md)] bg-[var(--color-ink-0)] px-5 py-2.5 text-[13.5px] font-medium text-[var(--color-ink-950)] transition-colors duration-[120ms] hover:bg-[var(--color-ink-50)]"
              >
                Open Cloud Labs
              </Link>
              <Link
                to="/scenarios"
                className="inline-flex items-center rounded-[var(--radius-md)] border border-[var(--line-strong)] px-5 py-2.5 text-[13.5px] text-[var(--text-primary)] transition-colors duration-[120ms] hover:bg-[var(--surface-control)]"
              >
                Try a scenario
              </Link>
            </div>
          </div>

          <dl className="mt-12 grid grid-cols-2 gap-x-6 gap-y-8 border-t border-[var(--line)] pt-8 sm:grid-cols-4">
            {GALLERY_STATS.map((stat) => (
              <div key={stat.label}>
                <dt className="text-[11.5px] text-[var(--text-faint)]">{stat.label}</dt>
                <dd className="mt-1 font-[family-name:var(--font-display)] text-[28px] leading-none text-[var(--text-primary)] tnum">
                  {stat.value}
                </dd>
              </div>
            ))}
          </dl>
        </div>

        <p className="mt-8 max-w-[62ch] text-[11.5px] leading-relaxed text-[var(--text-faint)]">
          {SAFETY_NOTICE} {APP.name} is released under {APP.license}.
        </p>
      </div>
    </section>
  );
}
