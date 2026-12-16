/**
 * The page atmosphere: the storm, behind every route.
 *
 * One fixed, non-interactive backdrop composed from the pieces in this folder —
 * the sky gradient, the hand-placed strata, the vignette and the grain — so the
 * consoles, the library, the scenarios and the workspace are the same place as
 * the landing journey instead of flat black rectangles.
 *
 * Rules this component keeps:
 *  - it renders no text, takes no pointer events and is `aria-hidden`, so it
 *    cannot be reached by the keyboard or announced by a screen reader;
 *  - the strata drift with the scroll position through the `--acp-depth` custom
 *    property, written at most once per frame from a passive listener. This is
 *    scroll-*linked*, never scroll-*hijacking*: the wheel, the keyboard and the
 *    scrollbar keep complete authority, and nothing is pinned or snapped;
 *  - with `parallax={false}` (reduced motion) the listener is never attached and
 *    the layer stays still;
 *  - it is a single composited layer: gradients and one 160px grain tile, no
 *    blur, no filter, no animation frame when the page is not scrolling.
 */
import { useEffect } from 'react';

import { cn } from '@lib/dom';
import { isReducedMotion, subscribeReducedMotion } from '@motion/reducedMotion';
import { GrainLayer } from './GrainLayer';
import { StrataLayer, type StrataBand } from './StrataLayer';
import { Vignette } from './Vignette';

/**
 * A quieter deck than the landing page's: five broad bands at low alpha, placed
 * so the strongest one sits under the page header and the rest are barely there.
 * Hand-placed, not random — a backdrop that re-rolls on every mount stops being
 * a place.
 */
const PAGE_BANDS: readonly StrataBand[] = [
  { top: 6, height: 16, alpha: 0.24 },
  { top: 26, height: 12, alpha: 0.16 },
  { top: 46, height: 18, alpha: 0.27 },
  { top: 68, height: 14, alpha: 0.18 },
  { top: 86, height: 16, alpha: 0.22 },
];

/** How far the brightest part of the backdrop sits from the top of the page. */
const DEEPEST_SCROLL = 6000;

export interface PageAtmosphereProps {
  /** Attach the scroll-linked drift. `false` under reduced motion. */
  readonly parallax?: boolean;
  readonly className?: string;
}

export function PageAtmosphere({ parallax = true, className }: PageAtmosphereProps): React.JSX.Element {
  useEffect(() => {
    if (!parallax || typeof window === 'undefined') return;

    const root = document.documentElement;
    let frame = 0;
    let last = -1;

    const update = (): void => {
      frame = 0;
      // Clamped so a very long page cannot slide the sky out of the frame, and
      // rounded so a smooth-scroll frame that moved half a pixel writes nothing.
      const depth = Math.round(Math.min(Math.max(window.scrollY, 0), DEEPEST_SCROLL));
      if (depth === last) return;
      last = depth;
      root.style.setProperty('--acp-depth', String(depth));
    };

    const onScroll = (): void => {
      if (frame) return;
      frame = window.requestAnimationFrame(update);
    };

    /** Attach the listener; returns the teardown, or `null` when motion is off. */
    const attach = (): (() => void) | null => {
      if (isReducedMotion()) return null;
      update();
      window.addEventListener('scroll', onScroll, { passive: true });
      window.addEventListener('resize', onScroll, { passive: true });
      return () => {
        window.removeEventListener('scroll', onScroll);
        window.removeEventListener('resize', onScroll);
        if (frame) window.cancelAnimationFrame(frame);
        frame = 0;
        last = -1;
        root.style.removeProperty('--acp-depth');
      };
    };

    let detach = attach();

    // The OS preference can flip mid-session: stop writing the offset rather than
    // leaving a value that the stylesheet then has to override.
    const unsubscribe = subscribeReducedMotion((reduced) => {
      if (reduced) {
        detach?.();
        detach = null;
      } else if (!detach) {
        detach = attach();
      }
    });

    return () => {
      unsubscribe();
      detach?.();
    };
  }, [parallax]);

  return (
    <div className={cn('acp-atmosphere', className)} aria-hidden="true">
      <div className="acp-atmosphere__sky" />
      <div className="acp-atmosphere__horizon" />
      <div className="acp-atmosphere__drift">
        <StrataLayer intensity="soft" bands={PAGE_BANDS} />
      </div>
      <Vignette strength="soft" className="acp-atmosphere__vignette" />
      <GrainLayer opacity={0.035} blend="normal" />
    </div>
  );
}
