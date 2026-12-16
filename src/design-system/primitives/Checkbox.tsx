import { forwardRef, useEffect, useRef, type InputHTMLAttributes, type ReactNode } from 'react';
import { Check, Minus } from 'lucide-react';
import { cn } from '@lib/dom';

export interface CheckboxProps
  extends Omit<InputHTMLAttributes<HTMLInputElement>, 'type' | 'size' | 'children'> {
  readonly label: ReactNode;
  readonly description?: string;
  /** Renders the mixed state; the native checkbox keeps `aria-checked="mixed"`. */
  readonly indeterminate?: boolean;
  readonly containerClassName?: string;
}

/**
 * Checkbox built on the native input, so Space toggles it, forms submit it and
 * the browser reports the mixed state. The visible box is drawn from tokens.
 */
export const Checkbox = forwardRef<HTMLInputElement, CheckboxProps>(function Checkbox(
  { label, description, indeterminate = false, className, containerClassName, disabled, ...rest },
  ref,
) {
  const inner = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (inner.current) inner.current.indeterminate = indeterminate;
  }, [indeterminate]);

  const setRefs = (node: HTMLInputElement | null): void => {
    inner.current = node;
    if (typeof ref === 'function') ref(node);
    else if (ref) ref.current = node;
  };

  return (
    <label className={cn('acp-check', containerClassName)}>
      <input
        {...rest}
        ref={setRefs}
        type="checkbox"
        className={cn('acp-check__input', className)}
        disabled={disabled}
      />
      <span className="acp-check__box" aria-hidden="true">
        {indeterminate ? <Minus strokeWidth={2.5} /> : <Check strokeWidth={2.5} />}
      </span>
      <span className="acp-check__label">
        {label}
        {description ? <span className="acp-field__hint">{description}</span> : null}
      </span>
    </label>
  );
});
