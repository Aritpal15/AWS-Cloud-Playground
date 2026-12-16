/**
 * The storm palette, read off the CSS cascade.
 *
 * `tokens.css` owns every colour in this product. The shader must therefore
 * never hard-code a hex value: it receives the ramp as linear-space colours from
 * JS. The values below are only a *fallback* for the first frame before the
 * stylesheet resolves, or for a test environment with no cascade.
 *
 * This file imports nothing, deliberately. It is used by the poster that paints
 * before the WebGL chunk exists and by the `@three` barrel the consoles share, so
 * a three.js import here would put the whole engine in the critical path of the
 * landing page and of two simulator routes. `to-three-color.ts` holds the one
 * conversion that needs three, and only the deck imports it.
 */

export interface Rgb {
  /** 0–255, sRGB. */
  readonly r: number;
  readonly g: number;
  readonly b: number;
}

/** Mirrors of `tokens.css`. Never add a colour that is not already a token. */
export const STORM_PALETTE_HEX = {
  /** `--color-ink-950` — deep shadow inside the deck. */
  deep: '#070a0e',
  /** `--color-ink-600` — mid slate, the body of a cloud. */
  mid: '#232e39',
  /** `--color-ink-200` — cool grey light on a cloud top. */
  light: '#8494a2',
  /** `--color-ink-25` — pale light, only on the shaft. */
  pale: '#eef3f7',
  /** `--color-signal-400` — instrument cyan, ≤ 20% mix in the shaft. */
  signal: '#6fbecd',
} as const;

const TOKEN_NAMES = {
  deep: '--color-ink-950',
  mid: '--color-ink-600',
  light: '--color-ink-200',
  pale: '--color-ink-25',
  signal: '--color-signal-400',
} as const;

export type StormPalette = {
  readonly [K in keyof typeof TOKEN_NAMES]: Rgb;
};

const HEX_PATTERN = /^#([0-9a-f]{3}|[0-9a-f]{6})([0-9a-f]{2})?$/i;
const RGB_PATTERN =
  /^rgba?\(\s*([\d.]+)\s*[, ]\s*([\d.]+)\s*[, ]\s*([\d.]+)\s*(?:[,/]\s*[\d.]+%?\s*)?\)$/i;

/**
 * Parse `#rrggbb`, `#rgb` or `rgb(r g b)` into 0–255 components.
 * Anything else (a `color-mix()`, a named colour, `currentColor`) returns
 * `null` so the caller can fall back to the mirrored token.
 */
export function parseCssColor(input: string | null | undefined): Rgb | null {
  if (typeof input !== 'string') return null;
  const value = input.trim();
  if (value.length === 0) return null;

  const hex = HEX_PATTERN.exec(value);
  if (hex) {
    let body = hex[1] ?? '';
    if (body.length === 3) {
      body = body
        .split('')
        .map((char) => char + char)
        .join('');
    }
    const int = Number.parseInt(body, 16);
    if (!Number.isFinite(int)) return null;
    return { r: (int >> 16) & 0xff, g: (int >> 8) & 0xff, b: int & 0xff };
  }

  const rgb = RGB_PATTERN.exec(value);
  if (rgb) {
    const [r, g, b] = [rgb[1], rgb[2], rgb[3]].map((part) => Number.parseFloat(part ?? ''));
    if (r === undefined || g === undefined || b === undefined) return null;
    if (![r, g, b].every((channel) => Number.isFinite(channel))) return null;
    return {
      r: Math.min(255, Math.max(0, Math.round(r))),
      g: Math.min(255, Math.max(0, Math.round(g))),
      b: Math.min(255, Math.max(0, Math.round(b))),
    };
  }

  return null;
}

/** Live palette from the cascade, with the mirrored tokens as fallback. */
export function readStormPalette(element?: Element | null): StormPalette {
  const fallback: StormPalette = {
    deep: parseCssColor(STORM_PALETTE_HEX.deep) ?? { r: 7, g: 10, b: 14 },
    mid: parseCssColor(STORM_PALETTE_HEX.mid) ?? { r: 35, g: 46, b: 57 },
    light: parseCssColor(STORM_PALETTE_HEX.light) ?? { r: 132, g: 148, b: 162 },
    pale: parseCssColor(STORM_PALETTE_HEX.pale) ?? { r: 238, g: 243, b: 247 },
    signal: parseCssColor(STORM_PALETTE_HEX.signal) ?? { r: 111, g: 190, b: 205 },
  };

  if (typeof window === 'undefined' || typeof window.getComputedStyle !== 'function') {
    return fallback;
  }
  const probe = element ?? document.documentElement;
  if (!probe) return fallback;

  let styles: CSSStyleDeclaration;
  try {
    styles = window.getComputedStyle(probe);
  } catch {
    return fallback;
  }

  const pick = (key: keyof StormPalette): Rgb =>
    parseCssColor(styles.getPropertyValue(TOKEN_NAMES[key])) ?? fallback[key];

  return {
    deep: pick('deep'),
    mid: pick('mid'),
    light: pick('light'),
    pale: pick('pale'),
    signal: pick('signal'),
  };
}

/** CSS-variable-ready string, e.g. for the poster or a readout swatch. */
export function rgbToCss(rgb: Rgb): string {
  return `rgb(${Math.round(rgb.r)} ${Math.round(rgb.g)} ${Math.round(rgb.b)})`;
}
