import { cn } from '@lib/dom';

export type ScrimDirection = 'top' | 'bottom' | 'both' | 'left' | 'right';
export type ScrimStrength = 'soft' | 'strong';

export interface ScrimProps {
  readonly direction?: ScrimDirection;
  readonly strength?: ScrimStrength;
  readonly className?: string;
}

/**
 * A neutral gradient that guarantees text contrast over the cloud deck.
 *
 * It reads as haze, not as glass: one ramp value fading to transparent, no hue
 * shift, no blur, no backdrop filter.
 */
export function Scrim({ direction = 'top', strength = 'soft', className }: ScrimProps) {
  return (
    <div
      className={cn('acp-scrim', className)}
      data-direction={direction}
      data-strength={strength}
      aria-hidden="true"
    />
  );
}
