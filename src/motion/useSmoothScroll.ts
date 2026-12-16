/**
 * Smooth scroll — Lenis on the window, driven by the GSAP ticker.
 *
 * This is the "standard" Lenis ↔ ScrollTrigger integration: Lenis scrolls the
 * document itself, ScrollTrigger keeps measuring `window.scrollY`, and the one
 * thing that must not be forgotten is that every Lenis frame has to tell
 * ScrollTrigger the position changed. Doing it from `gsap.ticker` means there
 * is exactly one rAF loop on the page for both animation systems, and GSAP's
 * lag smoothing cannot fight Lenis for the clock.
 *
 * Hard guarantees:
 *  - **one** `Lenis` instance for the whole application, reference-counted, so a
 *    React StrictMode double-mount or a second provider cannot create a second
 *    loop;
 *  - no `scrollerProxy`: Lenis owns the native scrollbar, so ScrollTrigger needs
 *    no proxy and reduced-motion users keep completely native scrolling;
 *  - a complete no-op under `prefers-reduced-motion: reduce`, including after
 *    the preference flips mid-session (the instance is destroyed, not paused);
 *  - `destroy()` on teardown removes the ticker function, the scroll listener
 *    and Lenis's own listeners.
 */
import { useEffect, useLayoutEffect } from 'react';
import Lenis from 'lenis';

import { ScrollTrigger, ensureRegistered, gsap } from './gsap';
import { isReducedMotion, subscribeReducedMotion } from './reducedMotion';
import { refreshSections } from './sectionTransition';

/* `useLayoutEffect` warns during SSR; this keeps the hook isomorphic. */
const useIsomorphicLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect;

/** Wheel smoothing. Higher = closer to the wheel; 1 would disable smoothing. */
const DEFAULT_LERP = 0.1;

export interface SmoothScrollOptions {
  /** Wheel multiplier. Default 1. */
  wheelMultiplier?: number;
  /** Linear interpolation strength, 0–1. Default 0.1. */
  lerp?: number;
  /** Leave the instance alive but ignore wheel input. */
  enabled?: boolean;
}

export interface SmoothScrollHandle {
  /** Current smoothed scroll position in px. */
  scroll: number;
  /** Current velocity in px/frame; feeds the cloud deck's drift. */
  velocity: number;
  readonly isSmooth: boolean;
  readonly isStopped: boolean;
}

let lenis: Lenis | null = null;
let references = 0;
let tickerFunction: ((time: number) => void) | null = null;
let detachScrollListener: (() => void) | null = null;
const handle: SmoothScrollHandle = {
  scroll: 0,
  velocity: 0,
  get isSmooth() {
    return lenis?.isSmooth ?? false;
  },
  get isStopped() {
    return lenis?.isStopped ?? true;
  },
};

/**
 * The single scroll clock. `time` arrives in seconds; Lenis wants milliseconds.
 * ScrollTrigger is notified through the instance's `scroll` event (see
 * `createInstance`) rather than here, so a frame costs one update, not two.
 */
function tick(time: number): void {
  if (!lenis) return;
  lenis.raf(time * 1000);
  handle.scroll = lenis.scroll;
  handle.velocity = lenis.velocity;
}

function createInstance(options: SmoothScrollOptions): Lenis {
  ensureRegistered();

  const instance = new Lenis({
    // Lenis on window with the native scrollbar: no scrollerProxy anywhere.
    wrapper: window,
    content: document.documentElement,
    eventsTarget: window,
    smoothWheel: true,
    // Touch keeps native momentum: 1:1 finger tracking, no hijack on mobile.
    syncTouch: false,
    lerp: options.lerp ?? DEFAULT_LERP,
    wheelMultiplier: options.wheelMultiplier ?? 1,
    autoRaf: false, // gsap.ticker is the only clock
    anchors: false, // hash navigation stays instant for keyboard users
    autoResize: true,
    // Lenis's own reduced-motion handling is redundant here — we destroy the
    // instance instead of merely pausing it — but it is a useful backstop.
    respectReducedMotion: true,
  });

  const updateFromScroll = (): void => {
    ScrollTrigger.update();
  };
  detachScrollListener = instance.on('scroll', updateFromScroll);

  // lagSmoothing(0) is required: GSAP normally clamps large deltas, which would
  // make Lenis' own interpolation stutter after the tab regains focus.
  gsap.ticker.lagSmoothing(0);
  tickerFunction = tick;
  gsap.ticker.add(tickerFunction);

  return instance;
}

