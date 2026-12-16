import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  REDUCED_MOTION_QUERY,
  isReducedMotion,
  resetReducedMotionCache,
  subscribeReducedMotion,
  withMotionPreference,
} from '@motion/reducedMotion';

import { installReducedMotion } from './testMatchMedia';

afterEach(() => {
  resetReducedMotionCache();
  vi.restoreAllMocks();
});

describe('reduced motion: the single source of truth', () => {
  it('is false when there is no matchMedia at all', () => {
    // `tests/setup.ts` installs a matchMedia stub for the whole suite, so this
    // test removes it explicitly to prove the guard holds on a bare jsdom or an
    // old browser, then restores it for the tests after it.
    const original = window.matchMedia;
    delete (window as { matchMedia?: unknown }).matchMedia;
    try {
      expect(window.matchMedia).toBeUndefined();
      expect(isReducedMotion()).toBe(false);
      const unsubscribe = subscribeReducedMotion(() => {
        throw new Error('must never fire without matchMedia');
      });
      expect(() => unsubscribe()).not.toThrow();
    } finally {
      window.matchMedia = original;
    }
  });

  it('reads the live value, not a snapshot taken at import time', () => {
    const { query, restore } = installReducedMotion(false);
    expect(isReducedMotion()).toBe(false);
    query.set(true);
    expect(isReducedMotion()).toBe(true);
    restore();
  });

  it('notifies subscribers when the OS preference flips, both ways', () => {
    const { query, restore } = installReducedMotion(false);
    const seen: boolean[] = [];
    const unsubscribe = subscribeReducedMotion((reduced) => seen.push(reduced));

    query.set(true);
    query.set(false);
    query.set(true);

    expect(seen).toEqual([true, false, true]);
    unsubscribe();
    restore();
  });

  it('detaches its media listener when the last subscriber leaves', () => {
    const { query, restore } = installReducedMotion(false);
    const first = subscribeReducedMotion(() => undefined);
    const second = subscribeReducedMotion(() => undefined);
    expect(query.listenerCount()).toBe(1); // one shared listener, not one each

    first();
    expect(query.listenerCount()).toBe(1);
    second();
    expect(query.listenerCount()).toBe(0);
    restore();
  });

  it('makes unsubscribe idempotent', () => {
    const { query, restore } = installReducedMotion(false);
    const unsubscribe = subscribeReducedMotion(() => undefined);
    unsubscribe();
    unsubscribe();
    expect(query.listenerCount()).toBe(0);
    restore();
  });

  it('survives a listener that throws', () => {
    const { query, restore } = installReducedMotion(false);
    const healthy: boolean[] = [];
    const unsubscribeBad = subscribeReducedMotion(() => {
      throw new Error('boom');
    });
    const unsubscribeGood = subscribeReducedMotion((reduced) => healthy.push(reduced));

    expect(() => query.set(true)).not.toThrow();
    expect(healthy).toEqual([true]);

    unsubscribeBad();
    unsubscribeGood();
    restore();
  });

  it('picks the branch the caller asked for', () => {
    let calls = 0;
    const value = withMotionPreference(
      () => {
        calls += 1;
        return 'animated';
      },
      () => {
        calls += 1;
        return 'static';
      },
      true,
    );
    expect(value).toBe('static');
    expect(calls).toBe(1);
  });

  it('names the query exactly once', () => {
    expect(REDUCED_MOTION_QUERY).toBe('(prefers-reduced-motion: reduce)');
  });
});
