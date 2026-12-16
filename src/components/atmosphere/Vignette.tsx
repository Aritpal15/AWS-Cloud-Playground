import { cn } from '@lib/dom';

export interface VignetteProps {
  readonly strength?: 'soft' | 'strong';
  readonly className?: string;
}

/**
 * The edge falloff that keeps the eye on the middle of a scene.
 *
 * Neutral only: the page surface fading out radially. It sits under text, over
 * the cloud deck, and never carries colour of its own.
 */
export function Vignette({ strength = 'soft', className }: VignetteProps) {
  return <div className={cn('acp-vignette', className)} data-strength={strength} aria-hidden="true" />;
}
