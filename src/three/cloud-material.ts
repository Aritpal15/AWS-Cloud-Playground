/**
 * The hero cloud deck, as one fragment shader on one full-screen quad.
 *
 * What it draws
 * -------------
 * Five strata of altocumulus seen from inside the deck. Each stratum is a shelf
 * with a wavy fractal top edge and its own thickness, receding from the bottom
 * of the frame (nearest, thickest, darkest) to the top (farthest, thinnest, most
 * hazed). Between the shelves the air shows through. One cone of cool light comes
 * down through the deck and is the only bright thing in the frame: it lifts the
 * shelf lips it touches and fogs the air behind them.
 *
 * Everything is fake-lit in the shader — no `THREE.Light`, no shadow map, no
 * render target, one draw call, one program.
 *
 * Movement
 * --------
 * A moving wave is not weather. The deck only reads as a living environment
 * because four motions run on different clocks and never repeat together:
 *
 *  - **parallax drift** — every shelf travels sideways at its own speed, nearer
 *    shelves faster, so the frame has depth rather than one sliding band;
 *  - **evolving silhouette** — each shelf's noise field is sampled at a slowly
 *    changing frequency, so edges swell and relax instead of translating rigidly;
 *  - **vertical breathing** — each shelf rises and settles on its own clock by a
 *    few thousandths of the frame, which is what stops it reading as a cut-out;
 *  - **travelling light** — the shaft sways, its width breathes, and the highlight
 *    on each lip runs along the shelf, so the light moves across the cloud, not
 *    with it.
 *
 * All four are functions of `uTime`, which is advanced by the frame clock and
 * clamped by `advanceCloudTime`, so a hidden tab cannot fast-forward the sky.
 * Scroll adds a fifth input: progress pushes the shelves sideways with the same
 * near/far weighting, and scroll velocity leans the deck briefly. None of this is
 * required to see the scene — a still frame is still a finished frame.
 *
 * Why screen-space strata and not a volume
 * ----------------------------------------
 * Real raymarched volumetrics cost 32–64 samples per pixel. A shelf is a height
 * field: a wavy horizontal edge plus a thickness is the whole silhouette, so
 * five strata × two noise profiles gives the structure at a fraction of the cost.
 * The drift, the breathing and the scroll reactivity all live in the noise
 * coordinates and the shelf centres, which are arithmetic, not geometry.
 *
 * Colour
 * ------
 * No colour literal appears in this file. The five uniforms come from
 * `palette.ts` (which reads `tokens.css`) in linear space via `THREE.Color`, and
 * `#include <colorspace_fragment>` puts them back on the sRGB ramp the
 * stylesheet defines. Every output is a `mix` of two ramp colours, so nothing
 * outside the storm slate is reachable through the arithmetic — no purple, no
 * neon, no rainbow.
 *
 * Performance
 * -----------
 * - one full-screen quad, one program, one draw call, no allocations per frame;
 * - 5 strata × 7 noise octaves + one 2-octave distance veil per pixel, the same
 *   budget the single-wave version cost, with the detail moved from broad blobs
 *   into shelf edges where it is visible;
 * - `highp` is required for the fbm lattice (an fp16 mantissa bands visibly once
 *   the noise coordinate passes ~30), so cost is controlled by octave count,
 *   stratum count and the device-pixel cap in `capabilities.ts`, not by dropping
 *   precision;
 * - the loop bound is a compile-time constant, so the driver can unroll it.
 */
import * as THREE from 'three';

import type { StormPalette } from './palette';
import { rgbToThreeColor } from './to-three-color';

/** Vertex stage: a full-screen quad, nothing else. */
export const CLOUD_VERTEX_SHADER = /* glsl */ `
varying vec2 vUv;

void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

/** Fragment stage: the deck. */
export const CLOUD_FRAGMENT_SHADER = /* glsl */ `
uniform float uTime;
uniform vec2 uResolution;
uniform vec3 uLightDir;
uniform float uDensity;
uniform float uScrollVelocity;
uniform float uProgress;

uniform vec3 uDeep;
uniform vec3 uMid;
uniform vec3 uLight;
uniform vec3 uPale;
uniform vec3 uSignal;

varying vec2 vUv;

