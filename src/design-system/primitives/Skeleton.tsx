import type { CSSProperties } from 'react';
import { cn } from '@lib/dom';

export interface SkeletonProps {
  /** Any CSS length. Pass a token, e.g. `var(--space-4)`, not a raw value. */
  readonly width?: string;
  readonly height?: string;
  readonly radius?: string;
  readonly className?: string;
}

/**
 * Loading placeholder. Deliberately still: a looping shimmer is decoration, and
 * `docs/DESIGN.md` rules out decorative motion that loops. The shape of the
 * content is the point, not the pulse.
 */
export function Skeleton({ width = '100%', height = 'var(--space-4)', radius, className }: SkeletonProps) {
  const style: CSSProperties = { width, height };
  if (radius) style.borderRadius = radius;

  return <span className={cn('acp-skeleton', className)} style={style} aria-hidden="true" />;
}

export interface SkeletonTextProps {
  readonly lines?: number;
  readonly className?: string;
}

/** Paragraph placeholder. The last line is short, the way a paragraph ends. */
export function SkeletonText({ lines = 3, className }: SkeletonTextProps) {
  return (
    <span className={cn('acp-skeleton-stack', className)} aria-hidden="true">
      {Array.from({ length: lines }, (_, index) => (
        <Skeleton
          key={index}
          height="var(--space-3)"
          width={index === lines - 1 ? '62%' : '100%'}
          radius="var(--radius-xs)"
        />
      ))}
    </span>
  );
}
