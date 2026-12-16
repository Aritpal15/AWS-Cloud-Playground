/**
 * Count up — a number that arrives, in tabular mono.
 *
 * The DOM always contains the final value, so the screen reader and the
 * `find in page` index agree with the state, and a screenshot taken before the
 * animation finishes still shows the right number. Only the text content is
 * rewritten, once per frame, inside a rAF driven by GSAP — React never
 * re-renders during the count.
 *
 * Under reduced motion the value is there from the first frame, with no count.
 */
import { forwardRef, useRef, type CSSProperties } from 'react';

import { useGsapContext } from '@motion/useGsapContext';
import { gsap } from '@motion/gsap';
import { useReducedMotionState } from '@motion/useReducedMotionState';
import { DURATION } from '@motion/tokens';

export interface CountUpProps {
  /** Final value. */
  value: number;
  /** Where the count starts. Default 0. */
  from?: number;
  /** Seconds. Default 0.9 (the hero duration) — a count is a moment. */
  duration?: number;
  /** Formatting shared with the rest of the product, e.g. `@lib/format`. */
  format?: (value: number) => string;
  /** Fraction digits for the default `Intl.NumberFormat`. */
  decimals?: number;
  /** Replay the count whenever the value changes. Default true. */
  animateOnChange?: boolean;
  className?: string;
  style?: CSSProperties;
  id?: string;
}

const defaultFormatter = (value: number, decimals: number): string =>
  new Intl.NumberFormat('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(value);

export const CountUp = forwardRef<HTMLSpanElement, CountUpProps>(function CountUp(
  {
    value,
    from = 0,
    duration = DURATION.hero,
    format,
    decimals = 0,
    animateOnChange = true,
    className,
    style,
    id,
  },
  ref,
) {
  const reducedMotion = useReducedMotionState();
  const spanRef = useRef<HTMLSpanElement | null>(null);

  const render = (next: number): string =>
    format ? format(next) : defaultFormatter(next, decimals);

  useGsapContext(
    ({ root }) => {
      if (!root) return;
      const counter = { value: from };
      const tween = gsap.to(counter, {
        value,
        duration,
        // Linear within the tween: a counter should tick evenly, not accelerate.
        ease: 'none',
        onUpdate: () => {
          root.textContent = render(counter.value);
        },
        onComplete: () => {
          // Land exactly on the formatted target; rounding on the way is not it.
          root.textContent = render(value);
        },
      });
      return () => {
        tween.kill();
        root.textContent = render(value);
      };
    },
    {
      enabled: animateOnChange,
      scope: spanRef,
      dependencies: [value, from, duration, decimals, animateOnChange, format],
    },
  );

  const setRefs = (node: HTMLSpanElement | null): void => {
    spanRef.current = node;
    if (typeof ref === 'function') ref(node);
    else if (ref) ref.current = node;
  };

  return (
    <span
      ref={setRefs}
      id={id}
      className={className}
      data-numeric=""
      data-motion={reducedMotion ? 'static' : 'animated'}
      style={{
        fontFamily: 'var(--font-mono)',
        fontVariantNumeric: 'tabular-nums',
        fontFeatureSettings: "'tnum' 1",
        ...style,
      }}
    >
      {render(value)}
    </span>
  );
});

export default CountUp;
