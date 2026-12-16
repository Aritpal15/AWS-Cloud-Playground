import { useCallback, useEffect, useId, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { cn, trapFocus } from '@lib/dom';

export type DialogSize = 'sm' | 'md' | 'lg' | 'xl';

export interface DialogProps {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly title: string;
  readonly description?: string;
  /** 400 / 560 / 720 / 880px. */
  readonly size?: DialogSize;
  readonly footer?: ReactNode;
  readonly children?: ReactNode;
  /** Set false while a destructive action is in flight, so a stray Escape
   *  cannot throw away the decision mid-request. */
  readonly dismissible?: boolean;
  readonly closeLabel?: string;
  readonly className?: string;
}

/**
 * Modal dialog.
 *
 * Deliberately not `<dialog>`: the native element cannot be styled consistently
 * across the browsers we support and its focus handling differs per engine.
 * This implementation uses `trapFocus` from `@lib/dom`, closes on Escape and on
 * a scrim click, marks itself `aria-modal`, and returns focus to whatever
 * opened it.
 */
export function Dialog({
  open,
  onOpenChange,
  title,
  description,
  size = 'md',
  footer,
  children,
  dismissible = true,
  closeLabel = 'Close dialog',
  className,
}: DialogProps) {
  const panelRef = useRef<HTMLDivElement | null>(null);
  const returnFocusTo = useRef<HTMLElement | null>(null);
  const baseId = useId();
  const titleId = `acp-dialog-title-${baseId}`;
  const descriptionId = `acp-dialog-description-${baseId}`;

  const close = useCallback(() => onOpenChange(false), [onOpenChange]);

  useEffect(() => {
    if (!open) return undefined;

    returnFocusTo.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;

    const panel = panelRef.current;
    // Focus the panel, not the first control: the panel carries the title and
    // description, so a screen reader reads the dialog before reaching the
    // close button, and no destructive control is focused by accident.
    panel?.focus();

    const releaseTrap = panel ? trapFocus(panel) : () => undefined;

    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape') return;
      event.stopPropagation();
      if (dismissible) close();
    };

    // Clicking away is handled here rather than with a handler on the scrim: a
    // document listener is the same behaviour without putting an interaction on
    // a presentational element.
    const onPointerDown = (event: MouseEvent): void => {
      if (!dismissible) return;
      const target = event.target;
      if (panel && target instanceof Node && !panel.contains(target)) close();
    };

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('mousedown', onPointerDown);

    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('mousedown', onPointerDown);
      document.body.style.overflow = previousOverflow;
      releaseTrap();
      returnFocusTo.current?.focus();
    };
  }, [open, close, dismissible]);

  if (!open || typeof document === 'undefined') return null;

  return createPortal(
    <div className="acp-dialog__scrim">
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={description ? descriptionId : undefined}
        className={cn('acp-dialog', className)}
        data-size={size}
        tabIndex={-1}
      >
        <div className="acp-dialog__header">
          <div className="acp-dialog__heading">
            <h2 className="acp-dialog__title" id={titleId}>
              {title}
            </h2>
            {description ? (
              <p className="acp-dialog__description" id={descriptionId}>
                {description}
              </p>
            ) : null}
          </div>
          {dismissible ? (
            <button type="button" className="acp-dialog__close" onClick={close} aria-label={closeLabel}>
              <X aria-hidden="true" />
            </button>
          ) : null}
        </div>

        {children ? <div className="acp-dialog__body">{children}</div> : null}
        {footer ? <div className="acp-dialog__footer">{footer}</div> : null}
      </div>
    </div>,
    document.body,
  );
}
