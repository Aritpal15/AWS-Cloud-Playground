import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { cn } from '@lib/dom';

export type TooltipPlacement = 'top' | 'bottom';

export interface TooltipProps {
  /** Short, plain text. Sentence case, no trailing period. */
  readonly content: ReactNode;
  readonly children: ReactNode;
  readonly placement?: TooltipPlacement;
  readonly delay?: number;
  readonly disabled?: boolean;
  readonly id?: string;
  readonly className?: string;
}

/**
 * How long a dismissal keeps the group "warm". After one tooltip closes,
 * neighbouring tooltips open immediately instead of waiting out the delay
 * again, which is what makes a toolbar of icon buttons feel fast.
 */
const WARM_WINDOW_MS = 700;

let lastDismissedAt = 0;

/**
 * Portal-free tooltip.
 *
 * - opens after `delay` on hover and immediately on keyboard focus
 * - Escape dismisses it without moving focus
 * - stays inside the trigger's stacking context by design: no portal, no
 *   layout shift, no fixed positioning to break inside a scrolling pane
 *
 * Because it is a visual affordance only, its text must duplicate the
 * accessible name of the trigger (for example an IconButton's `label`).
 * Anything a screen reader must hear belongs in a `Field` hint or body copy.
 */
export function Tooltip({
  content,
  children,
  placement = 'top',
  delay = 400,
  disabled = false,
  id,
  className,
}: TooltipProps) {
  const reactId = useId();
  const tooltipId = id ?? `acp-tooltip-${reactId}`;
  const [open, setOpen] = useState(false);
  const [instant, setInstant] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearTimer = useCallback(() => {
    if (timer.current !== null) {
      clearTimeout(timer.current);
      timer.current = null;
    }
  }, []);

  useEffect(() => clearTimer, [clearTimer]);

  const show = useCallback(
    (immediate: boolean) => {
      if (disabled) return;
      clearTimer();
      const warm = Date.now() - lastDismissedAt < WARM_WINDOW_MS;
      if (immediate || warm) {
        setInstant(warm);
        setOpen(true);
        return;
      }
      timer.current = setTimeout(() => {
        setInstant(false);
        setOpen(true);
      }, delay);
    },
    [clearTimer, delay, disabled],
  );

  const hide = useCallback(() => {
    clearTimer();
    setOpen(false);
    setInstant(false);
    lastDismissedAt = Date.now();
  }, [clearTimer]);

  // Dismissal is bound on the document rather than on the trigger, so Escape
  // closes the tooltip even if focus moved on in the meantime.
  useEffect(() => {
    if (!open) return undefined;
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') hide();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [open, hide]);

  if (disabled) {
    return <span className={cn('acp-tooltip', className)}>{children}</span>;
  }

  return (
    // The wrapper is a grouping device, not a control: it owns hover and focus
    // listeners so the trigger can stay untouched (no cloneElement, no ref
    // merging), and the trigger keeps its own role and name.
    /* eslint-disable-next-line jsx-a11y/no-static-element-interactions */
    <span
      className={cn('acp-tooltip', className)}
      onMouseEnter={() => show(false)}
      onMouseLeave={hide}
      onFocus={() => show(true)}
      onBlur={hide}
    >
      {children}
      <span
        id={tooltipId}
        role="tooltip"
        className="acp-tooltip__bubble"
        data-placement={placement}
        data-open={open ? 'true' : 'false'}
        data-instant={instant ? '' : undefined}
        aria-hidden={open ? undefined : true}
      >
        {content}
      </span>
    </span>
  );
}
