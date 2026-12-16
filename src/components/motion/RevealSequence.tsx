/**
 * Staggered entrance wrapper.
 *
 * One context, one timeline, one cleanup. Children are found with
 * `[data-reveal]` (or every direct child when no selector is given) and enter
 * together as a group: 40ms apart at most, 220ms each, a rise of ≤ 16px.
 *
 * Under `prefers-reduced-motion: reduce` nothing is animated and nothing is
 * hidden — the children are simply the page.
 */
import { createElement, forwardRef, useRef, type CSSProperties, type ReactNode } from 'react';

import { useGsapContext } from '@motion/useGsapContext';
import { isReducedMotion } from '@motion/reducedMotion';
import { revealIn } from '@motion/reveal';
import { STAGGER } from '@motion/tokens';

export interface RevealSequenceProps {
  children: ReactNode;
  className?: string;
  /** Element to render. Default `div`. */
  as?: 'div' | 'section' | 'ul' | 'ol' | 'figure' | 'header' | 'footer';
  /** Selector for the children to stagger. Default: every direct child. */
  selector?: string;
  /** Seconds between siblings. Clamped to 60ms by `revealIn`. */
  stagger?: number;
  /** Seconds per element. Keep ≤ 0.48. */
  duration?: number;
  /** Seconds before the group starts. */
  delay?: number;
  /** Rise distance in px. Clamped to 16. */
  distance?: number;
  /** Set `false` to leave everything static (e.g. a reduced-detail layout). */
  enabled?: boolean;
  style?: CSSProperties;
  id?: string;
}

export const RevealSequence = forwardRef<HTMLElement, RevealSequenceProps>(function RevealSequence(
  {
    children,
    className,
    as = 'div',
    selector,
    stagger = STAGGER.each,
    duration,
    delay,
    distance,
    enabled = true,
    style,
    id,
  },
  ref,
) {
  const rootRef = useRef<HTMLElement | null>(null);

  useGsapContext(
    ({ root }) => {
      if (!root || !enabled) return;
      const targets: ArrayLike<Element> = selector
        ? root.querySelectorAll(selector)
        : root.children;
      if (targets.length === 0) return;
      return revealIn(targets, { stagger, duration, delay, distance });
    },
    {
      scope: rootRef,
      enabled,
      dependencies: [selector, stagger, duration, delay, distance],
    },
  );

  const setRefs = (node: HTMLElement | null): void => {
    rootRef.current = node;
    if (typeof ref === 'function') ref(node);
    else if (ref) ref.current = node;
  };

  return createElement(
    as,
    {
      ref: setRefs,
      className,
      id,
      'data-reveal-sequence': enabled ? 'on' : 'off',
      'data-motion': isReducedMotion() ? 'static' : 'animated',
      style,
    },
    children,
  );
});

export default RevealSequence;
