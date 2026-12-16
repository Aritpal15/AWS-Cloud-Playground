import { useId, forwardRef, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { cn } from '@lib/dom';

export interface SwitchProps
  extends Omit<
    ButtonHTMLAttributes<HTMLButtonElement>,
    'type' | 'role' | 'onChange' | 'children' | 'aria-checked'
  > {
  readonly checked: boolean;
  readonly onCheckedChange: (next: boolean) => void;
  /** The switch's accessible name. Keep it to the setting, not its effects. */
  readonly label?: ReactNode;
  /** Rendered below and linked with `aria-describedby`, so the name stays short. */
  readonly description?: string;
  readonly containerClassName?: string;
}

/**
 * Binary setting with immediate effect (versioning on, block public access on).
 *
 * A `button[role="switch"]` rather than a checkbox: it is an action on a live
 * setting, and Space and Enter both flip it, as the platform expects.
 *
 * The description sits outside the button on purpose. Text inside a button is
 * part of its accessible name, so keeping the explanation inside would make the
 * control announce as "Block public access rejects every request made without
 * credentials" instead of as the setting alone.
 */
export const Switch = forwardRef<HTMLButtonElement, SwitchProps>(function Switch(
  { checked, onCheckedChange, label, description, className, containerClassName, disabled, ...rest },
  ref,
) {
  const generated = useId();
  const descriptionId = description ? `acp-switch-description-${generated}` : undefined;

  return (
    <div className={cn('acp-switch-row', containerClassName)}>
      <button
        {...rest}
        ref={ref}
        type="button"
        role="switch"
        aria-checked={checked}
        aria-describedby={descriptionId}
        disabled={disabled}
        className={cn('acp-switch', className)}
        onClick={(event) => {
          rest.onClick?.(event);
          if (event.defaultPrevented) return;
          onCheckedChange(!checked);
        }}
      >
        <span className="acp-switch__track">
          <span className="acp-switch__thumb" />
        </span>
        {label ? <span className="acp-switch__title">{label}</span> : null}
      </button>

      {description ? (
        <p className="acp-switch__description" id={descriptionId}>
          {description}
        </p>
      ) : null}
    </div>
  );
});
