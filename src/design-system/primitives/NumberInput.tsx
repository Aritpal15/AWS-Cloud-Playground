import { forwardRef, type FocusEvent, type InputHTMLAttributes } from 'react';
import { Minus, Plus } from 'lucide-react';
import { cn } from '@lib/dom';
import { Field } from './Field';
import { useFieldIds } from './internal';

export interface NumberInputProps
  extends Omit<
    InputHTMLAttributes<HTMLInputElement>,
    'id' | 'size' | 'type' | 'children' | 'value' | 'onChange'
  > {
  readonly id?: string;
  readonly label?: string;
  readonly hint?: string;
  readonly error?: string;
  readonly inputSize?: 'sm' | 'md';
  /** Unit rendered inside the frame, in mono: `GB`, `days`, `%`. */
  readonly unit?: string;
  /**
   * Controlled as a string because that is what an input holds. Empty means
   * "nothing entered yet"; it is never coerced to zero behind the user's back.
   */
  readonly value: string;
  readonly onValueChange: (next: string) => void;
  readonly min?: number;
  readonly max?: number;
  readonly step?: number;
  readonly showSteppers?: boolean;
  readonly containerClassName?: string;
}

function clamp(value: number, min: number | undefined, max: number | undefined): number {
  let next = value;
  if (min !== undefined && next < min) next = min;
  if (max !== undefined && next > max) next = max;
  return next;
}

/**
 * Numeric control for ports, TTLs, capacities and instance counts.
 *
 * Keeps native spinbutton semantics (so screen readers announce a spin button
 * and arrow keys work) and adds explicit step buttons for pointer users.
 */
export const NumberInput = forwardRef<HTMLInputElement, NumberInputProps>(function NumberInput(
  {
    id,
    label,
    hint,
    error,
    inputSize = 'md',
    unit,
    value,
    onValueChange,
    min,
    max,
    step = 1,
    showSteppers = true,
    className,
    containerClassName,
    required,
    ...rest
  },
  ref,
) {
  const ids = useFieldIds(id, hint, error);

  const commit = (direction: 1 | -1): void => {
    const current = value.trim() === '' ? (min ?? 0) : Number(value);
    const base = Number.isFinite(current) ? current : (min ?? 0);
    const next = clamp(base + direction * step, min, max);
    onValueChange(String(next));
  };

  const onBlur = (event: FocusEvent<HTMLInputElement>): void => {
    rest.onBlur?.(event);
    const raw = event.currentTarget.value.trim();
    if (raw === '') return;
    const parsed = Number(raw);
    if (!Number.isFinite(parsed)) {
      onValueChange('');
      return;
    }
    const next = clamp(parsed, min, max);
    if (String(next) !== raw) onValueChange(String(next));
  };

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
      <div className="acp-number" data-size={inputSize}>
        {showSteppers ? (
          <button
            type="button"
            className="acp-number__step"
            onClick={() => commit(-1)}
            aria-label={label ? `Decrease ${label}` : 'Decrease value'}
            disabled={rest.disabled === true}
            tabIndex={-1}
          >
            <Minus aria-hidden="true" />
          </button>
        ) : null}

        <input
          {...rest}
          ref={ref}
          id={ids.controlId}
          type="number"
          inputMode="numeric"
          className={cn('acp-number__field', className)}
          value={value}
          min={min}
          max={max}
          step={step}
          required={required}
          onChange={(event) => onValueChange(event.currentTarget.value)}
          onBlur={onBlur}
          aria-invalid={ids.invalid ? true : undefined}
          aria-describedby={ids.describedBy}
        />

        {unit ? (
          <span className="acp-number__unit" aria-hidden="true">
            {unit}
          </span>
        ) : null}

        {showSteppers ? (
          <button
            type="button"
            className="acp-number__step"
            onClick={() => commit(1)}
            aria-label={label ? `Increase ${label}` : 'Increase value'}
            disabled={rest.disabled === true}
            tabIndex={-1}
          >
            <Plus aria-hidden="true" />
          </button>
        ) : null}
      </div>
    </Field>
  );
});
