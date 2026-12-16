/**
 * Hook form of a scroll-driven timeline.
 *
 * The ScrollTrigger always sits on the timeline itself (never on a child tween,
 * which silently stops working once nested), it is created inside a
 * `gsap.context()` that is reverted on unmount, and it does not exist at all
 * under `prefers-reduced-motion: reduce`.
 */
import type { RefObject } from 'react';

import type { GsapContextApi } from './useGsapContext';
import { useGsapContext } from './useGsapContext';

export interface ScrollAnimationOptions {
  /** Element whose travel through the viewport drives the timeline. */
  trigger: RefObject<HTMLElement | null>;
  /** ScrollTrigger start, e.g. `top 80%`. Default `top bottom`. */
  start?: string | number | (() => string | number);
  /** ScrollTrigger end, e.g. `bottom top`. Default `bottom top`. */
  end?: string | number | (() => string | number);
  /** Tie progress to scroll. Prefer a number (~0.8) so it eases, not snaps. */
  scrub?: boolean | number;
  /** Pin the trigger. Never used together with snap, anywhere. */
  pin?: boolean;
  /** `play none none none` by default; entrances do not replay on scroll-up. */
  toggleActions?: string;
  /** Kill the trigger after its end is reached. */
  once?: boolean;
  /** Set `false` to keep the DOM but drop the animation (e.g. narrow screens). */
  disabled?: boolean;
  /** Named trigger, so a route change can kill it by id. */
  id?: string;
  /** Build the timeline. Everything it creates is reverted on unmount. */
  build: (timeline: gsap.core.Timeline, api: GsapContextApi) => void;
  /** Re-run when these change. */
  dependencies?: readonly unknown[];
}

export function useScrollAnimation(options: ScrollAnimationOptions): void {
  const {
    trigger,
    start,
    end,
    scrub,
    pin,
    toggleActions = 'play none none none',
    once,
    disabled = false,
    id,
    build,
    dependencies,
  } = options;

  useGsapContext(
    (api) => {
      const element = trigger.current;
      if (!element) return;

      const timeline = api.timeline({
        scrollTrigger: {
          trigger: element,
          start,
          end,
          scrub,
          pin,
          toggleActions: scrub ? undefined : toggleActions,
          once,
          ...(id ? { id } : {}),
          // Enforcement, not configuration: nothing in this product snaps.
          snap: undefined,
          invalidateOnRefresh: true,
        },
      });

      build(timeline, api);
    },
    { enabled: !disabled, dependencies: [trigger, ...(dependencies ?? [])], scope: trigger },
  );
}

