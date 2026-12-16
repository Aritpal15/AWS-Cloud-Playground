import type { ReactNode } from 'react';
import { cn } from '@lib/dom';

export interface SkeletonRegionProps {
  /** Announced once, when the region appears. Defaults to `Loading`. */
  readonly label?: string;
  readonly className?: string;
  readonly children: ReactNode;
}

/**
 * The semantic wrapper for any group of placeholder shapes.
 *
 * `role="status"` makes this a polite live region, `aria-busy="true"` tells
 * assistive technology the area is still filling in, and the label — visually
 * hidden, because sighted users can see the shapes — is the only sentence
 * spoken. The shapes inside are `aria-hidden`, so nothing else is announced.
 *
 * Announcements do not repeat on re-render: the label is a static text node, so
 * React never rewrites it, and DOM-based live regions only announce on insertion
 * or genuine text change. A re-render of the tree below it is silent.
 *
 * Nest this once per swap. Content skeletons are inert shape groups on purpose;
 * letting each one carry its own status region would put three or four competing
 * announcements inside a single lab console.
 */
export function SkeletonRegion({
  label = 'Loading',
  className,
  children,
}: SkeletonRegionProps): React.JSX.Element {
  return (
    <div
      role="status"
      aria-busy="true"
      aria-live="polite"
      className={cn('acp-skeleton-region', className)}
    >
      <span className="acp-visually-hidden">{label}</span>
      {children}
    </div>
  );
}
