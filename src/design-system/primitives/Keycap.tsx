import type { ReactNode } from 'react';
import { cn } from '@lib/dom';

export interface KeycapProps {
  readonly children: ReactNode;
  readonly size?: 'sm' | 'md';
  readonly className?: string;
}

/**
 * A keyboard key. Shortcuts in this product are single keys or pairs, so one
 * keycap per physical key and nothing invented the user cannot actually press.
 */
export function Keycap({ children, size = 'md', className }: KeycapProps) {
  return (
    <kbd className={cn('acp-keycap', className)} data-size={size}>
      {children}
    </kbd>
  );
}

export interface KeycapGroupProps {
  /** Keys of one shortcut, rendered in order: `['⌘', 'K']`. */
  readonly keys: readonly string[];
  readonly size?: 'sm' | 'md';
  readonly className?: string;
}

/** A shortcut rendered as consecutive keycaps, joined for screen readers. */
export function KeycapGroup({ keys, size = 'md', className }: KeycapGroupProps) {
  return (
    <span className={cn('acp-keycap-group', className)} aria-label={keys.join(' plus ')}>
      {keys.map((key) => (
        <Keycap key={key} size={size}>
          {key}
        </Keycap>
      ))}
    </span>
  );
}
