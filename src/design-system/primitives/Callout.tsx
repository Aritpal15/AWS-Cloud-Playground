import type { ReactNode } from 'react';
import { CircleCheck, Info, ShieldAlert, TriangleAlert } from 'lucide-react';
import { cn } from '@lib/dom';

export type CalloutVariant = 'info' | 'warning' | 'deny' | 'good';

const DEFAULT_ICON = {
  info: <Info aria-hidden="true" />,
  warning: <TriangleAlert aria-hidden="true" />,
  deny: <ShieldAlert aria-hidden="true" />,
  good: <CircleCheck aria-hidden="true" />,
} as const;

export interface CalloutProps {
  readonly variant?: CalloutVariant;
  readonly title?: string;
  readonly children: ReactNode;
  /** One action, only when the callout is asking for something. */
  readonly action?: ReactNode;
  readonly icon?: ReactNode;
  readonly className?: string;
}

/**
 * Inline explanation attached to content.
 *
 * `deny` is for an operation the simulation refused (an IAM explicit deny, a
 * missing security-group rule), `warning` for something that will fail, `good`
 * for verified-correct configuration, `info` for context. Never used as a
 * toast: transient messages belong in the toast region.
 */
export function Callout({ variant = 'info', title, children, action, icon, className }: CalloutProps) {
  return (
    <div className={cn('acp-callout', className)} data-variant={variant}>
      <span className="acp-callout__icon">{icon ?? DEFAULT_ICON[variant]}</span>
      <div className="acp-callout__body">
        {title ? <p className="acp-callout__title">{title}</p> : null}
        <div className="acp-callout__content">{children}</div>
        {action ? <div className="acp-callout__action">{action}</div> : null}
      </div>
    </div>
  );
}
