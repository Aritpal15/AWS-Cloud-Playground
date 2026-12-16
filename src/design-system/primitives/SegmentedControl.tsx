import type { HTMLAttributes, ReactNode } from 'react';
import { cn } from '@lib/dom';

export interface SegmentedControlOption {
  readonly value: string;
  readonly label: string;
  readonly icon?: ReactNode;
  readonly disabled?: boolean;
}

export interface SegmentedControlProps
  extends Omit<HTMLAttributes<HTMLDivElement>, 'onChange' | 'children'> {
  /** Radio group name; must be unique on the page. */
  readonly name: string;
  /** Accessible name for the group, e.g. "Report view". */
  readonly label: string;
  readonly value: string;
  readonly onValueChange: (next: string) => void;
  readonly options: readonly SegmentedControlOption[];
  readonly fullWidth?: boolean;
  readonly disabled?: boolean;
}

/**
 * Two to four mutually exclusive view modes in one row.
 *
 * Native radios underneath, so Left/Right arrows move the selection and the
 * browser keeps one tab stop for the whole group. Never used for navigation
 * between pages: that is `Tabs`.
 */
export function SegmentedControl({
  name,
  label,
  value,
  onValueChange,
  options,
  fullWidth = false,
  disabled = false,
  className,
  ...rest
}: SegmentedControlProps) {
  return (
    <div
      {...rest}
      className={cn('acp-segmented', className)}
      role="radiogroup"
      aria-label={label}
      data-full={fullWidth ? '' : undefined}
    >
      {options.map((option) => (
        <span className="acp-segmented__item" key={option.value}>
          <input
            className="acp-segmented__input"
            type="radio"
            name={name}
            value={option.value}
            id={`${name}-${option.value}`}
            checked={value === option.value}
            disabled={disabled || option.disabled}
            onChange={() => onValueChange(option.value)}
          />
          <label className="acp-segmented__face" htmlFor={`${name}-${option.value}`}>
            {option.icon}
            {option.label}
          </label>
        </span>
      ))}
    </div>
  );
}
