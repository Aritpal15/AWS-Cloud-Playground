import { Suspense, lazy } from 'react';
import { Link } from 'react-router-dom';
import { ArrowDown, ArrowRight } from 'lucide-react';
import { APP, SAFETY_NOTICE } from '@lib/constants';
import { CloudDeckPoster } from '@three/fallback';

const CloudDeck = lazy(() => import('@three/CloudDeck'));

/**
 * The landing moment.
 *
 * One richly rendered thing (the cloud deck) and quiet chrome over it. The
 * headline sits in the calm upper band; the actions sit below it; the altitude
 * strip closes the frame.
 */
export function HeroSection(): React.JSX.Element {
  return (
    <section
      aria-labelledby="hero-title"
      className="relative isolate flex min-h-[calc(100dvh-3.5rem)] flex-col justify-between overflow-hidden border-b border-[var(--line)]"
    >
      <div className="absolute inset-0 -z-10">
        <Suspense fallback={<CloudDeckPoster />}>
          <CloudDeck className="h-full w-full" />
        </Suspense>
        <div
          aria-hidden
          className="absolute inset-0 bg-[linear-gradient(to_bottom,transparent_0%,color-mix(in_oklab,var(--color-ink-950)_55%,transparent)_58%,color-mix(in_oklab,var(--color-ink-950)_92%,transparent)_100%)]"
        />
      </div>

      <div className="mx-auto w-full max-w-[var(--shell-max)] px-[var(--shell-gutter)] pt-16 sm:pt-20">
        <p className="font-[family-name:var(--font-mono)] text-[11px] text-[var(--color-ink-200)]">
          aws · simulation studio
          <span aria-hidden className="px-2 text-[var(--color-ink-300)]">/</span>
          us-east-1
          <span aria-hidden className="px-2 text-[var(--color-ink-300)]">/</span>
          alt 1,240 m
        </p>

        <h1
          id="hero-title"
          className="mt-6 max-w-[20ch] font-[family-name:var(--font-display)] text-[clamp(2.9rem,7.4vw,6.4rem)] leading-[0.9] tracking-[-0.028em] text-[var(--color-ink-0)]"
        >
          A cloud you are allowed to break.
        </h1>

        <p className="mt-7 max-w-[56ch] text-[clamp(0.98rem,1.5vw,1.15rem)] leading-relaxed text-[var(--color-ink-150)]">
          Six working AWS consoles that evaluate what you build rather than what you click. Every
          subnet, rule and policy resolves to an answer you can read back.
        </p>

        <div className="mt-9 flex flex-wrap items-center gap-3">
          <Link
            to="/labs/s3"
            className="group inline-flex items-center gap-2.5 rounded-[var(--radius-md)] bg-[var(--color-ink-0)] px-5 py-2.5 text-[13.5px] font-medium text-[var(--color-ink-950)] transition-colors duration-[120ms] ease-[var(--ease-storm)] hover:bg-[var(--color-ink-50)]"
          >
            Start a simulation
            <ArrowRight
              aria-hidden
              size={15}
              strokeWidth={1.7}
              className="transition-transform duration-[220ms] ease-[var(--ease-storm)] group-hover:translate-x-0.5"
            />
          </Link>
          <Link
            to="/labs"
            className="inline-flex items-center gap-2 rounded-[var(--radius-md)] border border-[color-mix(in_oklab,var(--color-ink-0)_26%,transparent)] px-5 py-2.5 text-[13.5px] text-[var(--color-ink-0)] transition-colors duration-[120ms] ease-[var(--ease-storm)] hover:bg-[color-mix(in_oklab,var(--color-ink-0)_10%,transparent)]"
          >
            All six consoles
          </Link>
        </div>

        {/* What the primary action actually opens: a readout, not a promise. */}
        <p className="mt-4 flex flex-wrap items-center gap-x-2.5 gap-y-1 font-[family-name:var(--font-mono)] text-[11px] text-[var(--text-muted)]">
          <span>amazon s3</span>
          <span aria-hidden className="text-[var(--color-ink-400)]">·</span>
          <span className="tnum">20 min</span>
          <span aria-hidden className="text-[var(--color-ink-400)]">·</span>
          <span>starts with a real exposure</span>
          <span aria-hidden className="text-[var(--color-ink-400)]">·</span>
          <span>no account</span>
        </p>

        <p className="mt-8 max-w-[44ch] text-[11.5px] leading-relaxed text-[var(--text-faint)]">
          {SAFETY_NOTICE}
        </p>
      </div>

      <div className="mx-auto flex w-full max-w-[var(--shell-max)] items-end justify-between gap-6 px-[var(--shell-gutter)] pb-6">
        <a
          href="#premise"
          className="group inline-flex items-center gap-2 text-[11.5px] text-[var(--text-faint)] transition-colors duration-[120ms] hover:text-[var(--color-ink-100)]"
        >
          <ArrowDown
            aria-hidden
            size={13}
            strokeWidth={1.5}
            className="transition-transform duration-[220ms] ease-[var(--ease-storm)] group-hover:translate-y-0.5"
          />
          Scroll to read the premise
        </a>
        <p className="hidden font-[family-name:var(--font-mono)] text-[11px] text-[var(--text-muted)] sm:block">
          {APP.version} · {APP.license}
        </p>
      </div>
    </section>
  );
}

