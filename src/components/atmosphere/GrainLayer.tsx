import { cn } from '@lib/dom';

export interface GrainLayerProps {
  /** 0–1. Above 0.08 the grain starts to read as dirt rather than air. */
  readonly opacity?: number;
  readonly blend?: 'overlay' | 'normal';
  readonly className?: string;
}

/**
 * A fixed, tileable neutral grain over a scene.
 *
 * The texture is a 160px raster generated once from an SVG turbulence filter, so
 * it costs no runtime work and never animates. It gives the flat dark surfaces
 * the tooth of a printed cloud atlas instead of the plastic look of a gradient.
 */
export function GrainLayer({ opacity = 0.05, blend = 'overlay', className }: GrainLayerProps) {
  return (
    <div
      className={cn('acp-grain', className)}
      data-blend={blend}
      style={{ opacity }}
      aria-hidden="true"
    />
  );
}
