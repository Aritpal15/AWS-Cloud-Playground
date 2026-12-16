import type { ReactNode } from 'react';
import { CircleCheck, CircleX, Info, TriangleAlert, X } from 'lucide-react';
import { cn } from '@lib/dom';

export type ToastTone = 'info' | 'good' | 'warn' | 'deny';
export type ToastPosition = 'bottom-right' | 'bottom-left' | 'bottom-center' | 'top-right';

const DEFAULT_ICON = {
  info: <Info aria-hidden="true" />,
  good: <CircleCheck aria-hidden="true" />,
  warn: <TriangleAlert aria-hidden="true" />,
  deny: <CircleX aria-hidden="true" />,
} as const;

export interface ToastRegionProps {
  readonly children: ReactNode;
  readonly position?: ToastPosition;
  readonly label?: string;
  readonly className?: string;
}

/**
 * The toast list itself is the live region, so a message is announced once as
 * it is appended. The app owns the queue; this is the presentation only.
 */
export function ToastRegion({
  children,
  position = 'bottom-right',
  label = 'Notifications',
  className,
}: ToastRegionProps) {
  return (
    <div className={cn('acp-toast-region', className)} data-position={position}>
      <ol aria-live="polite" aria-atomic="false" aria-label={label} className="acp-toast-list">
        {children}
      </ol>
    </div>
  );
}

export interface ToastProps {
  readonly title: string;
  readonly description?: string;
  readonly tone?: ToastTone;
  readonly action?: ReactNode;
  readonly onDismiss?: () => void;
  readonly closeLabel?: string;
  readonly icon?: ReactNode;
  readonly className?: string;
}

/** One message. Always dismissible; never used for anything the page must show. */
export function Toast({
  title,
  description,
  tone = 'info',
  action,
  onDismiss,
  closeLabel = 'Dismiss notification',
  icon,
  className,
}: ToastProps) {
  return (
    <li className={cn('acp-toast', className)} data-tone={tone}>
      <span className="acp-toast__icon">{icon ?? DEFAULT_ICON[tone]}</span>
      <div className="acp-toast__body">
        <p className="acp-toast__title">{title}</p>
        {description ? <p className="acp-toast__description">{description}</p> : null}
        {action ? <div className="acp-toast__action">{action}</div> : null}
      </div>
      {onDismiss ? (
        <button type="button" className="acp-toast__close" onClick={onDismiss} aria-label={closeLabel}>
          <X aria-hidden="true" />
        </button>
      ) : null}
    </li>
  );
}
