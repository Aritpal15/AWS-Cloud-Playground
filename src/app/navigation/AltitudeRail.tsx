import { useEffect, useRef } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import { cn } from '@lib/dom';
import { NAV_ITEMS, sectionFromPath } from './navigation-model';

/**
 * The altitude rail — the navigation's signature.
 *
 * A single hairline instrument scale on the right edge. Five ticks, one per
 * section; the current tick lengthens and takes the signal colour, a needle
 * tracks reading position, and the label is revealed on hover or focus so the
 * chrome stays quiet for the rest of the screen.
 *
 * Hidden below the `lg` breakpoint, where the mobile sheet takes over.
 */
export function AltitudeRail(): React.JSX.Element {
  const { pathname } = useLocation();
  const active = sectionFromPath(pathname);
  const railRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const rail = railRef.current;
    if (!rail) return;

    let frame = 0;
    let lastValue = -1;

    const update = (): void => {
      frame = 0;
      const doc = document.documentElement;
      const max = doc.scrollHeight - window.innerHeight;
      const ratio = max > 0 ? Math.min(1, Math.max(0, doc.scrollTop / max)) : 0;
      // One decimal is enough for a 1px needle and avoids style writes per pixel.
      const rounded = Math.round(ratio * 1000) / 1000;
      if (rounded === lastValue) return;
      lastValue = rounded;
      rail.style.setProperty('--rail-progress', String(rounded));
    };

    const onScroll = (): void => {
      if (frame) return;
      frame = window.requestAnimationFrame(update);
    };

    update();
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, [pathname]);

  return (
    <aside
      aria-label="Section navigation"
      // Only from `xl` up: that is the first breakpoint where the 3.2vw gutter
      // (40px at 1440) is wider than the rail, so the rail sits in the margin
      // instead of on top of the workspace panels.
      className="pointer-events-none fixed inset-y-0 right-0 z-30 hidden w-9 xl:flex xl:items-center"
    >
      <div ref={railRef} className="pointer-events-auto relative flex h-full w-full items-center">
        <span aria-hidden className="absolute right-5 top-24 bottom-24 w-px bg-[var(--line)]" />
        {/* Needle: reading position along the current document. */}
        <span
          aria-hidden
          className="absolute right-[15px] top-24 h-px w-[9px] bg-[var(--color-signal-300)] transition-opacity duration-[220ms] ease-[var(--ease-storm)]"
          style={{
            transform: 'translateY(calc(var(--rail-progress, 0) * (100% - 0px)))',
            opacity: 0.9,
          }}
        />

        <ul className="relative flex w-full flex-col items-end justify-center gap-9 pr-5">
          {NAV_ITEMS.map((item, index) => {
            const isActive = item.id === active;
            return (
              <li key={item.id} className="group relative flex w-full justify-end">
                <NavLink
                  to={item.path}
                  aria-current={isActive ? 'page' : undefined}
                  className="relative flex h-6 items-center justify-end outline-offset-4"
                  aria-label={`${item.label} — section ${index + 1} of ${NAV_ITEMS.length}`}
                >
                  <span
                    aria-hidden
                    className={cn(
                      'absolute right-0 top-1/2 h-px -translate-y-1/2 transition-all duration-[220ms] ease-[var(--ease-storm)]',
                      isActive
                        ? 'w-5 bg-[var(--color-signal-300)]'
                        : 'w-2 bg-[var(--color-ink-400)] group-hover:w-3.5 group-hover:bg-[var(--color-ink-200)]',
                    )}
                  />
                  <span
                    className={cn(
                      'pointer-events-none absolute right-8 whitespace-nowrap rounded-[var(--radius-sm)] border border-[var(--line)] bg-[var(--surface-panel)] px-2 py-1 text-[11px] text-[var(--text-secondary)] opacity-0 transition-opacity duration-[120ms] ease-[var(--ease-storm)] group-hover:opacity-100 group-focus-visible:opacity-100',
                    )}
                  >
                    {item.label}
                  </span>
                </NavLink>
              </li>
            );
          })}
        </ul>
      </div>
    </aside>
  );
}
