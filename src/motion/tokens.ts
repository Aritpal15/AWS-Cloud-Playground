/**
 * Motion tokens.
 *
 * `src/design-system/tokens.css` remains the authority for every value here.
 * These exports exist because GSAP cannot parse a CSS `cubic-bezier()` string —
 * it needs numeric control points — and because the shaders need to read the
 * live palette off the cascade rather than hard-coding a hex value that drifts
 * away from the stylesheet.
 *
 * Nothing in this file may introduce a new colour, duration or curve. If a
 * value is missing it belongs in `tokens.css` first, then here.
 */

/** The only easing curve in the product, mirrored from `--ease-storm`. */
export const STORM_EASE_CSS = 'cubic-bezier(0.22, 1, 0.36, 1)';

/** The exit curve, `--ease-storm-in`. Only used when something leaves. */
export const STORM_EASE_IN_CSS = 'cubic-bezier(0.55, 0, 0.75, 0.35)';

/** Control points of `--ease-storm`, as GSAP's CustomEase wants them. */
export const STORM_EASE_POINTS = [0.22, 1, 0.36, 1] as const;

/** The four sanctioned durations in seconds, for GSAP. */
export const DURATION = {
  /** Press / hover feedback. Nothing else may be this fast. */
  feedback: 0.12,
  /** Default entrance for an element. */
  enter: 0.22,
  /** A whole scene or a section transition. */
  scene: 0.48,
  /** The hero cloud deck only. */
  hero: 0.9,
} as const;

/** The same four durations in milliseconds, for CSS and WAAPI. */
export const DURATION_MS = {
  feedback: 120,
  enter: 220,
  scene: 480,
  hero: 900,
} as const;

/** Stagger budget for a reveal sequence: never more than one frame per item. */
export const STAGGER = {
  /** Default delay between siblings, in seconds (40ms). */
  each: 0.04,
  /** Hard ceiling for the delay between two siblings (60ms). */
  max: 0.06,
} as const;

/** Entrance geometry. A reveal rises, it never flies. */
export const REVEAL = {
  /** Default rise distance, in px. */
  distance: 12,
  /** The rule: translateY may not exceed 16px. */
  maxDistance: 16,
} as const;

export type CubicBezierPoints = readonly [number, number, number, number];

export interface MotionTokens {
  /** Live `--ease-storm` value, e.g. `cubic-bezier(0.22, 1, 0.36, 1)`. */
  readonly ease: string;
  /** Live `--ease-storm-in` value. */
  readonly easeIn: string;
  /** Parsed control points of `ease`, or `null` when the token is unparseable. */
  readonly easePoints: CubicBezierPoints | null;
}

const CUBIC_BEZIER_PATTERN =
  /^cubic-bezier\(\s*(-?(?:\d+\.?\d*|\.\d+))\s*,\s*(-?(?:\d+\.?\d*|\.\d+))\s*,\s*(-?(?:\d+\.?\d*|\.\d+))\s*,\s*(-?(?:\d+\.?\d*|\.\d+))\s*\)$/;

/** Clamp a number into a closed range. Pure; used by the motion helpers. */
export function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}

/**
 * Parse a CSS `cubic-bezier()` timing function into four control points.
 *
 * Returns `null` for anything that is not a valid cubic-bezier — including the
 * CSS-invalid case where either x control point falls outside `[0, 1]`, which
 * the timing-function grammar forbids because it makes the curve non-monotonic.
 */
export function parseCubicBezier(value: string | null | undefined): CubicBezierPoints | null {
  if (typeof value !== 'string') return null;
  const match = CUBIC_BEZIER_PATTERN.exec(value.trim());
  if (!match) return null;

  const numbers = match.slice(1, 5).map((part) => Number.parseFloat(part));
  const [x1, y1, x2, y2] = numbers;
  if (x1 === undefined || y1 === undefined || x2 === undefined || y2 === undefined) return null;
  if (!numbers.every((n) => Number.isFinite(n))) return null;
  if (x1 < 0 || x1 > 1 || x2 < 0 || x2 > 1) return null;

  return [x1, y1, x2, y2];
}

/** `cubic-bezier(0.22, 1, 0.36, 1)` → `"0.22,1,0.36,1"`, the CustomEase form. */
export function toCustomEaseData(ease: string | null | undefined): string {
  const points = parseCubicBezier(ease) ?? STORM_EASE_POINTS;
  return points.map((point) => point.toFixed(4)).join(',');
}

const FALLBACK_TOKENS: MotionTokens = {
  ease: STORM_EASE_CSS,
  easeIn: STORM_EASE_IN_CSS,
  easePoints: parseCubicBezier(STORM_EASE_CSS),
};

/**
 * Read the live motion tokens off the cascade.
 *
 * Falls back to the values mirrored above when there is no DOM (tests, SSR) or
 * when the stylesheet has not loaded yet, so callers never branch on `undefined`.
 */
export function readMotionTokens(element?: Element | null): MotionTokens {
  if (typeof window === 'undefined' || typeof window.getComputedStyle !== 'function') {
    return FALLBACK_TOKENS;
  }
  const probe = element ?? document.documentElement;
  if (!probe) return FALLBACK_TOKENS;

  let styles: CSSStyleDeclaration;
  try {
    styles = window.getComputedStyle(probe);
  } catch {
    return FALLBACK_TOKENS;
  }

  const ease = styles.getPropertyValue('--ease-storm').trim() || STORM_EASE_CSS;
  const easeIn = styles.getPropertyValue('--ease-storm-in').trim() || STORM_EASE_IN_CSS;

  return { ease, easeIn, easePoints: parseCubicBezier(ease) };
}
