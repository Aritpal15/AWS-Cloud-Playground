import { forwardRef, type ReactNode, type SelectHTMLAttributes } from 'react';
import { ChevronDown } from 'lucide-react';
import { cn } from '@lib/dom';
import { Field } from './Field';
import { useFieldIds } from './internal';

export interface SelectOption {
  readonly value: string;
  readonly label: string;
  readonly disabled?: boolean;
}

export interface SelectProps
  extends Omit<SelectHTMLAttributes<HTMLSelectElement>, 'id' | 'size' | 'children'> {
  readonly id?: string;
  readonly label?: string;
  readonly hint?: string;
  readonly error?: string;
  readonly inputSize?: 'sm' | 'md';
  readonly options?: readonly SelectOption[];
  /** Leading disabled option, for "choose a region" style controls. */
  readonly placeholder?: string;
  readonly children?: ReactNode;
  readonly containerClassName?: string;
}

/**
 * Native `<select>` underneath, restyled. A custom listbox is prettier and
 * worse: it loses the platform picker on mobile, type-ahead on Windows and the
 * OS-level accessibility tree. This keeps all three.
 */
export const Select = forwardRef<HTMLSelectElement, SelectProps>(function Select(
  {
    id,
    label,
    hint,
    error,
    inputSize = 'md',
    options,
    placeholder,
    children,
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
        <select
          {...rest}
          ref={ref}
          id={ids.controlId}
          className={cn('acp-select', className)}
          data-size={inputSize}
          required={required}
          aria-invalid={ids.invalid ? true : undefined}
          aria-describedby={ids.describedBy}
        >
          {placeholder ? (
            <option value="" disabled>
              {placeholder}
            </option>
          ) : null}
          {options
            ? options.map((option) => (
                <option key={option.value} value={option.value} disabled={option.disabled}>
                  {option.label}
                </option>
              ))
            : children}
        </select>
        <span className="acp-select__chevron" aria-hidden="true">
          <ChevronDown />
        </span>
      </div>
    </Field>
  );
});
