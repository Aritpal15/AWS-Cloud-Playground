/**
 * Section progress for the altitude strip.
 *
 * The strip is a hairline instrument rule that reads `us-east-1 · alt 1,240 m ·
 * qnh 1013` and marks section boundaries. Its indicator tracks scroll, which
 * means it wants a value on **every** frame — and a React re-render per frame is
 * a per-frame main-thread cost we do not pay.
 *
 * So the progress is written twice, cheaply:
 *  1. a CSS custom property (`--scroll-progress`) on the strip, which the
 *     stylesheet consumes — no React involved;
 *  2. a mutable ref the caller can read inside its own rAF loop.
 *
 * `onChange` exists for the rare consumer that must re-render, and is coalesced
 * to at most one call per animation frame.
 */
import { useEffect, useRef, type RefObject } from 'react';

import { isReducedMotion, subscribeReducedMotion } from './reducedMotion';
import { createSectionProgress, refreshSections, type MotionEffect } from './sectionTransition';

export interface ScrollProgressOptions {
  /** The section being measured. */
  trigger: RefObject<HTMLElement | null>;
  /** Element that receives the CSS custom property. Default: `<html>`. */
  target?: RefObject<HTMLElement | null>;
  /** Custom property name. Default `--scroll-progress`. */
  cssVar?: string;
  /** ScrollTrigger start. Default `top bottom`. */
  start?: string;
  /** ScrollTrigger end. Default `bottom top`. */
  end?: string;
  /** Disable without unmounting (e.g. the section is not rendered). */
  disabled?: boolean;
  /** Called at most once per animation frame when progress changes. */
  onChange?: (progress: number, direction: 1 | -1) => void;
}

export interface ScrollProgressResult {
  /** Latest 0→1 progress. Read it in a rAF; never copy it into state. */
  readonly progress: RefObject<number>;
  /** Read the current value imperatively. */
  read: () => number;
}

const DEFAULT_CSS_VAR = '--scroll-progress';

export function useScrollProgress(options: ScrollProgressOptions): ScrollProgressResult {
  const { trigger, target, cssVar = DEFAULT_CSS_VAR, start, end, disabled = false } = options;

  const progressRef = useRef(0);
  const onChangeRef = useRef(options.onChange);

  // Latest-callback ref, assigned in an effect rather than during render so the
  // render pass stays pure.
  useEffect(() => {
    onChangeRef.current = options.onChange;
  }, [options.onChange]);

  useEffect(() => {
    if (disabled || typeof window === 'undefined') return;

    const element = trigger.current;
    if (!element) return;

    const stripTarget = target?.current ?? document.documentElement;
    const writeProgress = (value: number): void => {
      progressRef.current = value;
      stripTarget.style.setProperty(cssVar, value.toFixed(4));
    };

    let frame = 0;
    let pending: { progress: number; direction: 1 | -1 } | null = null;
    let effect: MotionEffect | null = null;

    const flush = (): void => {
      frame = 0;
      if (!pending) return;
      const { progress, direction } = pending;
      pending = null;
      onChangeRef.current?.(progress, direction);
    };

    const schedule = (): void => {
      if (frame) return;
      frame = window.requestAnimationFrame(flush);
    };

    const startEffect = (): void => {
      if (effect?.active) return;
      effect = createSectionProgress({
        trigger: element,
        start,
        end,
        onProgress: (progress, direction) => {
          writeProgress(progress);
          if (!onChangeRef.current) return;
          pending = { progress, direction };
          schedule();
        },
      });
      // A trigger created after the first layout pass (lazy section, font swap)
      // needs one measurement; coalesced, so a page of sections costs one pass.
      refreshSections();
    };

    const apply = (reduced: boolean): void => {
      if (reduced) {
        effect?.kill();
        effect = null;
        // Rest the instrument at "start of section" rather than "unknown".
        writeProgress(0);
        return;
      }
      startEffect();
    };

    apply(isReducedMotion());
    const unsubscribe = subscribeReducedMotion(apply);

    return () => {
      unsubscribe();
      if (frame) window.cancelAnimationFrame(frame);
      effect?.kill();
      effect = null;
      pending = null;
    };
  }, [trigger, target, cssVar, start, end, disabled]);

  return { progress: progressRef, read: () => progressRef.current };
}
