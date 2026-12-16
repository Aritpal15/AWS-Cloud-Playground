import type { HTMLAttributes, ReactNode } from 'react';
import { CircleAlert } from 'lucide-react';
import { cn } from '@lib/dom';

export interface FieldProps extends Omit<HTMLAttributes<HTMLDivElement>, 'id' | 'children'> {
  /** Id of the control this field labels. Must match the control's own id. */
  readonly id?: string;
  readonly label?: string;
  readonly hint?: string;
  readonly error?: string;
  readonly required?: boolean;
  /** Keeps the label for assistive technology but not for the eye. */
  readonly hideLabel?: boolean;
  readonly hintId?: string;
  readonly errorId?: string;
  readonly children: ReactNode;
}

/**
 * Label, control, hint, error — in that order, with the ids already wired.
 *
 * The error is a `role="alert"` so it is announced the moment it appears, and
 * every control that renders inside a Field points its `aria-describedby` at
 * both the hint and the error.
 */
export function Field({
  id,
  label,
  hint,
  error,
  required = false,
  hideLabel = false,
  hintId,
  errorId,
  className,
  children,
  ...rest
}: FieldProps) {
  const labelId = id ? `${id}-label` : undefined;

  return (
    <div {...rest} className={cn('acp-field', className)}>
      {label ? (
        <label
          className={cn('acp-field__label', hideLabel && 'acp-visually-hidden')}
          htmlFor={id}
          id={hideLabel ? labelId : undefined}
        >
          {label}
          {required ? (
            <span className="acp-field__required" aria-hidden="true">
              *
            </span>
          ) : null}
        </label>
      ) : null}

      {children}

      {hint ? (
        <p className="acp-field__hint" id={hintId}>
          {hint}
        </p>
      ) : null}

      {error ? (
        <p className="acp-field__error" id={errorId} role="alert">
          <CircleAlert aria-hidden="true" />
          <span>{error}</span>
        </p>
      ) : null}
    </div>
  );
}
