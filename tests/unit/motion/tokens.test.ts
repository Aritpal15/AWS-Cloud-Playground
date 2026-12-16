import { describe, expect, it } from 'vitest';

import {
  DURATION,
  DURATION_MS,
  REVEAL,
  STAGGER,
  STORM_EASE_CSS,
  clamp,
  parseCubicBezier,
  readMotionTokens,
  toCustomEaseData,
} from '@motion/tokens';

describe('motion tokens', () => {
  it('mirrors --ease-storm exactly', () => {
    expect(STORM_EASE_CSS).toBe('cubic-bezier(0.22, 1, 0.36, 1)');
    expect(parseCubicBezier(STORM_EASE_CSS)).toEqual([0.22, 1, 0.36, 1]);
  });

  it('parses cubic-bezier with odd whitespace and negatives', () => {
    expect(parseCubicBezier('cubic-bezier( 0 , -0.4 , 1 , 1.6 )')).toEqual([0, -0.4, 1, 1.6]);
  });

  it('rejects anything that is not a cubic-bezier', () => {
    expect(parseCubicBezier('ease-in-out')).toBeNull();
    expect(parseCubicBezier('cubic-bezier(1, 2)')).toBeNull();
    expect(parseCubicBezier('cubic-bezier(a, b, c, d)')).toBeNull();
    expect(parseCubicBezier('')).toBeNull();
    expect(parseCubicBezier(null)).toBeNull();
    expect(parseCubicBezier(undefined)).toBeNull();
  });

  it('rejects x control points outside [0, 1] — the CSS grammar forbids them', () => {
    expect(parseCubicBezier('cubic-bezier(1.2, 0, 0.5, 1)')).toBeNull();
    expect(parseCubicBezier('cubic-bezier(0.5, 0, -0.2, 1)')).toBeNull();
    // y control points may overshoot: that is how a curve gets its snap.
    expect(parseCubicBezier('cubic-bezier(0.5, -2, 0.5, 4)')).toEqual([0.5, -2, 0.5, 4]);
  });

  it('converts the token into CustomEase data', () => {
    expect(toCustomEaseData(STORM_EASE_CSS)).toBe('0.2200,1.0000,0.3600,1.0000');
    // A broken token falls back to the storm curve, never to "linear".
    expect(toCustomEaseData('garbage')).toBe('0.2200,1.0000,0.3600,1.0000');
  });

  it('holds the four sanctioned durations, in order', () => {
    expect(DURATION.feedback).toBe(0.12);
    expect(DURATION.enter).toBe(0.22);
    expect(DURATION.scene).toBe(0.48);
    expect(DURATION.hero).toBe(0.9);
    expect(DURATION_MS).toEqual({ feedback: 120, enter: 220, scene: 480, hero: 900 });
    const ordered = Object.values(DURATION);
    expect([...ordered].sort((a, b) => a - b)).toEqual(ordered);
  });

  it('keeps the reveal budget inside the review rules', () => {
    expect(REVEAL.maxDistance).toBeLessThanOrEqual(16);
    expect(STAGGER.max).toBeLessThanOrEqual(0.06);
    expect(REVEAL.distance).toBeLessThanOrEqual(REVEAL.maxDistance);
    expect(STAGGER.each).toBeLessThanOrEqual(STAGGER.max);
  });

  it('clamps, including for non-finite input', () => {
    expect(clamp(5, 0, 10)).toBe(5);
    expect(clamp(-5, 0, 10)).toBe(0);
    expect(clamp(50, 0, 10)).toBe(10);
    expect(clamp(Number.NaN, 3, 10)).toBe(3);
  });

  it('falls back to the mirrored tokens when the cascade has no custom property', () => {
    // jsdom does not resolve `--ease-storm`: getComputedStyle returns ''.
    const tokens = readMotionTokens(document.documentElement);
    expect(tokens.ease).toBe(STORM_EASE_CSS);
    expect(tokens.easePoints).toEqual([0.22, 1, 0.36, 1]);
  });
});
