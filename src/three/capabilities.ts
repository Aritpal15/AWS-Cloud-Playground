/**
 * Capability decisions for the hero scene, kept pure so they can be tested
 * without a browser.
 */

/** Hard ceiling from the spec: the deck never renders above 1.75× dpr. */
export const MAX_DEVICE_PIXEL_RATIO = 1.75;

/**
 * Floor. The deck is soft cloud, not text: on a very large canvas it is better
 * to shade fewer pixels and let the GPU upscale than to miss the frame. This is
 * the only place in the product where a sub-native ratio is allowed, and it only
 * engages above the pixel budget below.
 */
export const MIN_DEVICE_PIXEL_RATIO = 0.5;

/**
 * A second ceiling the spec does not mention but a 4K laptop needs: the fragment
 * cost is per device pixel, so 1.75× on a 3840×2160 surface would shade 25M
 * pixels a frame. Above this budget the ratio is reduced — never the layout.
 * 4.2M is chosen so a 1440×900 laptop still gets the full 1.75×; only a 1440p or
 * 4K surface is reduced.
 */
export const MAX_DEVICE_PIXELS = 4_200_000;

export type CloudDeckMode = 'live' | 'poster';

export interface CloudCapabilityInput {
  /** `isWebGLAvailable()` from `@lib/dom`. */
  webgl: boolean;
  /** `isReducedMotion()` from `@motion/reducedMotion`. */
  reducedMotion: boolean;
}

/**
 * `live` only when there is a WebGL context to draw into **and** the user did
 * not ask for reduced motion. Everything else gets the static poster frame,
 * which is a real, finished image rather than an empty box.
 */
export function resolveCloudDeckMode(input: CloudCapabilityInput): CloudDeckMode {
  if (!input.webgl) return 'poster';
  if (input.reducedMotion) return 'poster';
  return 'live';
}

/**
 * The pixel ratio the renderer should use for a given drawing surface.
 *
 * `devicePixelRatio` is clamped to the 1.75× ceiling first, then to a device
 * pixel budget, then floored at `MIN_DEVICE_PIXEL_RATIO` so a pathological
 * viewport cannot produce a soup of pixels.
 */
export function capDevicePixelRatio(
  devicePixelRatio: number,
  width: number,
  height: number,
): number {
  const safeRatio = Number.isFinite(devicePixelRatio) ? devicePixelRatio : 1;
  const safeWidth = Math.max(1, Math.floor(width));
  const safeHeight = Math.max(1, Math.floor(height));

  const capped = Math.min(Math.max(safeRatio, MIN_DEVICE_PIXEL_RATIO), MAX_DEVICE_PIXEL_RATIO);
  const budgetRatio = Math.sqrt(MAX_DEVICE_PIXELS / (safeWidth * safeHeight));

  return Math.max(MIN_DEVICE_PIXEL_RATIO, Math.min(capped, budgetRatio));
}