function destroyInstance(): void {
  if (tickerFunction) {
    gsap.ticker.remove(tickerFunction);
    tickerFunction = null;
  }
  detachScrollListener?.();
  detachScrollListener = null;
  if (lenis) {
    lenis.destroy();
    lenis = null;
  }
  handle.scroll = 0;
  handle.velocity = 0;
}

function acquire(options: SmoothScrollOptions): void {
  if (typeof window === 'undefined') return;
  if (isReducedMotion()) return; // no-op under reduced motion
  references += 1;
  if (references === 1) lenis = createInstance(options);
  lenis?.start();
}

function release(): void {
  if (references === 0) return;
  references -= 1;
  if (references === 0) destroyInstance();
}

/** The live instance, or `null` when smooth scrolling is off. */
export function getSmoothScroll(): SmoothScrollHandle | null {
  return lenis ? handle : null;
}

/** Scroll to an element / offset through Lenis when it exists, natively if not. */
export function scrollToTarget(target: string | Element | number, offset = 0): void {
  if (typeof window === 'undefined') return;
  if (lenis) {
    lenis.scrollTo(target, { offset });
    return;
  }
  // Reduced motion / no Lenis: immediate, native, keyboard-equivalent scrolling.
  const element =
    typeof target === 'string'
      ? document.querySelector(target)
      : typeof target === 'number'
        ? null
        : target;
  if (typeof target === 'number') {
    window.scrollTo({ top: target + offset });
  } else if (element) {
    const top = element.getBoundingClientRect().top + window.scrollY + offset;
    window.scrollTo({ top });
  }
}

/**
 * Re-measure after a route change: Lenis re-reads the document height and every
 * ScrollTrigger recomputes its start/end on the new layout.
 */
export function refreshSmoothScroll(): void {
  if (typeof window === 'undefined') return;
  lenis?.resize();
  refreshSections();
}

/**
 * Mount the one smooth-scroll instance.
 *
 * Call once, from the app's motion provider. Safe to call in several places:
 * the instance is reference-counted, so the loop still exists only once.
 */
export function useSmoothScroll(options: SmoothScrollOptions = {}): void {
  const { enabled = true, lerp, wheelMultiplier } = options;

  useEffect(() => {
    if (!enabled) return;

    let active = false;
    const start = (): void => {
      if (active) return;
      active = true;
      acquire({ lerp, wheelMultiplier });
    };
    const stop = (): void => {
      if (!active) return;
      active = false;
      release();
    };

    start();

    // The OS preference can flip at any time; honour it without a reload.
    const unsubscribe = subscribeReducedMotion((reduced) => {
      if (reduced) stop();
      else if (enabled) start();
    });

    return () => {
      unsubscribe();
      stop();
    };
  }, [enabled, lerp, wheelMultiplier]);
}

/**
 * Refresh on route change. Pass the router key (usually `location.pathname`):
 * whenever it changes, the document height and every trigger are re-measured
 * once, after the new screen has painted.
 */
export function useScrollRefresh(routeKey: string | number | undefined): void {
  useIsomorphicLayoutEffect(() => {
    if (typeof window === 'undefined') return;
    // Wait a frame so the new route's DOM exists before measuring it.
    const frame = window.requestAnimationFrame(() => refreshSmoothScroll());
    return () => window.cancelAnimationFrame(frame);
  }, [routeKey]);
}
