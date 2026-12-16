import { describe, expect, it } from 'vitest';

import {
  MAX_DEVICE_PIXEL_RATIO,
  MAX_DEVICE_PIXELS,
  MIN_DEVICE_PIXEL_RATIO,
  capDevicePixelRatio,
  resolveCloudDeckMode,
} from '@three/capabilities';

describe('cloud deck gating', () => {
  it('runs live only with WebGL and without reduced motion', () => {
    expect(resolveCloudDeckMode({ webgl: true, reducedMotion: false })).toBe('live');
  });

  it('falls back to the poster for every other combination', () => {
    expect(resolveCloudDeckMode({ webgl: false, reducedMotion: false })).toBe('poster');
    expect(resolveCloudDeckMode({ webgl: true, reducedMotion: true })).toBe('poster');
    expect(resolveCloudDeckMode({ webgl: false, reducedMotion: true })).toBe('poster');
  });
});

describe('device pixel ratio cap', () => {
  it('never exceeds 1.75×, the spec ceiling', () => {
    expect(capDevicePixelRatio(3, 800, 600)).toBe(MAX_DEVICE_PIXEL_RATIO);
    expect(capDevicePixelRatio(2, 800, 600)).toBe(MAX_DEVICE_PIXEL_RATIO);
  });

  it('passes low ratios through and never collapses below the floor', () => {
    expect(capDevicePixelRatio(1.5, 800, 600)).toBe(1.5);
    expect(capDevicePixelRatio(1, 800, 600)).toBe(1);
    expect(capDevicePixelRatio(0.1, 800, 600)).toBe(MIN_DEVICE_PIXEL_RATIO);
  });

  it('cuts the ratio on a huge surface so the fragment budget survives', () => {
    // 3840 × 2160 at 1.75× would be 25M device pixels a frame.
    const ratio = capDevicePixelRatio(1.75, 3840, 2160);
    expect(ratio).toBeLessThan(MAX_DEVICE_PIXEL_RATIO);
    expect(ratio).toBeGreaterThanOrEqual(MIN_DEVICE_PIXEL_RATIO);
    expect(ratio * 3840 * ratio * 2160).toBeLessThanOrEqual(MAX_DEVICE_PIXELS + 1);
  });

  it('leaves an ordinary laptop viewport untouched', () => {
    expect(capDevicePixelRatio(1.75, 1440, 900)).toBe(1.75);
  });

  it('survives nonsense input', () => {
    expect(capDevicePixelRatio(Number.NaN, 100, 100)).toBe(1);
    expect(capDevicePixelRatio(1.25, 0, 0)).toBe(1.25);
  });
});
