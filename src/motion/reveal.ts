/**
 * "Fade and rise" entrances — the only entrance the product has.
 *
 * A reveal is small on purpose: `translateY` never exceeds 16px, duration is
 * 220–480ms, the stagger between siblings never exceeds 60ms, and there is no
 * scale, blur or clip in sight. Under `prefers-reduced-motion: reduce` these
 * helpers do **nothing at all** — the initial hidden state is applied by GSAP at
 * animation time, never by CSS, so "skip the animation" leaves the content in
 * the only state it can be in: visible.
 *
 * Usage
 * ```ts
 * useGsapContext(({ root }) => {
 *   const targets = root?.querySelectorAll('[data-reveal]');
 *   return revealIn(targets, { stagger: STAGGER.each });
 * });
 * ```
 * The returned cleanup runs on unmount (the context also reverts everything, so
 * either path is safe).
 */
import { getStormEase, gsap } from './gsap';
import { isReducedMotion } from './reducedMotion';
import { clamp, DURATION, REVEAL, STAGGER } from './tokens';

export type RevealTarget = Element | ArrayLike<Element> | null | undefined;

export type RevealDirection = 'below' | 'above' | 'left' | 'right' | 'none';

export interface RevealOptions {
  /** Rise distance in px. Clamped to `REVEAL.maxDistance` (16). Default 12. */
  distance?: number;
  /** Seconds. Default `DURATION.enter` (220ms); clamp your own to ≤ 480ms. */
  duration?: number;
  /** Seconds before the whole group starts. */
  delay?: number;
  /** Seconds between siblings. Clamped to `STAGGER.max` (60ms). Default 40ms. */
  stagger?: number;
  /** Where the element comes *from*. Default `below`. */
  from?: RevealDirection;
  /** Leave `transform`/`opacity` unset once the entrance finishes. Default true. */
  clearProps?: boolean;
}

const NOOP = (): void => undefined;

/** Normalise the many things a caller may hand us into a plain array. */
export function collectElements(target: RevealTarget): Element[] {
  if (!target) return [];
  if (typeof (target as ArrayLike<Element>).length === 'number') {
    return Array.from(target as ArrayLike<Element>).filter((node): node is Element =>
      Boolean(node && typeof node.nodeType === 'number'),
    );
  }
  const candidate = target as Element;
  return typeof candidate.nodeType === 'number' ? [candidate] : [];
}

/**
 * The tween vars for a reveal, for callers that want to add it to their own
 * timeline: `tl.from(elements, revealVars({ stagger: 0.04 }))`.
 */
export function revealVars(options: RevealOptions = {}): gsap.TweenVars {
  const distance = clamp(options.distance ?? REVEAL.distance, 0, REVEAL.maxDistance);
  const stagger = clamp(options.stagger ?? STAGGER.each, 0, STAGGER.max);
  const from = options.from ?? 'below';

  const vars: gsap.TweenVars = {
    opacity: 0,
    duration: options.duration ?? DURATION.enter,
    ease: getStormEase(),
    delay: options.delay ?? 0,
    stagger,
    overwrite: 'auto',
  };

  if (from !== 'none' && distance > 0) {
    if (from === 'above') vars.y = -distance;
    else if (from === 'left') vars.x = -distance;
    else if (from === 'right') vars.x = distance;
    else vars.y = distance;
  }

  if (options.clearProps !== false) vars.clearProps = 'transform,opacity';
  return vars;
}

/**
 * Run a one-shot reveal immediately.
 *
 * @returns a disposer. No-op (and no inline styles written) under reduced motion.
 */
export function revealIn(target: RevealTarget, options: RevealOptions = {}): () => void {
  const elements = collectElements(target);
  if (elements.length === 0) return NOOP;
  if (isReducedMotion()) return NOOP;

  const tween = gsap.from(elements, revealVars(options));

  return () => {
    tween.kill();
    // Anything killed mid-flight must not be left faded.
    gsap.set(elements, { clearProps: 'transform,opacity,visibility' });
  };
}

export interface RevealOnEnterOptions extends RevealOptions {
  /** Element to measure against. Defaults to the first target. */
  trigger?: Element | null;
  /** ScrollTrigger start, default `top 85%`. */
  start?: string;
  /** Fire once and forget. Default true — entrances never replay. */
  once?: boolean;
  /** Extra ScrollTrigger ids, so a route change can kill them by id. */
  id?: string;
}

/**
 * Reveal when the target enters the viewport.
 *
 * The ScrollTrigger is created inside the caller's `gsap.context()` when this is
 * used through `useGsapContext`, and is also killed by the returned disposer.
 */
export function revealOnEnter(
  target: RevealTarget,
  options: RevealOnEnterOptions = {},
): () => void {
  const elements = collectElements(target);
  if (elements.length === 0) return NOOP;
  if (isReducedMotion()) return NOOP;

  const trigger = options.trigger ?? elements[0] ?? null;
  if (!trigger) return NOOP;

  const tween = gsap.from(elements, {
    ...revealVars({ ...options, delay: 0 }),
    scrollTrigger: {
      trigger,
      start: options.start ?? 'top 85%',
      once: options.once ?? true,
      ...(options.id ? { id: options.id } : {}),
    },
  });

  return () => {
    tween.scrollTrigger?.kill();
    tween.kill();
    gsap.set(elements, { clearProps: 'transform,opacity,visibility' });
  };
}
