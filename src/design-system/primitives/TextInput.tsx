import { forwardRef, type InputHTMLAttributes, type ReactNode } from 'react';
import { cn } from '@lib/dom';
import { Field } from './Field';
import { useFieldIds } from './internal';

export interface TextInputProps
  extends Omit<InputHTMLAttributes<HTMLInputElement>, 'id' | 'size' | 'children'> {
  readonly id?: string;
  readonly label?: string;
  readonly hint?: string;
  readonly error?: string;
  readonly inputSize?: 'sm' | 'md';
  readonly leadingIcon?: ReactNode;
  readonly trailingIcon?: ReactNode;
  readonly containerClassName?: string;
}

/**
 * Single-line text control. Numeric-looking values (CIDRs, ports, ARNs) should
 * use `NumberInput` or a mono readout rather than this.
 */
export const TextInput = forwardRef<HTMLInputElement, TextInputProps>(function TextInput(
  {
    id,
    label,
    hint,
    error,
    inputSize = 'md',
    leadingIcon,
    trailingIcon,
    className,
    containerClassName,
    required,
    ...rest
  },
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
      <div className="acp-input__wrap">
        {leadingIcon ? (
          <span className="acp-input__adorn" data-side="start" aria-hidden="true">
            {leadingIcon}
          </span>
        ) : null}
        <input
          {...rest}
          ref={ref}
          id={ids.controlId}
          className={cn('acp-input', className)}
          data-size={inputSize}
          data-adorn-start={leadingIcon ? '' : undefined}
          data-adorn-end={trailingIcon ? '' : undefined}
          required={required}
          aria-invalid={ids.invalid ? true : undefined}
          aria-describedby={ids.describedBy}
        />
        {trailingIcon ? (
          <span className="acp-input__adorn" data-side="end" aria-hidden="true">
            {trailingIcon}
          </span>
        ) : null}
      </div>
    </Field>
  );
});
