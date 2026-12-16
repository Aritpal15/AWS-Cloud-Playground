/**
 * The static poster frame for the hero.
 *
 * Rendered when WebGL is unavailable, when the device is not capable enough, or
 * when the user asked for reduced motion. It is deliberately **three.js-free**:
 * importing it must not pull the WebGL chunk, because the whole point is that the
 * hero can show this instead of loading that chunk.
 *
 * It is drawn from the same idea as the shader — a stack of cloud shelves seen
 * from above, one shaft of cool light breaking through the gap between them —
 * but built from explicit SVG paths rather than turbulence, so the shelf edges
 * stay crisp at every size. Everything is deterministic: no randomness, no
 * animation, no network requests, no fonts.
 *
 * The shelves carry a body gradient (mid slope down to deep) rather than a flat
 * fill: a flat `deep` on the `deep` page colour is an invisible shelf, which is
 * what the first version of this poster looked like once it was rendered. The
 * lip is the only bright edge, and it is brightest where the shaft crosses it,
 * so the still frame reads as the same weather as the live deck.
 */
import { createElement, type CSSProperties, type ReactElement } from 'react';

import { STORM_PALETTE_HEX } from './palette';

export interface CloudDeckPosterProps {
  /** Sizing/positioning from the hero. The poster fills its container. */
  className?: string;
  /**
   * Accessible name. Leave undefined when a heading next to the poster already
   * describes the scene — the poster is then hidden from assistive technology.
   */
  label?: string;
}

const W = 1200;
const H = 675;

/** Where the shaft enters the deck, as a fraction of the frame width. */
const SHAFT_X = 0.54;

/**
 * A cloud shelf: a wavy top edge closed down to the bottom of the frame.
 *
 * Two out-of-phase sine terms give the lumpy, non-repeating silhouette of an
 * altocumulus deck without any randomness, so the still frame is identical on
 * every render and in every screenshot.
 */
function shelfEdgeY(x: number, baseY: number, amplitude: number, phase: number, skew: number): number {
  return (
    baseY +
    Math.sin(x / 210 + phase) * amplitude +
    Math.sin(x / 83 + phase * 2.7) * amplitude * 0.42 +
    Math.cos(x / 397 + phase * 0.7) * amplitude * 0.5 +
    ((x - W / 2) / W) * skew
  );
}

function shelfPath(baseY: number, amplitude: number, phase: number, skew = 0): string {
  const points: string[] = [];
  for (let x = -180; x <= W + 180; x += 40) {
    points.push(`${x},${shelfEdgeY(x, baseY, amplitude, phase, skew).toFixed(1)}`);
  }
  return `M ${points.join(' L ')} L ${W + 180},${H + 60} L -180,${H + 60} Z`;
}

/** The same silhouette reused as a hairline so each shelf catches the light. */
function shelfLip(baseY: number, amplitude: number, phase: number, skew = 0): string {
  const points: string[] = [];
  for (let x = -180; x <= W + 180; x += 40) {
    points.push(`${x},${shelfEdgeY(x, baseY, amplitude, phase, skew).toFixed(1)}`);
  }
  return `M ${points.join(' L ')}`;
}

interface Shelf {
  readonly baseY: number;
  readonly amplitude: number;
  readonly phase: number;
  readonly skew: number;
  readonly top: string;
  readonly bottom: string;
  readonly bodyOpacity: number;
  readonly lipOpacity: number;
  readonly blur: number;
}

/**
 * Far shelf (highest, faintest) to near shelf (lowest, darkest). The deck reads
 * as depth because each shelf occludes the one behind it, and because the far
 * ones sit closer to the air they are seen through.
 */