// --- noise ---------------------------------------------------------------
// Hoskins' hash: cheap, stable, no texture lookups, no sine.
float hash21(vec2 p) {
  vec3 p3 = fract(p.xyx * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

float valueNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  float a = hash21(i);
  float b = hash21(i + vec2(1.0, 0.0));
  float c = hash21(i + vec2(0.0, 1.0));
  float d = hash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

// Three octaves is the budget: the fourth adds a third of the cost for detail
// that the haze and the vignette both eat.
float fbm(vec2 p) {
  float total = 0.0;
  float amplitude = 0.55;
  float norm = 0.0;
  for (int i = 0; i < 3; i++) {
    total += amplitude * valueNoise(p);
    norm += amplitude;
    p = p * 2.07 + vec2(19.3, 7.7);
    amplitude *= 0.5;
  }
  return total / norm;
}

// The shelf profile is a one-dimensional silhouette; two octaves is already
// enough shape for it and leaves the budget for the cover field.
float fbm2(vec2 p) {
  float total = 0.0;
  float amplitude = 0.58;
  float norm = 0.0;
  for (int i = 0; i < 2; i++) {
    total += amplitude * valueNoise(p);
    norm += amplitude;
    p = p * 2.11 + vec2(11.7, 3.9);
    amplitude *= 0.5;
  }
  return total / norm;
}

void main() {
  float aspect = uResolution.x / max(uResolution.y, 1.0);
  // y up: 0 at the bottom of the frame, 1 at the top.
  vec2 p = vec2((vUv.x - 0.5) * aspect, 1.0 - vUv.y);
  float h = clamp(p.y, 0.0, 1.0);
  float t = uTime;

  // 1. The air inside the deck: deep slate at the bottom, cool slate above, with
  //    a slow distant mass drifting behind everything. The veil is what gives the
  //    frame a horizon instead of a flat gradient, and it moves at a fifth of the
  //    near shelves' speed, so the depth reads even when nothing else changes.
  vec3 sky = mix(uDeep, uMid, smoothstep(0.0, 0.88, h));
  float veil = fbm2(vec2(p.x * 1.15 + t * 0.009, h * 1.7 - t * 0.005 + 3.4));
  sky = mix(sky, mix(uMid, uPale, 0.18), smoothstep(0.38, 0.82, veil) * 0.20);

  // 2. The shaft: one cone of cool light, swaying and widening on its own slow
  //    clock. It is the only bright thing in the frame and it is never still.
  float sway = sin(t * 0.049) * 0.055 + sin(t * 0.021 + 2.1) * 0.030;
  float axis = uLightDir.x * 0.50 + uLightDir.z * 0.18 + sway;
  float width = (0.034 + 0.16 * (1.0 - h)) * (1.0 + 0.14 * sin(t * 0.033 + 0.7));
  float offset = (p.x - axis) / max(width, 0.001);
  float shaft = exp(-offset * offset);
  // Brightest where it enters, dying out as it reaches the deck below.
  float shaftLight = shaft * (0.15 + 0.85 * smoothstep(0.02, 0.88, h));
  // A hint of instrument cyan in the light — 4%, not a neon wash.
  vec3 shaftColour = mix(uLight, uSignal, 0.045);

  vec3 colour = sky + uPale * shaftLight * 0.10;

  // A slow gust so the shelves never drift in lockstep with each other.
  float gust = 0.5 + 0.5 * sin(t * 0.061 + 1.3);

  // 3. Five shelves, far to near. Nearer shelves sit lower in the frame, are
  //    thicker, have larger shapes, breathe further and travel further per second
  //    — that near/far weighting is the whole sense of depth.
  for (int i = 0; i < 5; i++) {
    float nearness = float(i) / 4.0;
    // Spacing compresses towards the top: the same shelf seen further away.
    float spread = pow(nearness, 1.25);
    float centre = 0.90 - 0.62 * spread;
    // Vertical breathing: each shelf rises and settles on its own clock. The
    // amplitude is a few thousandths of the frame, which is enough to stop the
    // silhouette reading as a cut-out and small enough to stay weather.
    centre += sin(t * (0.082 - 0.020 * nearness) + float(i) * 1.7)
            * (0.004 + 0.007 * nearness);

    float thickness = 0.062 + 0.052 * nearness;
    // The frequency itself drifts slowly: edges swell and relax rather than
    // translating rigidly, which is what a sheet of moving noise would do.
    float freq = (3.7 + 3.5 * nearness) * (1.0 + 0.045 * sin(t * 0.057 + float(i)));

    // Horizontal travel: parallax first, then the reader's scroll.
    float drift = t * (0.019 + 0.030 * nearness) * (1.0 + 0.35 * gust)
                + uProgress * (0.20 + 0.72 * nearness)
                + uScrollVelocity * (0.05 + 0.18 * nearness);

    // Two profiles for the silhouette, plus an independent cover field that
    // breaks the shelf into rolls with air between them.
    float topNoise = fbm2(vec2(p.x * freq + drift, 2.3 + nearness * 11.0));
    float bottomNoise = fbm2(vec2(p.x * freq * 0.86 + drift * 0.6 + 4.7, 8.1 + nearness * 7.0));
    float cover = fbm(vec2(p.x * freq * 1.85 + drift * 1.35, h * 2.7 + nearness * 4.0 + 11.0));

    float topEdge = centre + (topNoise - 0.5) * (0.150 + 0.055 * nearness)
                          // The cover field is sampled at a much higher frequency
                          // than the silhouette, so borrowing a trace of it here
                          // roughens the shelf top for free — no extra noise call.
                          + (cover - 0.5) * 0.024;
    float bottomEdge = topEdge - thickness * (0.72 + 0.62 * bottomNoise);
    float soft = 0.0035 + 0.011 * nearness;

    float band = (1.0 - smoothstep(topEdge - soft, topEdge + soft, h))
               * smoothstep(bottomEdge - soft, bottomEdge + soft, h);
    // Broken cover: altocumulus is a field of rolls, not a wall.
    band *= smoothstep(0.33, 0.61, cover);
    band *= smoothstep(0.0, 0.35, uDensity + 0.35);

    // The body of a shelf is dark slate; only the light lifts it. Nearer shelves
    // are closer to the light, so they scatter more of it — without that term the
    // bottom of the frame is black on black and its motion is invisible.
    float lift = clamp(
      0.10 + 0.62 * shaftLight + 0.28 * topNoise + 0.14 * nearness * shaftLight,
      0.0,
      1.0
    );
    vec3 body = mix(uDeep, uMid, 0.22 + 0.64 * lift);
    body = mix(body, uLight, 0.24 * lift);

    // Self-shadowing: the underside of a shelf is much darker than its top, and
    // a dense roll is darker than a thin one — that pair is the volume cue.
    float vertical = smoothstep(bottomEdge - soft, topEdge + soft, h);
    body *= mix(0.40, 1.10 + 0.16 * nearness, vertical);
    body *= mix(0.72, 1.06, smoothstep(0.40, 0.80, cover));

    // The lip: light gathers on the top edge and runs along the shelf, so the
    // highlight travels through the cloud while the cloud travels sideways.
    float lip = 1.0 - smoothstep(0.0, soft * 6.0, abs(h - topEdge));
    float travel = 0.62 + 0.38 * sin(p.x * 2.1 - t * (0.15 + 0.09 * nearness) + float(i) * 2.3);
    body = mix(body, shaftColour, lip * (0.24 + 0.62 * shaftLight + 0.12 * nearness) * travel);

    // Distance: far shelves dissolve into the air they sit in.
    body = mix(body, sky + uPale * shaftLight * 0.11, (1.0 - nearness) * 0.46);

    colour = mix(colour, body, band * (0.94 - 0.07 * nearness));
  }

  // 4. The shaft's veil continues through the deck and fogs the far shelves.
  colour += uPale * shaftLight * 0.19 + shaftColour * shaftLight * 0.20;

  // 5. Altitude haze at the very top of the frame.
  colour = mix(colour, mix(uMid, uPale, 0.30), smoothstep(0.86, 1.0, h) * 0.45);

  // 6. The storm closes in at the corners.
  vec2 vignette = p / vec2(max(aspect * 0.52, 0.001), 0.52);
  colour *= 1.0 - 0.28 * clamp(dot(vignette, vignette) * 0.55, 0.0, 1.0);

  // 7. Half an LSB of dither keeps the dark gradient out of banding country on
  //    an 8-bit display, which matters because most of this frame is near-black.
  float dither = (hash21(gl_FragCoord.xy) - 0.5) / 255.0;

  gl_FragColor = vec4(max(colour + dither, vec3(0.0)), 1.0);

  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

/** Uniforms the imperative API may write. Everything else is fixed at creation. */
export interface CloudUniforms {
  uTime: { value: number };
  uResolution: { value: THREE.Vector2 };
  uLightDir: { value: THREE.Vector3 };
  uDensity: { value: number };
  uScrollVelocity: { value: number };
  uProgress: { value: number };
  uDeep: { value: THREE.Color };
  uMid: { value: THREE.Color };
  uLight: { value: THREE.Color };
  uPale: { value: THREE.Color };
  uSignal: { value: THREE.Color };
  [key: string]: { value: unknown };
}

export interface CloudMaterial extends THREE.ShaderMaterial {
  uniforms: CloudUniforms;
}

export interface CloudMaterialOptions {
  /** Cloud coverage 0–1. Default 0.55; below 0.3 the shelves thin out. */
  density?: number;
  /** Initial scroll progress 0–1. */
  progress?: number;
}

/**
 * Build the deck material. Call once per renderer; dispose with
 * `disposeCloudMaterial` so the program is released.
 */
export function createCloudMaterial(
  palette: StormPalette,
  options: CloudMaterialOptions = {},
): CloudMaterial {
  const uniforms: CloudUniforms = {
    uTime: { value: 0 },
    uResolution: { value: new THREE.Vector2(1, 1) },
    uLightDir: { value: new THREE.Vector3(0.62, 0.34, 0.7) },
    uDensity: { value: clamp01(options.density ?? 0.55) },
    uScrollVelocity: { value: 0 },
    uProgress: { value: clamp01(options.progress ?? 0) },
    uDeep: { value: rgbToThreeColor(palette.deep) },
    uMid: { value: rgbToThreeColor(palette.mid) },
    uLight: { value: rgbToThreeColor(palette.light) },
    uPale: { value: rgbToThreeColor(palette.pale) },
    uSignal: { value: rgbToThreeColor(palette.signal) },
  };

  const material = new THREE.ShaderMaterial({
    name: 'CloudDeckMaterial',
    uniforms,
    vertexShader: CLOUD_VERTEX_SHADER,
    fragmentShader: CLOUD_FRAGMENT_SHADER,
    depthTest: false,
    depthWrite: false,
    transparent: false,
    // One quad covering the screen: nothing to sort, nothing to cull.
    blending: THREE.NoBlending,
  }) as CloudMaterial;

  // The fbm lattice needs highp. See the "Performance" note above: this is a
  // deliberate choice, not an oversight.
  material.precision = 'highp';

  return material;
}

/**
 * Push the scroll state into the shader.
 *
 * `progress` drifts the shelves (nearer ones further, which is the parallax) and
 * swings the light across the opening; `velocity` adds a small lean so the deck
 * answers the reader without a second clock. Both write uniforms in place.
 */
export function applyCloudScroll(
  material: CloudMaterial,
  progress: number,
  velocity: number,
): void {
  const p = clamp01(progress);
  material.uniforms.uProgress.value = p;
  // Clamp the parallax term: a fling should lean the deck, not tear it.
  material.uniforms.uScrollVelocity.value = Math.max(-1, Math.min(1, velocity));
  material.uniforms.uLightDir.value.setX(0.62 - p * 0.6);
}

/** Advance the slow drift. `delta` is seconds since the last frame. */
export function advanceCloudTime(material: CloudMaterial, delta: number): void {
  // A tab switch must not fast-forward the sky.
  const step = Math.min(Math.max(delta, 0), 1 / 15);
  material.uniforms.uTime.value += step;
}

export function setCloudResolution(material: CloudMaterial, width: number, height: number): void {
  material.uniforms.uResolution.value.set(width, height);
}

export function setCloudDensity(material: CloudMaterial, density: number): void {
  material.uniforms.uDensity.value = clamp01(density);
}

/** Release the program. The renderer keeps no reference afterwards. */
export function disposeCloudMaterial(material: CloudMaterial): void {
  material.dispose();
}

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(1, Math.max(0, value));
}

