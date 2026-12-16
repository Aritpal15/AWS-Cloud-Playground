/**
 * The one function in the palette that needs three.js.
 *
 * It lives alone, on purpose. `palette.ts` is imported by the poster
 * (`three/fallback.ts`, which paints before the WebGL chunk exists) and by the
 * `@three` barrel that the VPC and security-group consoles reach through
 * `TopologyCanvas`. A single `import * as THREE` in `palette.ts` therefore used
 * to pull the whole 524 kB engine into the landing page's first paint and into
 * two simulator routes that never touch a 3D context.
 *
 * Only the modules that build a `THREE.Color` may import this file: `CloudDeck`'s
 * material and the dev preview. Everything else stays free of three.js.
 */
import * as THREE from 'three';
import type { Rgb } from './palette';

/** Convert 0–255 sRGB into a `THREE.Color` (linear working space). */
export function rgbToThreeColor(rgb: Rgb): THREE.Color {
  const color = new THREE.Color();
  color.setRGB(rgb.r / 255, rgb.g / 255, rgb.b / 255, THREE.SRGBColorSpace);
  return color;
}
