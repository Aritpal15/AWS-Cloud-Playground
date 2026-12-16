import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Button, Dialog } from '@design';
import type { ButtonVariant } from '@design';

export interface ConfirmActionProps {
  /** The button that opens the dialog. Name the action, not "Delete". */
  readonly triggerLabel: string;
  /** The question the dialog asks: `Delete this bucket?`. */
  readonly title: string;
  /** What happens if confirmed, in one or two sentences. */
  readonly description: string;
  /** Confirm button label. Defaults to `Delete` for destructive actions. */
  readonly confirmLabel?: string;
  /** Cancel button label. Defaults to `Cancel`. */
  readonly cancelLabel?: string;
  /** Renders the confirm button in the danger variant and focuses Cancel. */
  readonly destructive?: boolean;
  readonly onConfirm: () => void;
  readonly onCancel?: () => void;
  readonly triggerDisabled?: boolean;
  readonly triggerVariant?: ButtonVariant;
  readonly icon?: ReactNode;
  readonly className?: string;
}

/**
 * A destructive action behind a confirmation dialog.
 *
 * Three things make this safe rather than annoying:
 *  - the trigger names the action (`Delete bucket`, not `Delete`);
 *  - the dialog leads with what will happen, not "Are you sure?";
 *  - focus starts on Cancel, Escape closes, and focus returns to the trigger.
 *
 * That means a stray Enter or Escape can never confirm, and a keyboard user is
 * never dropped back at the top of the page.
 */
export function ConfirmAction({
  triggerLabel,
  title,
  description,
  confirmLabel,
  cancelLabel = 'Cancel',
  destructive = false,
  onConfirm,
  onCancel,
  triggerDisabled = false,
  triggerVariant = 'ghost',
  icon,
  className,
}: ConfirmActionProps) {
  const [open, setOpen] = useState(false);
  const cancelRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!open) return;
    // Runs after the dialog's own focus effect, so Cancel wins.
    cancelRef.current?.focus();
  }, [open]);

  const closeWithoutConfirming = (): void => {
    setOpen(false);
    onCancel?.();
  };

  const confirm = (): void => {
    setOpen(false);
    onConfirm();
  };

  return (
    <div className={className}>
      <Button
        variant={triggerVariant}
        iconLeft={icon}
        disabled={triggerDisabled}
        onClick={() => setOpen(true)}
      >
        {triggerLabel}
      </Button>

      <Dialog
        open={open}
        onOpenChange={(next) => {
          if (!next) closeWithoutConfirming();
        }}
        title={title}
        description={description}
        size="sm"
        footer={
          <div className="acp-confirm__footer">
            <Button ref={cancelRef} onClick={closeWithoutConfirming}>
              {cancelLabel}
            </Button>
            <Button variant={destructive ? 'danger' : 'primary'} onClick={confirm}>
              {confirmLabel ?? (destructive ? 'Delete' : 'Confirm')}
            </Button>
          </div>
        }
      />
    </div>
  );
}
