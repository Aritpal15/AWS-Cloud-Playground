/**
 * Scoped, self-cleaning GSAP.
 *
 * Every animation in this project is created inside one of these contexts, and
 * every context is reverted on unmount. `gsap.context().revert()` kills the
 * tweens, reverts every inline style they wrote **and** kills the ScrollTrigger
 * instances created inside it — which is the only reliable way to avoid
 * ScrollTriggers surviving a route change and measuring detached nodes.
 *
 * Rules enforced by review:
 *  - no `gsap.to()` / `gsap.from()` / `ScrollTrigger.create()` outside a context;
 *  - the setup function must not reach outside `options.scope` by selector;
 *  - anything created in a *callback* (pointer, timer) goes through
 *    `contextSafe` so it is reverted with the rest.
 */
import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';

import { createTimeline, ensureRegistered, gsap } from './gsap';
import { isReducedMotion, subscribeReducedMotion } from './reducedMotion';

/** Shorthands handed to the setup function. */
export interface GsapContextApi {
  /** The scoping element, if the caller passed a ref. */
  readonly root: HTMLElement | null;
  /** `true` when the entrance should be skipped entirely. */
  readonly reduced: boolean;
  /** A project-default timeline: storm ease, 480ms, created inside the context. */
  timeline: (vars?: gsap.TimelineVars) => gsap.core.Timeline;
  /**
   * Wrap a callback so animations it creates belong to this context and are
   * reverted on unmount. Also no-ops after teardown, so a late pointer event
   * cannot animate a detached node.
   */
  contextSafe: <Args extends unknown[]>(
    callback: (...args: Args) => void,
  ) => (...args: Args) => void;
}

/** Return an optional cleanup from the setup; it runs before `revert()`. */
export type GsapSetup = (api: GsapContextApi) => void | (() => void);

export interface UseGsapContextOptions {
  /** Scope element. Selector text inside setup is resolved inside it. */
  scope?: RefObject<HTMLElement | null>;
  /** Re-run (and revert the previous run) whenever these change. */
  dependencies?: readonly unknown[];
  /** Set `false` to tear the context down without unmounting. */
  enabled?: boolean;
  /**
   * When reduced motion is requested the setup is skipped, which leaves the
   * content in its natural, final, visible state — the correct fallback for a
   * progressive-enhancement entrance. Set `true` only when the setup *is* the
   * static state.
   */
  runWhenReduced?: boolean;
  /** Opt out of re-running when the OS motion preference flips. */
  ignoreMotionPreferenceChanges?: boolean;
}

/* `useLayoutEffect` warns during SSR; this keeps the hook isomorphic. */
const useIsomorphicLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect;

/* Stable identity: a new `[]` every render would re-run the effect each render. */
const EMPTY_DEPS: readonly unknown[] = [];

export function useGsapContext(setup: GsapSetup, options: UseGsapContextOptions = {}): void {
  const { scope, enabled = true, runWhenReduced = false, ignoreMotionPreferenceChanges = false } =
    options;
  const dependencies = options.dependencies ?? EMPTY_DEPS;

  // Latest setup, without forcing the effect to re-run on every render.
  const setupRef = useRef(setup);
  useIsomorphicLayoutEffect(() => {
    setupRef.current = setup;
  });

  // Re-render when the OS preference flips so the effect re-evaluates.
  const [motionEpoch, setMotionEpoch] = useState(0);
  useEffect(() => {
    if (ignoreMotionPreferenceChanges) return;
    return subscribeReducedMotion(() => setMotionEpoch((epoch) => epoch + 1));
  }, [ignoreMotionPreferenceChanges]);

  const reduced = ignoreMotionPreferenceChanges ? false : isReducedMotion();

  useIsomorphicLayoutEffect(() => {
    if (!enabled) return;
    if (reduced && !runWhenReduced) return;

    ensureRegistered();
    const root = scope?.current ?? null;

    let reverted = false;
    let setupCleanup: (() => void) | undefined;
    let ctx: gsap.Context | null = null;

    ctx = gsap.context(() => {
      const api: GsapContextApi = {
        root,
        reduced,
        timeline: (vars?: gsap.TimelineVars) => createTimeline(vars),
        contextSafe:
          <Args extends unknown[]>(callback: (...args: Args) => void) =>
          (...args: Args): void => {
            if (reverted) return;
            ctx?.add(() => callback(...args));
          },
      };

      const result = setupRef.current(api);
      if (typeof result === 'function') setupCleanup = result;
    }, root ?? undefined);

    return () => {
      reverted = true;
      try {
        setupCleanup?.();
      } finally {
        ctx?.revert();
        ctx = null;
      }
    };
    // `reduced` and `motionEpoch` are the motion-preference re-run triggers.
  }, [enabled, reduced, motionEpoch, ignoreMotionPreferenceChanges, scope, ...dependencies]);
}

export { gsap };
