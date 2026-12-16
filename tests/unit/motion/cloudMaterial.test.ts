import { describe, expect, it } from 'vitest';

import {
  CLOUD_FRAGMENT_SHADER,
  CLOUD_VERTEX_SHADER,
  advanceCloudTime,
  applyCloudScroll,
  createCloudMaterial,
  disposeCloudMaterial,
  setCloudDensity,
  setCloudResolution,
} from '@three/cloud-material';
import { STORM_PALETTE_HEX, parseCssColor, type StormPalette } from '@three/palette';

const palette: StormPalette = {
  deep: parseCssColor(STORM_PALETTE_HEX.deep)!,
  mid: parseCssColor(STORM_PALETTE_HEX.mid)!,
  light: parseCssColor(STORM_PALETTE_HEX.light)!,
  pale: parseCssColor(STORM_PALETTE_HEX.pale)!,
  signal: parseCssColor(STORM_PALETTE_HEX.signal)!,
};

describe('cloud material', () => {
  it('declares every uniform the shader source references', () => {
    const material = createCloudMaterial(palette);

    const required = [
      'uTime',
      'uResolution',
      'uLightDir',
      'uDensity',
      'uScrollVelocity',
      'uProgress',
      'uDeep',
      'uMid',
      'uLight',
      'uPale',
      'uSignal',
    ];

    for (const name of required) {
      expect(Object.keys(material.uniforms)).toContain(name);
      expect(CLOUD_FRAGMENT_SHADER).toContain(`uniform`);
      expect(CLOUD_FRAGMENT_SHADER).toMatch(new RegExp(`uniform\\s+\\w+\\s+${name};`));
    }

    disposeCloudMaterial(material);
  });

  it('keeps colour out of the shader source entirely', () => {
    // No hex, no rgb(), no named colour: the ramp is passed from JS.
    expect(CLOUD_FRAGMENT_SHADER).not.toMatch(/#[0-9a-f]{3,8}\b/i);
    expect(CLOUD_FRAGMENT_SHADER).not.toMatch(/rgba?\(/i);
    expect(CLOUD_VERTEX_SHADER).not.toMatch(/#[0-9a-f]{3,8}\b/i);
  });

  it('uses no paid-feature or banned constructs', () => {
    // One pass, no render targets, no transforms on the CPU: the shader must
    // stay inside the "one quad, one fbm" budget.
    expect(CLOUD_FRAGMENT_SHADER).toContain('valueNoise');
    expect(CLOUD_FRAGMENT_SHADER).toContain('fbm');
    expect(CLOUD_FRAGMENT_SHADER).not.toContain('sampler2D');
    expect(CLOUD_FRAGMENT_SHADER).toContain('#include <colorspace_fragment>');
    // Ends the frame with a dither so the dark gradient does not band.
    expect(CLOUD_FRAGMENT_SHADER).toContain('dither');
  });

  it('starts with no scroll, no time and a sane coverage', () => {
    const material = createCloudMaterial(palette);
    expect(material.uniforms.uTime.value).toBe(0);
    expect(material.uniforms.uScrollVelocity.value).toBe(0);
    expect(material.uniforms.uDensity.value).toBeCloseTo(0.55, 5);
    disposeCloudMaterial(material);
  });

  it('clamps progress, velocity and coverage instead of trusting the caller', () => {
    const material = createCloudMaterial(palette);

    applyCloudScroll(material, 4, 12);
    expect(material.uniforms.uProgress.value).toBe(1);
    expect(material.uniforms.uScrollVelocity.value).toBe(1);
    // The light swings with progress; it stays inside the palette's own space.
    expect(material.uniforms.uLightDir.value.x).toBeCloseTo(0.02, 5);

    applyCloudScroll(material, -1, -12);
    expect(material.uniforms.uProgress.value).toBe(0);
    expect(material.uniforms.uScrollVelocity.value).toBe(-1);

    setCloudDensity(material, 9);
    expect(material.uniforms.uDensity.value).toBe(1);
    setCloudDensity(material, Number.NaN);
    expect(material.uniforms.uDensity.value).toBe(0);

    disposeCloudMaterial(material);
  });

  it('does not fast-forward the sky after a tab switch', () => {
    const material = createCloudMaterial(palette);
    advanceCloudTime(material, 30); // a 30s stall while the tab was hidden
    expect(material.uniforms.uTime.value).toBeLessThanOrEqual(1 / 15 + 1e-9);
    advanceCloudTime(material, -5); // a clock that went backwards
    expect(material.uniforms.uTime.value).toBeGreaterThanOrEqual(0);
    disposeCloudMaterial(material);
  });

  it('tracks the drawing buffer, not the CSS size', () => {
    const material = createCloudMaterial(palette);
    setCloudResolution(material, 1440 * 1.75, 900 * 1.75);
    expect(material.uniforms.uResolution.value.x).toBeCloseTo(2520, 5);
    expect(material.uniforms.uResolution.value.y).toBeCloseTo(1575, 5);
    disposeCloudMaterial(material);
  });

  it('disposes exactly once without throwing', () => {
    const material = createCloudMaterial(palette);
    expect(() => disposeCloudMaterial(material)).not.toThrow();
    expect(() => disposeCloudMaterial(material)).not.toThrow();
  });
});
