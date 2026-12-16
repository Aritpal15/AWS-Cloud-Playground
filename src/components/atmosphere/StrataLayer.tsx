import type { CSSProperties } from 'react';
import { cn } from '@lib/dom';

export interface StrataBand {
  /** Vertical position as a percentage of the container. */
  readonly top: number;
  /** Band height as a percentage of the container. */
  readonly height: number;
  /** Peak alpha of the neutral tone at the band's centre, 0–1. */
  readonly alpha: number;
}

/**
 * Hand-placed cloud strata. Deliberately not random: a random deck re-rolls on
 * every mount and stops being a place.
 */
const STRATA: readonly StrataBand[] = [
  { top: 8, height: 18, alpha: 0.34 },
  { top: 27, height: 13, alpha: 0.22 },
  { top: 44, height: 21, alpha: 0.42 },
  { top: 62, height: 15, alpha: 0.26 },
  { top: 76, height: 19, alpha: 0.38 },
  { top: 90, height: 12, alpha: 0.2 },
];

export interface StrataLayerProps {
  readonly intensity?: 'soft' | 'medium';
  /** Overrides the built-in deck. Pass your own for a sectioned backdrop. */
  readonly bands?: readonly StrataBand[];
  readonly className?: string;
}

/**
 * Layered CSS cloud strata: stacked neutral tone bands, edge to edge, no hue
 * gradient anywhere. This is the still backdrop under the WebGL cloud deck and
 * the reduced-motion substitute for it, so it must read as weather on its own.
 */
export function StrataLayer({ intensity = 'medium', bands = STRATA, className }: StrataLayerProps) {
  const scale = intensity === 'soft' ? 0.6 : 1;

  return (
    <div className={cn('acp-strata', className)} data-intensity={intensity} aria-hidden="true">
      {bands.map((band) => (
        <span
          key={`${band.top}-${band.height}`}
          className="acp-strata__band"
          style={
            {
              '--_top': `${band.top}%`,
              '--_h': `${band.height}%`,
              '--_a': `${Math.round(band.alpha * scale * 100)}%`,
            } as CSSProperties
          }
        />
      ))}
    </div>
  );
}
