import { describe, expect, it } from 'vitest';

import { STORM_PALETTE_HEX, parseCssColor, readStormPalette, rgbToCss } from '@three/palette';

describe('storm palette', () => {
  it('parses six-digit and three-digit hex', () => {
    expect(parseCssColor('#070a0e')).toEqual({ r: 7, g: 10, b: 14 });
    expect(parseCssColor('#fff')).toEqual({ r: 255, g: 255, b: 255 });
    expect(parseCssColor('  #232E39  ')).toEqual({ r: 35, g: 46, b: 57 });
  });

  it('ignores an alpha pair rather than misreading the channels', () => {
    expect(parseCssColor('#070a0ecc')).toEqual({ r: 7, g: 10, b: 14 });
  });

  it('parses rgb() and rgba()', () => {
    expect(parseCssColor('rgb(7, 10, 14)')).toEqual({ r: 7, g: 10, b: 14 });
    expect(parseCssColor('rgba(7 10 14 / 50%)')).toEqual({ r: 7, g: 10, b: 14 });
  });

  it('returns null for anything it cannot trust', () => {
    expect(parseCssColor('color-mix(in oklab, white 9%, transparent)')).toBeNull();
    expect(parseCssColor('currentColor')).toBeNull();
    expect(parseCssColor('')).toBeNull();
    expect(parseCssColor(null)).toBeNull();
  });

  it('every mirrored token is itself parseable', () => {
    for (const value of Object.values(STORM_PALETTE_HEX)) {
      expect(parseCssColor(value)).not.toBeNull();
    }
  });

  it('falls back to the mirrored ramp when the cascade is empty (jsdom)', () => {
    const palette = readStormPalette(document.documentElement);
    expect(palette.deep).toEqual(parseCssColor(STORM_PALETTE_HEX.deep));
    expect(palette.pale).toEqual(parseCssColor(STORM_PALETTE_HEX.pale));
    expect(palette.signal).toEqual(parseCssColor(STORM_PALETTE_HEX.signal));
  });

  it('round-trips to a CSS string the poster can use', () => {
    expect(rgbToCss({ r: 7, g: 10, b: 14 })).toBe('rgb(7 10 14)');
  });
});
