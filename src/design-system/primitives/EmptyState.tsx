import type { ReactNode } from 'react';
import { cn } from '@lib/dom';

export interface EmptyStateProps {
  /** What is not here. Sentence case, no trailing period: `No buckets yet`. */
  readonly title: string;
  /** What to do next. Always says the next step, never just that it is empty. */
  readonly body?: string;
  readonly icon?: ReactNode;
  readonly actions?: ReactNode;
  readonly className?: string;
}

/**
 * The empty state. It is an invitation to act, not a mood: a plain title, one
 * sentence naming the next step, and the action that takes it.
 */
export function EmptyState({ title, body, icon, actions, className }: EmptyStateProps) {
  return (
    <div className={cn('acp-empty', className)}>
      {icon ? (
        <span className="acp-empty__icon" aria-hidden="true">
          {icon}
        </span>
      ) : null}
      <p className="acp-empty__title">{title}</p>
      {body ? <p className="acp-empty__body">{body}</p> : null}
      {actions ? <div className="acp-empty__actions">{actions}</div> : null}
    </div>
  );
}
