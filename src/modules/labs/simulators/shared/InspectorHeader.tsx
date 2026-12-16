import type { ReactNode } from 'react';
import { CopyableValue } from '@design';
import { truncateMiddle } from '@lib/format';
import { cn } from '@lib/dom';

export interface InspectorHeaderProps {
  /** The selected resource's display name. Sentence case. */
  readonly title: string;
  /** One line of context: `Bucket in us-east-1`. */
  readonly subtitle?: string;
  /** Stable identifier shown in mono with a copy button: an ARN, an id, a CIDR. */
  readonly id?: string;
  /** Accessible name for the copy control. Defaults to `Copy <title> identifier`. */
  readonly copyLabel?: string;
  readonly status?: ReactNode;
  readonly meta?: ReactNode;
  readonly actions?: ReactNode;
  readonly className?: string;
}

/**
 * The head of the inspector rail: what is selected, how to identify it, and
 * what you can do to it.
 *
 * The identifier is rendered through `CopyableValue`, so an ARN is copied
 * exactly as AWS reports it rather than retyped by hand.
 */
export function InspectorHeader({
  title,
  subtitle,
  id,
  copyLabel,
  status,
  meta,
  actions,
  className,
}: InspectorHeaderProps) {
  return (
    <header className={cn('acp-inspector-head', className)}>
      <div className="acp-inspector-head__main">
        <h2 className="acp-inspector-head__title">{title}</h2>
        {subtitle ? <p className="acp-inspector-head__subtitle">{subtitle}</p> : null}
        {id ? (
          <div className="acp-inspector-head__id">
            <CopyableValue
              value={id}
              display={truncateMiddle(id, 40)}
              label={copyLabel ?? `Copy ${title} identifier`}
            />
          </div>
        ) : null}
        {meta ? <div className="acp-inspector-head__id">{meta}</div> : null}
      </div>
      <div className="acp-inspector-head__aside">
        {status}
        {actions}
      </div>
    </header>
  );
}
