import type { CSSProperties } from 'react';
import { cn } from '@lib/dom';

/** Two shapes, and only two: a structural block and a line of text. */
export type SkeletonShadeVariant = 'structural' | 'line';

/** How much of the ink ramp shows. `quiet` is for large or secondary areas. */
export type SkeletonShadeDensity = 'base' | 'quiet';

export interface SkeletonShadeProps {
  /** `structural` for blocks and media, `line` for text-shaped runs. */
  readonly variant?: SkeletonShadeVariant;
  readonly density?: SkeletonShadeDensity;
  /** Any CSS length. Pass a token: `var(--space-4)`, not a raw value. */
  readonly width?: string;
  /** Any CSS length. Omit when `aspect` should decide the height. */
  readonly height?: string;
  /** Any CSS length from the radius scale. */
  readonly radius?: string;
  /** `width / height`, e.g. `'16 / 9'`. Reserves media without a magic height. */
  readonly aspect?: string;
  readonly className?: string;
}

/** The default block height for each shape: text line, or structural block. */
const DEFAULT_HEIGHT: Readonly<Record<SkeletonShadeVariant, string>> = {
  line: 'var(--space-3)',
  structural: 'var(--space-4)',
};

const DEFAULT_RADIUS: Readonly<Record<SkeletonShadeVariant, string>> = {
  line: 'var(--radius-xs)',
  structural: 'var(--radius-sm)',
};

/**
 * Geometry reaches the stylesheet through custom properties so `skeletons.css`
 * stays the only place that knows about shapes, and nothing here has to know a
 * colour.
 */
type ShadeStyle = CSSProperties & {
  '--_w'?: string;
  '--_h'?: string;
  '--_r'?: string;
  '--_aspect'?: string;
};

/**
 * The atmospheric placeholder.
 *
 * A shaped block of the ink ramp — one translucent step of `--color-ink-150`
 * mixed over whatever surface it sits on, so the same primitive reads correctly
 * on the base surface, on a panel and on a raised card. It is never pure grey,
 * never a border, and never a gradient block: the shape is the content's own
 * silhouette.
 *
 * The one movement is a very low-opacity band of cloud-light drifting across the
 * shape on a diagonal (2600ms, transform + opacity only). It lives entirely in
 * `skeletons.css`, is composited on the shape's `::after` pseudo-element, and is
 * removed — not shortened — under `prefers-reduced-motion: reduce`, where the
 * shade is simply a still surface.
 *
 * The shape itself is `aria-hidden`: it is not content. The loading status
 * belongs to the surrounding `SkeletonRegion` (or `SkeletonSwap`), which is the
 * only thing a screen reader hears.
 */
export function SkeletonShade({
  variant = 'structural',
  density = 'base',
  width,
  height,
  radius,
  aspect,
  className,
}: SkeletonShadeProps): React.JSX.Element {
  const style: ShadeStyle = { '--_w': width ?? '100%' };

  // With `aspect` set, the height must stay `auto` or the ratio would be
  // ignored; an explicit height always wins over the ratio.
  const resolvedHeight = height ?? (aspect ? undefined : DEFAULT_HEIGHT[variant]);
  if (resolvedHeight) style['--_h'] = resolvedHeight;
  if (aspect) style['--_aspect'] = aspect;
  // Both defaults are per-variant because a text line and a structural block are
  // not the same shape: a line is a thin rule, a block is a surface.
  style['--_r'] = radius ?? DEFAULT_RADIUS[variant];

  return (
    <span
      className={cn('acp-shade', className)}
      data-variant={variant}
      data-density={density}
      style={style}
      aria-hidden="true"
    />
  );
}
