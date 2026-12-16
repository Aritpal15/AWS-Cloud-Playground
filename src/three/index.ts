/**
 * `src/three` — the public surface.
 *
 * `CloudDeck` is deliberately **not** re-exported from this barrel: it is the
 * only module here that imports three.js, and re-exporting it would drag the
 * whole WebGL chunk into anything that only needs the topology diagram. The hero
 * imports it as a lazy chunk:
 *
 * ```ts
 * const CloudDeck = lazy(() => import('@three/CloudDeck'));
 * ```
 *
 * Everything below is three-free (or, for the shader helpers, imported by
 * `CloudDeck` alone), so a simulator panel can import `TopologyCanvas` and
 * `topology-types` without paying for the engine.
 */
export { CloudDeckPoster } from './fallback';
export type { CloudDeckPosterProps } from './fallback';

export { TopologyCanvas } from './TopologyCanvas';
export type { TopologyCanvasProps } from './TopologyCanvas';

export { layoutTopology, orderedLayers, orthogonalPath } from './topology-layout';
export type {
  LaidOutEdge,
  LaidOutNode,
  TopologyLayout,
  TopologyLayoutOptions,
} from './topology-layout';

export type {
  TopologyEdge,
  TopologyGraph,
  TopologyLayer,
  TopologyNode,
  TopologyNodeKind,
  TopologyPathState,
} from './topology-types';

export {
  MAX_DEVICE_PIXEL_RATIO,
  MAX_DEVICE_PIXELS,
  capDevicePixelRatio,
  resolveCloudDeckMode,
} from './capabilities';
export type { CloudCapabilityInput, CloudDeckMode } from './capabilities';

export { STORM_PALETTE_HEX, parseCssColor, readStormPalette, rgbToCss } from './palette';
export type { Rgb, StormPalette } from './palette';
