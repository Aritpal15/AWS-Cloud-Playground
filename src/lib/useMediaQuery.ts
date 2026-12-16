import { useCallback, useSyncExternalStore } from 'react';
import { prefersReducedMotion } from './dom';

/**
 * Subscribe to a media query without layout thrash.
 *
 * `useSyncExternalStore` rather than state-in-effect: the media query list *is*
 * an external store, so React reads it during render, re-reads it on every
 * change event, and no effect ever sets state (which would cause a second
 * render pass on mount and trip `react-hooks/set-state-in-effect`).
 *
 * `prefers-reduced-motion` is read through `useReducedMotion` below so there is
 * exactly one source of truth for motion decisions.
 */
export function useMediaQuery(query: string, fallback = false): boolean {
  const subscribe = useCallback(
    (onChange: () => void): (() => void) => {
      if (typeof window === 'undefined' || !window.matchMedia) return () => {};
      const list = window.matchMedia(query);
      list.addEventListener('change', onChange);
      return () => list.removeEventListener('change', onChange);
    },
    [query],
  );

  const getSnapshot = useCallback((): boolean => {
    if (typeof window === 'undefined' || !window.matchMedia) return fallback;
    return window.matchMedia(query).matches;
  }, [query, fallback]);

  return useSyncExternalStore(subscribe, getSnapshot, () => fallback);
}

export function useReducedMotion(): boolean {
  return useMediaQuery('(prefers-reduced-motion: reduce)', prefersReducedMotion());
}

/** Breakpoints are duplicated from Tailwind's defaults on purpose: they are a
 *  public contract used by `isCompact` in the simulator workspaces. */
export const BREAKPOINTS = {
  sm: 640,
  md: 768,
  lg: 1024,
  xl: 1280,
  '2xl': 1440,
} as const;

export function useIsCompact(): boolean {
  return !useMediaQuery(`(min-width: ${BREAKPOINTS.md}px)`, false);
}

export function useIsBelow(breakpoint: keyof typeof BREAKPOINTS): boolean {
  return !useMediaQuery(`(min-width: ${BREAKPOINTS[breakpoint]}px)`, false);
}
