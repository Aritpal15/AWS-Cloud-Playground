import { useEffect, useState, type ReactNode } from 'react';
import { useReducedMotionState } from '@motion/useReducedMotionState';
import { cn } from '@lib/dom';
import { SkeletonRegion } from './SkeletonRegion';

/**
 * Matches the 220ms enter duration in `docs/DESIGN.md`. The fade is the only
 * movement in the swap: opacity, never height.
 */
const FADE_MS = 220;

/** The floor that keeps a fast load from flashing a skeleton for 40ms. */
const DEFAULT_MIN_VISIBLE_MS = 320;

export interface SkeletonSwapProps {
  /** Flip to `true` when the real content is available. */
  readonly ready: boolean;
  /** Status label announced while the skeleton is up. Defaults to `Loading`. */
  readonly label?: string;
  readonly skeleton: ReactNode;
  readonly children: ReactNode;
  /**
   * Minimum time the skeleton stays up before the content is revealed, counted
   * from mount. Defaults to 320ms.
   */
  readonly minVisibleMs?: number;
  readonly className?: string;
}

/**
 * Progressive loading: skeleton first, real content when it exists.
 *
 * Three phases, all driven by two timers and no polling:
 *
 *   1. `loading`  — `ready` is false, the skeleton owns the flow.
 *   2. `holding`  — `ready` flipped, but the skeleton has been visible for less
 *                   than `minVisibleMs`. The content is mounted, veiled at
 *                   opacity 0 and `inert`, so its own effects start while the
 *                   eye is still on the skeleton.
 *   3. `revealing`— the content fades in over 220ms while the skeleton fades
 *                   out, then the skeleton unmounts.
 *
 * The tradeoffs, deliberately chosen:
 *
 *   - The floor holds content back for up to `minVisibleMs` even when it is
 *     ready. That delay is the whole point — a skeleton that appears and
 *     vanishes in one frame is worse than no skeleton — so it is measured from
 *     mount, never added after readiness. A swap that mounts already `ready`
 *     therefore shows its children immediately, with no hold at all.
 *   - Both trees are mounted for the 220ms fade, which costs a few hundred bytes
 *     of DOM and one extra composited layer. The alternative — unmounting the
 *     skeleton first — cannot cross-fade.
 *   - Once `ready`, the content takes over the flow and the skeleton becomes an
 *     absolutely positioned overlay. The page therefore settles to the real
 *     height at `ready` rather than at reveal; that only shifts anything if the
 *     skeleton's reserved height disagrees with the content's.
 *   - Under `prefers-reduced-motion: reduce` this becomes a plain wrapper: no
 *     fade, no floor, children immediately, no `data-motion` animation anywhere
 *     inside. A reduced-motion user sees a one-frame skeleton on a fast load
 *     instead, which is the price of honouring the preference.
 *   - `minVisibleMs` only guards the first load of a mounted swap. Re-entering
 *     loading later (a refetch) shows the skeleton again but does not re-hold,
 *     so a refresh never re-delays content that is already known.
 */
export function SkeletonSwap({
  ready,
  label = 'Loading',
  skeleton,
  children,
  minVisibleMs = DEFAULT_MIN_VISIBLE_MS,
  className,
}: SkeletonSwapProps): React.JSX.Element {
  const reduced = useReducedMotionState();

  // Decided once, at mount: a swap that starts ready never showed a skeleton, so
  // there is nothing to protect from a flash.
  const [holdRequired] = useState(() => !ready);
  const [holdElapsed, setHoldElapsed] = useState(false);
  const [fadeDone, setFadeDone] = useState(false);

  // The floor runs from mount, whether or not the content has arrived: a slow
  // load has already satisfied it by the time `ready` flips.
  useEffect(() => {
    if (reduced || !holdRequired) return;
    const id = setTimeout(() => setHoldElapsed(true), Math.max(0, minVisibleMs));
    return () => clearTimeout(id);
  }, [reduced, holdRequired, minVisibleMs]);

  const revealed = ready && (reduced || !holdRequired || holdElapsed);

  // Only used to unmount the outgoing skeleton once its fade has finished.
  useEffect(() => {
    if (!revealed || reduced) return;
    const id = setTimeout(() => setFadeDone(true), FADE_MS);
    return () => clearTimeout(id);
  }, [revealed, reduced]);

  const skeletonMounted = !revealed || (!reduced && !fadeDone);

  return (
    <div
      className={cn('acp-skeleton-swap', className)}
      data-ready={ready ? 'true' : 'false'}
      data-motion={reduced ? 'static' : 'animated'}
    >
      {skeletonMounted ? (
        <div
          className="acp-skeleton-swap__layer acp-skeleton-swap__layer--skeleton"
          data-state={revealed ? 'leaving' : 'loading'}
          // Once the content is on screen the status region goes away too, so a
          // swap never carries two live regions and never announces "Loading"
          // over loaded content.
          aria-hidden={revealed ? 'true' : undefined}
        >
          <SkeletonRegion label={label}>{skeleton}</SkeletonRegion>
        </div>
      ) : null}

      {ready ? (
        <div
          className="acp-skeleton-swap__layer acp-skeleton-swap__layer--content"
          data-state={revealed ? 'in' : 'held'}
          aria-hidden={revealed ? undefined : 'true'}
          // Veiled content is not focusable and not clickable; `inert` keeps the
          // keyboard from landing in something the user cannot see.
          inert={!revealed}
        >
          {children}
        </div>
      ) : null}
    </div>
  );
}
