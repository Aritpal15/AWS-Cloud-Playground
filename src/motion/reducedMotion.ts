/**
 * The single source of truth for `prefers-reduced-motion`.
 *
 * Everything that moves — GSAP, Lenis, the three.js scenes, the SVG topology
 * pulses — asks this module, and nothing else calls `window.matchMedia` for
 * motion. `src/lib/dom.ts` keeps a synchronous one-shot helper for legacy call
 * sites; this module is the one that also *reacts* when the user flips the OS
 * setting mid-session, which is the case that leaks animation loops.
 *
 * No React, no DOM types beyond `MediaQueryList`, so `src/three` can import it.
 */

export const REDUCED_MOTION_QUERY = '(prefers-reduced-motion: reduce)';

export type ReducedMotionListener = (reduced: boolean) => void;

let queryList: MediaQueryList | null = null;
let mediaListenerAttached = false;
const listeners = new Set<ReducedMotionListener>();

function canQuery(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function';
}

function getQueryList(): MediaQueryList | null {
  if (!canQuery()) return null;
  if (queryList) return queryList;
  try {
    queryList = window.matchMedia(REDUCED_MOTION_QUERY);
  } catch {
    queryList = null;
  }
  return queryList;
}

function notify(event: MediaQueryListEvent): void {
  const reduced = event.matches;
  // Copy first: a listener may unsubscribe itself while we are iterating.
  for (const listener of [...listeners]) {
    try {
      listener(reduced);
    } catch {
      // A broken listener must not stop the others from being told.
    }
  }
}

function attachMediaListener(): void {
  const list = getQueryList();
  if (!list || mediaListenerAttached) return;
  if (typeof list.addEventListener === 'function') {
    list.addEventListener('change', notify);
    mediaListenerAttached = true;
  }
}

function detachMediaListener(): void {
  const list = queryList;
  if (!list || !mediaListenerAttached) return;
  if (typeof list.removeEventListener === 'function') {
    list.removeEventListener('change', notify);
  }
  mediaListenerAttached = false;
}

/**
 * `true` when the user asked the OS to reduce motion.
 *
 * Read live off the cached `MediaQueryList` so a setting changed while the tab
 * was in the background is honoured on the next call.
 */
export function isReducedMotion(): boolean {
  const list = getQueryList();
  return list ? list.matches : false;
}

/**
 * Subscribe to reduced-motion changes. Returns an idempotent unsubscribe.
 *
 * The listener fires only on change; read `isReducedMotion()` for the current
 * value. Safe to call without a DOM: it returns a no-op and never fires.
 */
export function subscribeReducedMotion(listener: ReducedMotionListener): () => void {
  if (!canQuery()) return () => undefined;

  listeners.add(listener);
  attachMediaListener();

  let active = true;
  return () => {
    if (!active) return;
    active = false;
    listeners.delete(listener);
    if (listeners.size === 0) detachMediaListener();
  };
}

/**
 * Run `fn` when motion is allowed, or call `onReduced` instead.
 * The reduced branch is the caller's "render the static thing" path.
 */
export function withMotionPreference<T>(
  fn: () => T,
  onReduced: () => T,
  reduced: boolean = isReducedMotion(),
): T {
  return reduced ? onReduced() : fn();
}

/** Test hook: forget the cached media query and every subscriber. */
export function resetReducedMotionCache(): void {
  detachMediaListener();
  listeners.clear();
  queryList = null;
}
