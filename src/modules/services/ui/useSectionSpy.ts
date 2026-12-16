import { useEffect, useState } from 'react';

/**
 * Tracks which section of a long page is currently being read.
 *
 * IntersectionObserver rather than a scroll listener: nothing runs per frame, so
 * the sticky sub-navigation can highlight the current section on a page with
 * images, long definitions and collapsible answers without costing layout work.
 */
export function useSectionSpy(ids: readonly string[], topOffset = 96): string | null {
  const [activeId, setActiveId] = useState<string | null>(ids[0] ?? null);

  useEffect(() => {
    if (typeof IntersectionObserver === 'undefined' || ids.length === 0) return;

    const visible = new Set<string>();

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const target = entry.target as HTMLElement;
          const id = target.dataset['section'];
          if (!id) continue;
          if (entry.isIntersecting) visible.add(id);
          else visible.delete(id);
        }
        // The first section in reading order that is on screen wins.
        const next = ids.find((id) => visible.has(id));
        if (next) setActiveId(next);
      },
      { rootMargin: `-${topOffset}px 0px -52% 0px`, threshold: 0 },
    );

    for (const id of ids) {
      const node = document.getElementById(id);
      if (node) observer.observe(node);
    }

    return () => observer.disconnect();
  }, [ids, topOffset]);

  return activeId;
}