const SHELVES: readonly Shelf[] = [
  { baseY: 208, amplitude: 26, phase: 0.4, skew: -18, top: STORM_PALETTE_HEX.mid, bottom: STORM_PALETTE_HEX.deep, bodyOpacity: 0.55, lipOpacity: 0.55, blur: 2.6 },
  { baseY: 286, amplitude: 22, phase: 2.1, skew: 12, top: STORM_PALETTE_HEX.mid, bottom: STORM_PALETTE_HEX.deep, bodyOpacity: 0.62, lipOpacity: 0.46, blur: 2.2 },
  { baseY: 362, amplitude: 30, phase: 4.2, skew: -26, top: STORM_PALETTE_HEX.mid, bottom: STORM_PALETTE_HEX.deep, bodyOpacity: 0.74, lipOpacity: 0.34, blur: 1.9 },
  { baseY: 444, amplitude: 24, phase: 1.3, skew: 20, top: STORM_PALETTE_HEX.mid, bottom: STORM_PALETTE_HEX.deep, bodyOpacity: 0.86, lipOpacity: 0.2, blur: 1.6 },
  { baseY: 528, amplitude: 18, phase: 3.4, skew: -10, top: STORM_PALETTE_HEX.mid, bottom: STORM_PALETTE_HEX.deep, bodyOpacity: 0.94, lipOpacity: 0.1, blur: 1.3 },
];

