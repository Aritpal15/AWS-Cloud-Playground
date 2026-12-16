import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { cn } from '@lib/dom';
import { Tooltip } from './Tooltip';

export interface IconButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'type' | 'children'> {
  /** Required: an icon-only control has no visible text to name it. */
  readonly label: string;
  readonly icon: ReactNode;
  readonly variant?: 'ghost' | 'secondary';
  readonly size?: 'sm' | 'md';
  /** Optional visual tooltip. It repeats `label`; it never replaces it. */
  readonly tooltip?: string;
  readonly type?: 'button' | 'submit' | 'reset';
}

/**
 * Icon-only control. The accessible name always comes from `label`, so the
 * tooltip is decoration on top of a name that already exists.
 */
export const IconButton = forwardRef<HTMLButtonElement, IconButtonProps>(function IconButton(
  { label, icon, variant = 'ghost', size = 'md', tooltip, type = 'button', className, ...rest },
  ref,
) {
  const button = (
    <button
      {...rest}
      ref={ref}
      type={type}
      className={cn('acp-iconbtn', className)}
      data-variant={variant}
      data-size={size}
      aria-label={label}
    >
      {icon}
    </button>
  );

  if (!tooltip) return button;

  return (
    <Tooltip content={tooltip} placement="top">
      {button}
    </Tooltip>
  );
});
