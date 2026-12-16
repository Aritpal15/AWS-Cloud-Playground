/**
 * "Is this element on screen?" — the cheap half of mounting a WebGL scene.
 *
 * The hero deck must not exist in the compositor until it can be seen, must stop
 * rendering when it scrolls away, and must never start rendering twice. One
 * IntersectionObserver per component, disconnected on unmount, is the whole
 * mechanism.
 */
import { useEffect, useRef, useState, type RefObject } from 'react';

export interface InViewOptions {
  /** Default `200px` so the scene has its first frame ready before it is seen. */
  rootMargin?: string;
  /** Default 0 — any visible pixel counts. */
  threshold?: number;
  /** Never flip back to `false` once seen. Default `false`. */
  once?: boolean;
}

export interface InViewResult<T extends Element> {
  ref: RefObject<T | null>;
  inView: boolean;
}

export function useInView<T extends Element = HTMLDivElement>(
  options: InViewOptions = {},
): InViewResult<T> {
  const { rootMargin = '200px', threshold = 0, once = false } = options;
  const ref = useRef<T | null>(null);
  // Without an IntersectionObserver (old browser, some test environments) the
  // element is assumed visible, so the caller's own capability checks decide what
  // to render. Deciding this in the initialiser keeps the mount free of a
  // state-setting effect.
  const [inView, setInView] = useState(() => typeof IntersectionObserver === 'undefined');

  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    if (typeof IntersectionObserver === 'undefined') return;

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.target !== element) continue;
          setInView((previous) => {
            if (once && previous) return previous;
            return entry.isIntersecting;
          });
        }
      },
      { rootMargin, threshold },
    );

    observer.observe(element);
    return () => observer.disconnect();
  }, [rootMargin, threshold, once]);

  return { ref, inView };
}