function buildPoster(label: string | undefined): ReactElement {
  const h = createElement;
  const accessible = label
    ? { role: 'img', 'aria-label': label }
    : { 'aria-hidden': true as const, role: 'presentation' as const };

  return h(
    'svg',
    {
      viewBox: `0 0 ${W} ${H}`,
      preserveAspectRatio: 'xMidYMid slice',
      width: '100%',
      height: '100%',
      focusable: 'false',
      ...accessible,
      style: { display: 'block', width: '100%', height: '100%' } satisfies CSSProperties,
    },
    h('defs', { key: 'defs' }, [
      // Sky: dark above the deck, one pale band where the light gets through,
      // dark again below. This is the whole mood of the scene in five stops.
      h('linearGradient', { id: 'acp-poster-sky', key: 'sky', x1: '0', y1: '0', x2: '0', y2: '1' }, [
        h('stop', { key: 'a', offset: '0', stopColor: STORM_PALETTE_HEX.deep }),
        h('stop', { key: 'b', offset: '0.22', stopColor: STORM_PALETTE_HEX.mid }),
        h('stop', { key: 'c', offset: '0.34', stopColor: STORM_PALETTE_HEX.light }),
        h('stop', { key: 'd', offset: '0.48', stopColor: STORM_PALETTE_HEX.mid }),
        h('stop', { key: 'e', offset: '0.7', stopColor: STORM_PALETTE_HEX.deep }),
        h('stop', { key: 'f', offset: '1', stopColor: STORM_PALETTE_HEX.deep }),
      ]),
      // One body gradient per shelf: lit along the top, deep underneath.
      ...SHELVES.flatMap((shelf, index) =>
        h(
          'linearGradient',
          {
            key: `grade-${index}`,
            id: `acp-poster-grade-${index}`,
            x1: '0',
            y1: String(shelf.baseY),
            x2: '0',
            y2: String(shelf.baseY + 120),
            gradientUnits: 'userSpaceOnUse',
          },
          [
            h('stop', { key: 'a', offset: '0', stopColor: shelf.top, stopOpacity: '0.95' }),
            h('stop', { key: 'b', offset: '0.34', stopColor: shelf.bottom, stopOpacity: '0.98' }),
            h('stop', { key: 'c', offset: '1', stopColor: shelf.bottom }),
          ],
        ),
      ),
      // The shaft: cool light falling from the gap, angled to match the shelves.
      h('linearGradient', { id: 'acp-poster-shaft', key: 'shaft', x1: '0.42', y1: '0', x2: '0.6', y2: '1' }, [
        h('stop', { key: 'a', offset: '0', stopColor: STORM_PALETTE_HEX.pale, stopOpacity: '0.4' }),
        h('stop', { key: 'b', offset: '0.42', stopColor: STORM_PALETTE_HEX.light, stopOpacity: '0.18' }),
        h('stop', { key: 'c', offset: '1', stopColor: STORM_PALETTE_HEX.mid, stopOpacity: '0' }),
      ]),
      // Text protection: the headline sits over the near shelves, so the bottom
      // of the frame is pulled back down to the page colour.
      h('linearGradient', { id: 'acp-poster-scrim', key: 'scrim', x1: '0', y1: '0', x2: '0', y2: '1' }, [
        h('stop', { key: 'a', offset: '0', stopColor: STORM_PALETTE_HEX.deep, stopOpacity: '0' }),
        h('stop', { key: 'b', offset: '0.55', stopColor: STORM_PALETTE_HEX.deep, stopOpacity: '0.5' }),
        h('stop', { key: 'c', offset: '1', stopColor: STORM_PALETTE_HEX.deep, stopOpacity: '0.92' }),
      ]),
      h('radialGradient', { id: 'acp-poster-vignette', key: 'vignette', cx: '0.5', cy: '0.4', r: '0.78' }, [
        h('stop', { key: 'a', offset: '0.4', stopColor: STORM_PALETTE_HEX.deep, stopOpacity: '0' }),
        h('stop', { key: 'b', offset: '1', stopColor: STORM_PALETTE_HEX.deep, stopOpacity: '0.7' }),
      ]),
      // Light has no edges: the shaft polygon is blurred hard so it reads as a
      // shaft of daylight rather than a geometric beam.
      h('filter', { id: 'acp-poster-shaft-blur', key: 'shaftBlur', x: '-30%', y: '-10%', width: '160%', height: '120%' }, [
        h('feGaussianBlur', { key: 'b', stdDeviation: '38' }),
      ]),
    ]),
    h('rect', { key: 'sky', width: W, height: H, fill: 'url(#acp-poster-sky)' }),
    // The air between the shelves: a wide, soft light where the shaft crosses.
    h('ellipse', {
      key: 'haze',
      cx: W * SHAFT_X,
      cy: H * 0.3,
      rx: W * 0.24,
      ry: H * 0.3,
      fill: STORM_PALETTE_HEX.pale,
      opacity: '0.07',
      filter: 'url(#acp-poster-shaft-blur)',
    }),
    h('g', { key: 'shaftGroup', filter: 'url(#acp-poster-shaft-blur)' }, [
      h('polygon', {
        key: 'shaft',
        points: `${W * 0.47},-40 ${W * 0.58},-40 ${W * 0.68},${H + 40} ${W * 0.26},${H + 40}`,
        fill: 'url(#acp-poster-shaft)',
      }),
    ]),
    ...SHELVES.flatMap((shelf, index) => {
      const id = `acp-poster-blur-${index}`;
      return [
        h('filter', { key: `filter-${index}`, id, x: '-5%', y: '-12%', width: '110%', height: '130%' }, [
          h('feGaussianBlur', { key: 'b', stdDeviation: String(shelf.blur) }),
        ]),
        h('g', { key: `shelf-${index}`, filter: `url(#${id})` }, [
          h('path', {
            key: 'body',
            d: shelfPath(shelf.baseY, shelf.amplitude, shelf.phase, shelf.skew),
            fill: `url(#acp-poster-grade-${index})`,
            opacity: shelf.bodyOpacity,
          }),
          h('path', {
            key: 'lip',
            d: shelfLip(shelf.baseY, shelf.amplitude, shelf.phase, shelf.skew),
            fill: 'none',
            stroke: STORM_PALETTE_HEX.pale,
            strokeWidth: 1.6,
            strokeLinecap: 'round',
            opacity: shelf.lipOpacity,
          }),
        ]),
      ];
    }),
    h('rect', { key: 'scrim', width: W, height: H, fill: 'url(#acp-poster-scrim)' }),
    h('rect', { key: 'vignette', width: W, height: H, fill: 'url(#acp-poster-vignette)' }),
  );
}

/**
 * The poster, sized to its container. Position it like the canvas:
 * `position: absolute; inset: 0;`.
 */
export function CloudDeckPoster({ className, label }: CloudDeckPosterProps): ReactElement {
  return createElement(
    'div',
    {
      className,
      'data-cloud-deck': 'poster',
      style: {
        position: 'absolute',
        inset: 0,
        overflow: 'hidden',
        backgroundColor: STORM_PALETTE_HEX.deep,
        pointerEvents: 'none',
      } satisfies CSSProperties,
    },
    buildPoster(label),
  );
}

export default CloudDeckPoster;
