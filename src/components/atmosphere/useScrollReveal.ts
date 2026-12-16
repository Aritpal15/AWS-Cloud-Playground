/**
 * The one entrance in the product, for pages that do not load GSAP.
 *
 * The Explore journey animates with GSAP and ScrollTrigger, which is a ~53 kB
 * chunk that only the landing page fetches. Every other route still deserves a
 * considered entrance rather than content snapping into place, so this hook does
 * the same job with the platform: one IntersectionObserver, one `transform`, one
 * `opacity`, and a CSS transition the stylesheet already declares.
 *
 * The guarantees, in order of importance:
 *  1. **Nothing is hidden unless this hook decides to hide it.** The initial
 *     state lives behind `[data-reveal-mode='armed']`, and that attribute is
 *     only written after mount, after the reduced-motion check, and only if
 *     `IntersectionObserver` exists. A no-JS visitor, an old browser and a
 *     reduced-motion visitor all get plain, fully visible content.
 *  2. **It never replays and never fights the reader.** An item is armed once,
 *     revealed once and then unobserved. Nothing here listens to the wheel,
 *     pins, snaps or measures on scroll.
 *  3. **A mid-session preference change is honoured.** If the OS motion setting
 *     flips while the page is open, the container is disarmed and every item is
 *     revealed immediately.
 *
 * Usage from a layout (one per page shell):
 * ```tsx
 * const mainRef = useScrollReveal<HTMLElement>({ routeKey: pathname, enabled: !reduced });
 * <main ref={mainRef}>…<div data-reveal-item>…</div></main>
 * ```
 * Items are marked in the page markup; no per-page hook is needed.
 */
import { useEffect, useRef, type RefObject } from 'react';

import { isReducedMotion, subscribeReducedMotion } from '@motion/reducedMotion';

export interface ScrollRevealOptions {
  /** Re-arm whenever this changes — pass the current route path. */
  readonly routeKey: string;
  /** `false` disables the entrance entirely (reduced motion). Default `true`. */
  readonly enabled?: boolean;
  /** How far inside the viewport an item must reach. Default `-8%` from below. */
  readonly rootMargin?: string;
  /** Siblings beyond this index enter together. Default `5`. */
  readonly maxStagger?: number;
}

const ITEM_SELECTOR = '[data-reveal-item]';
const ARMED = 'armed';

export function useScrollReveal<T extends HTMLElement = HTMLElement>(
  options: ScrollRevealOptions,
): RefObject<T | null> {
  const { routeKey, enabled = true, rootMargin = '0px 0px -8% 0px', maxStagger = 5 } = options;
  const ref = useRef<T | null>(null);

  useEffect(() => {
    const root = ref.current;
    if (!root) return;
    if (!enabled) return;
    if (typeof IntersectionObserver === 'undefined') return;

    let observer: IntersectionObserver | null = null;
    let mutations: MutationObserver | null = null;

    const items = (): HTMLElement[] =>
      Array.from(root.querySelectorAll<HTMLElement>(ITEM_SELECTOR));

    const revealAll = (): void => {
      for (const item of items()) item.setAttribute('data-revealed', '');
    };

    /**
     * Stop observing and drop the armed attribute.
     *
     * `reveal` is only true when the *preference* changed mid-session: there the
     * content has to become visible immediately. On unmount it is false, so a
     * StrictMode double-invoke (or a remount that reuses the same items) does not
     * leave every item pre-revealed and quietly kill the entrance.
     */
    const disarm = (reveal: boolean): void => {
      observer?.disconnect();
      observer = null;
      delete root.dataset['revealMode'];
      if (reveal) revealAll();
    };

    const arm = (): boolean => {
      if (isReducedMotion()) return false;
      const targets = items().filter((item) => !item.hasAttribute('data-revealed'));
      if (targets.length === 0) return false;

      // Stagger is per sibling group, so a list enters in sequence while an
      // unrelated block further down the page keeps its own short delay.
      for (const item of targets) {
        const siblings = item.parentElement ? Array.from(item.parentElement.children) : [item];
        item.style.setProperty('--reveal-step', String(Math.min(siblings.indexOf(item), maxStagger)));
      }

      observer = new IntersectionObserver(
        (entries) => {
          for (const entry of entries) {
            if (!entry.isIntersecting) continue;
            const item = entry.target as HTMLElement;
            item.setAttribute('data-revealed', '');
            observer?.unobserve(item);
          }
        },
        { rootMargin, threshold: 0.01 },
      );

      root.dataset['revealMode'] = ARMED;
      for (const item of targets) observer.observe(item);
      return true;
    };

    const start = (): void => {
      if (arm()) return;
      // A lazy route chunk can land after this effect runs. Keep watching until
      // the page's items exist, then stop watching: filtered lists that appear
      // later must not fade in while the reader is typing.
      if (typeof MutationObserver === 'undefined') return;
      mutations = new MutationObserver(() => {
        if (!root.isConnected) return;
        if (arm()) {
          mutations?.disconnect();
          mutations = null;
        }
      });
      mutations.observe(root, { childList: true, subtree: true });
    };

    start();

    const unsubscribe = subscribeReducedMotion((reduced) => {
      if (reduced) disarm(true);
      else if (!root.dataset['revealMode']) start();
    });

    return () => {
      unsubscribe();
      mutations?.disconnect();
      mutations = null;
      disarm(false);
    };
  }, [routeKey, enabled, rootMargin, maxStagger]);

  return ref;
}
