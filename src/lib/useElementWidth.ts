import { useCallback, useRef, useState } from 'react';

/** A callback ref that measures the element it is attached to. */
export type ElementWidthRef<T extends HTMLElement> = (node: T | null) => void;

/**
 * Measure the inline size of an element, for layouts that must react to the
 * space they are actually given rather than to the viewport.
 *
 * A simulator console can sit in a narrow column — the scenario runner puts it
 * beside a 22rem evaluation panel — while the window itself is wide. A viewport
 * media query cannot see that, so the workbench observes its own box instead.
 *
 * The observer lives in the callback ref, not in an effect: no state is set
 * during render, no ref is read during render, and the observer follows the
 * element when React moves or unmounts it. `null` until the first measurement,
 * which lets the caller fall back to the viewport query for the first paint
 * (and in environments without `ResizeObserver`, such as jsdom).
 */
export function useElementWidth<T extends HTMLElement>(): [ElementWidthRef<T>, number | null] {
  const [width, setWidth] = useState<number | null>(null);
  const observer = useRef<ResizeObserver | null>(null);

  const ref = useCallback<ElementWidthRef<T>>((node) => {
    observer.current?.disconnect();
    observer.current = null;
    if (!node || typeof ResizeObserver === 'undefined') return;

    const measure = (entries: readonly ResizeObserverEntry[]): void => {
      const entry = entries[0];
      if (!entry) return;
      const next = entry.contentRect.width;
      // Sub-pixel churn from scrollbars is not a layout change.
      setWidth((current) => (current !== null && Math.abs(current - next) < 0.5 ? current : next));
    };

    const nextObserver = new ResizeObserver(measure);
    nextObserver.observe(node);
    observer.current = nextObserver;
  }, []);

  return [ref, width];
}
