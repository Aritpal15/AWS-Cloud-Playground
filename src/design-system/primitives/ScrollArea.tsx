import type { ReactNode } from 'react';
import { cn } from '@lib/dom';

export interface ScrollAreaProps {
  readonly children: ReactNode;
  /** Any CSS length. Pass a token, e.g. `var(--space-24)`. */
  readonly maxHeight?: string;
  readonly axis?: 'y' | 'x' | 'both';
  /** Required when the region scrolls: a focusable region needs a name. */
  readonly label: string;
  readonly className?: string;
}

/**
 * Keyboard-reachable scroll container.
 *
 * A pane that scrolls and cannot be focused is unreachable without a mouse or a
 * trackpad, so this is a `tabindex="0"` region with a name: arrow keys scroll it
 * and a screen reader announces what it is.
 */
export function ScrollArea({ children, maxHeight, axis = 'y', label, className }: ScrollAreaProps) {
  return (
    <div
      className={cn('acp-scroll', className)}
      data-axis={axis}
      style={maxHeight ? { maxHeight } : undefined}
      // A scrollable pane with no focusable children cannot be scrolled from the
      // keyboard. WAI-ARIA APG recommends making the region itself focusable and
      // naming it, which is exactly what the two attributes below do; the a11y
      // linter's default rule set cannot express that exception.
      /* eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex */
      tabIndex={0}
      role="region"
      aria-label={label}
    >
      {children}
    </div>
  );
}
