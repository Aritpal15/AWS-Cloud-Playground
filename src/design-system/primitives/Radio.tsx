import { forwardRef, type InputHTMLAttributes, type ReactNode } from 'react';
import { cn } from '@lib/dom';
import { useFieldIds } from './internal';

export interface RadioProps
  extends Omit<InputHTMLAttributes<HTMLInputElement>, 'type' | 'size' | 'children'> {
  readonly label: ReactNode;
  readonly description?: string;
  readonly containerClassName?: string;
}

/** A single radio. Native semantics; the ring and the dot are drawn from tokens. */
export const Radio = forwardRef<HTMLInputElement, RadioProps>(function Radio(
  { label, description, className, containerClassName, disabled, ...rest },
  ref,
) {
  return (
    <label className={cn('acp-radio', containerClassName)}>
      <input
        {...rest}
        ref={ref}
        type="radio"
        className={cn('acp-radio__input', className)}
        disabled={disabled}
      />
      <span className="acp-radio__box" aria-hidden="true" />
      <span className="acp-radio__label">
        {label}
        {description ? <span className="acp-field__hint">{description}</span> : null}
      </span>
    </label>
  );
});

export interface RadioOption {
  readonly value: string;
  readonly label: string;
  readonly description?: string;
  readonly disabled?: boolean;
}

export interface RadioGroupProps {
  readonly name: string;
  readonly label: string;
  readonly value: string;
  readonly onValueChange: (next: string) => void;
  readonly options: readonly RadioOption[];
  readonly hint?: string;
  readonly error?: string;
  readonly orientation?: 'vertical' | 'horizontal';
  readonly required?: boolean;
  readonly disabled?: boolean;
  readonly id?: string;
  readonly className?: string;
}

/**
 * A group of radios with a real `fieldset`/`legend`, so the question and the
 * options are announced together. Arrow keys move the selection natively.
 */
export function RadioGroup({
  name,
  label,
  value,
  onValueChange,
  options,
  hint,
  error,
  orientation = 'vertical',
  required = false,
  disabled = false,
  id,
  className,
}: RadioGroupProps) {
  const ids = useFieldIds(id, hint, error);

  return (
    <fieldset
      className={cn('acp-radio-group', className)}
      data-orientation={orientation}
      id={ids.controlId}
      aria-describedby={ids.describedBy}
    >
      <legend className="acp-radio-group__legend">
        {label}
        {required ? (
          <span className="acp-field__required" aria-hidden="true">
            {' '}
            *
          </span>
        ) : null}
      </legend>

      {options.map((option) => (
        <Radio
          key={option.value}
          name={name}
          value={option.value}
          label={option.label}
          description={option.description}
          disabled={disabled || option.disabled}
          checked={value === option.value}
          required={required}
          onChange={() => onValueChange(option.value)}
        />
      ))}

      {hint ? (
        <p className="acp-field__hint" id={ids.hintId}>
          {hint}
        </p>
      ) : null}

      {error ? (
        <p className="acp-field__error" id={ids.errorId} role="alert">
          <span>{error}</span>
        </p>
      ) : null}
    </fieldset>
  );
}
