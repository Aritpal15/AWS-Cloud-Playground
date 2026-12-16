/**
 * Split heading — a per-word (or per-character) rise, without breaking the text.
 *
 * The accessible text is the text. Words are rendered as real `<span>`s in the
 * same order, so screen readers, `find in page`, selection and translation all
 * behave exactly as they would on a plain heading. Character mode needs a little
 * more care: the live text is hidden from assistive technology and the heading
 * carries the whole string as its accessible name.
 *
 * Without JavaScript the heading is simply a heading — GSAP applies the start
 * state at animation time, never in CSS, so there is no hidden-text flash and no
 * "works only with JS" failure mode.
 */
import { createElement, useMemo, useRef, type CSSProperties, type ReactElement } from 'react';

import { useGsapContext } from '@motion/useGsapContext';
import { STAGGER } from '@motion/tokens';
import { isReducedMotion } from '@motion/reducedMotion';
import { revealVars } from '@motion/reveal';
import { gsap } from '@motion/gsap';

export interface SplitHeadingProps {
  /** Plain text. Markup inside a heading is not supported by a splitter. */
  children: string;
  /** Heading level. Default `h2` — a page should have exactly one `h1`. */
  as?: 'h1' | 'h2' | 'h3' | 'h4' | 'p' | 'span';
  /** `words` (default) keeps text findings intact; `chars` is a flourish. */
  mode?: 'words' | 'chars';
  className?: string;
  style?: CSSProperties;
  /** Seconds between units. Default 40ms, clamped to 60ms. */
  stagger?: number;
  /** Seconds per unit. Keep ≤ 0.48. */
  duration?: number;
  /** Seconds before the first unit. */
  delay?: number;
  /** Animate as soon as it mounts instead of waiting to be on screen. */
  immediate?: boolean;
}

const WORD_SPLIT = /(\s+)/;

function splitWords(text: string): { value: string; space: boolean }[] {
  return text
    .split(WORD_SPLIT)
    .filter((part) => part.length > 0)
    .map((part) => ({ value: part, space: /^\s+$/.test(part) }));
}

export function SplitHeading({
  children,
  as = 'h2',
  mode = 'words',
  className,
  style,
  stagger = STAGGER.each,
  duration,
  delay,
  immediate = false,
}: SplitHeadingProps): ReactElement {
  const rootRef = useRef<HTMLElement | null>(null);
  const text = children;

  const units = useMemo(() => {
    if (mode === 'words') return splitWords(text);
    return text.split('').map((value) => ({ value, space: value === ' ' }));
  }, [text, mode]);

  useGsapContext(
    ({ root }) => {
      if (!root) return;
      const targets = root.querySelectorAll<HTMLElement>('[data-split-unit]');
      if (targets.length === 0) return;

      const vars = revealVars({ stagger, duration, delay, distance: 16 });
      const tween = immediate
        ? gsap.from(targets, vars)
        : gsap.from(targets, {
            ...vars,
            scrollTrigger: { trigger: root, start: 'top 88%', once: true },
          });

      return () => {
        tween.scrollTrigger?.kill();
        tween.kill();
        gsap.set(targets, { clearProps: 'transform,opacity,visibility' });
      };
    },
    { scope: rootRef, dependencies: [text, mode, stagger, duration, delay, immediate] },
  );

  const useAriaLabel = mode === 'chars';

  return createElement(
    as,
    // `createElement` receives the props object as a plain argument rather than
    // as JSX attributes, so the compiler-only rule cannot see that this is the
    // host element's own ref slot. The ref is attached to the element and is
    // never read during render.
    // eslint-disable-next-line react-hooks/refs -- ref handed to the host element
    {
      ref: rootRef,
      className,
      style: { display: 'block', ...style },
      'data-split-heading': mode,
      'data-motion': isReducedMotion() ? 'static' : 'animated',
      ...(useAriaLabel ? { 'aria-label': text } : {}),
    },
    units.map((unit, index) => {
      if (unit.space) {
        // Real spaces: preserve wrapping and selection between words.
        return useAriaLabel
          ? createElement('span', { key: `space-${index}`, 'aria-hidden': 'true' }, '\u00a0')
          : ' ';
      }
      return createElement(
        'span',
        {
          key: `unit-${index}`,
          'data-split-unit': '',
          'aria-hidden': useAriaLabel ? 'true' : undefined,
          style: {
            display: 'inline-block',
            // Inline-block words would otherwise clip their own descenders.
            paddingBottom: '0.04em',
            whiteSpace: 'pre',
          },
        },
        unit.value,
      );
    }),
  );
}

export default SplitHeading;
