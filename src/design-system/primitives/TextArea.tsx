import { forwardRef, type TextareaHTMLAttributes } from 'react';
import { cn } from '@lib/dom';
import { Field } from './Field';
import { useFieldIds } from './internal';

export interface TextAreaProps
  extends Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, 'id' | 'children'> {
  readonly id?: string;
  readonly label?: string;
  readonly hint?: string;
  readonly error?: string;
  readonly containerClassName?: string;
}

/** Multi-line control. Used for IAM policy documents and free-text notes. */
export const TextArea = forwardRef<HTMLTextAreaElement, TextAreaProps>(function TextArea(
  { id, label, hint, error, className, containerClassName, required, rows = 6, ...rest },
  ref,
) {
  const ids = useFieldIds(id, hint, error);

  return (
    <Field
      className={containerClassName}
      id={ids.controlId}
      label={label}
      hint={hint}
      error={error}
      required={required}
      hintId={ids.hintId}
      errorId={ids.errorId}
    >
      <textarea
        {...rest}
        ref={ref}
        id={ids.controlId}
        rows={rows}
        required={required}
        className={cn('acp-textarea', className)}
        aria-invalid={ids.invalid ? true : undefined}
        aria-describedby={ids.describedBy}
      />
    </Field>
  );
});
