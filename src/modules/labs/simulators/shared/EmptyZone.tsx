import type { ReactNode } from 'react';
import { EmptyState } from '@design';

export interface EmptyZoneProps {
  /** What is not here yet. Sentence case, no trailing period: `No rules yet`. */
  readonly title: string;
  /** The next step, in one sentence. */
  readonly description?: string;
  readonly action?: ReactNode;
  readonly icon?: ReactNode;
  readonly className?: string;
}

/**
 * The empty state for a workbench zone.
 *
 * Same contract as the design system's `EmptyState`: say what is missing and
 * what to do next. Renamed here so a simulator author never has to remember
 * which of the two names to import.
 */
export function EmptyZone({ title, description, action, icon, className }: EmptyZoneProps) {
  return (
    <EmptyState
      title={title}
      body={description}
      actions={action}
      icon={icon}
      className={className}
    />
  );
}
