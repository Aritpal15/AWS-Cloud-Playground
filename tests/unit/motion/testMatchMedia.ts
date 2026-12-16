/**
 * A controllable `window.matchMedia('(prefers-reduced-motion: reduce)')`.
 *
 * jsdom ships no `matchMedia`, which is the reason this exists rather than a
 * one-line stub: the motion layer caches its `MediaQueryList` and subscribes to
 * it, so a test has to be able to fire a change event and then reset the cache.
 */

export interface FakeReducedMotionQuery {
  readonly matches: boolean;
  readonly media: string;
  addEventListener: (type: string, listener: (event: MediaQueryListEvent) => void) => void;
  removeEventListener: (type: string, listener: (event: MediaQueryListEvent) => void) => void;
  /** Flip the preference and notify every listener. */
  set: (matches: boolean) => void;
  /** How many listeners are attached right now. */
  listenerCount: () => number;
}

export interface InstallResult {
  query: FakeReducedMotionQuery;
  restore: () => void;
}

export function installReducedMotion(initial: boolean): InstallResult {
  const listeners = new Set<(event: MediaQueryListEvent) => void>();
  let matches = initial;

  const query: FakeReducedMotionQuery = {
    get matches() {
      return matches;
    },
    media: '(prefers-reduced-motion: reduce)',
    addEventListener: (_type, listener) => {
      listeners.add(listener);
    },
    removeEventListener: (_type, listener) => {
      listeners.delete(listener);
    },
    set(next) {
      matches = next;
      for (const listener of [...listeners]) {
        listener({ matches: next, media: query.media } as MediaQueryListEvent);
      }
    },
    listenerCount: () => listeners.size,
  };

  const original = window.matchMedia;
  window.matchMedia = ((media: string) =>
    media === query.media
      ? (query as unknown as MediaQueryList)
      : ({
          matches: false,
          media,
          addEventListener: () => undefined,
          removeEventListener: () => undefined,
        } as unknown as MediaQueryList)) as typeof window.matchMedia;

  return {
    query,
    restore: () => {
      window.matchMedia = original;
    },
  };
}
