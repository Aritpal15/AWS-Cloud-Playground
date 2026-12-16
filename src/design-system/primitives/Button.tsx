import { forwardRef, type AnchorHTMLAttributes, type ButtonHTMLAttributes, type ReactNode, type Ref } from 'react';
import { cn } from '@lib/dom';

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger';
export type ButtonSize = 'sm' | 'md';

export interface ButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'type'> {
  /**
   * Render as an anchor instead of a button. Use it when the action navigates;
   * a link that looks like a button must still be a link, so it can be opened in
   * a new tab, copied, and announced as a link.
   */
  readonly as?: 'button' | 'a';
  /** Required when `as="a"`. */
  readonly href?: string;
  /** `primary` is the off-white surface with dark text — the only filled CTA. */
  readonly variant?: ButtonVariant;
  readonly size?: ButtonSize;
  /** Keeps the label in place, sets `aria-busy` and blocks activation. */
  readonly loading?: boolean;
  readonly iconLeft?: ReactNode;
  readonly iconRight?: ReactNode;
  readonly fullWidth?: boolean;
  readonly type?: 'button' | 'submit' | 'reset';
  /** Announced instead of the visible label while `loading` is true. */
  readonly loadingLabel?: string;
}

/**
 * The single button primitive. Every action in the studio is one of these:
 * primary for the one thing the screen wants you to do, secondary for the
 * alternatives, ghost for inline and toolbar actions, danger for the single
 * destructive action inside a confirmation dialog.
 */
export const Button = forwardRef<HTMLButtonElement | HTMLAnchorElement, ButtonProps>(function Button(
  {
    as = 'button',
    href,
    variant = 'secondary',
    size = 'md',
    loading = false,
    iconLeft,
    iconRight,
    fullWidth = false,
    type = 'button',
    loadingLabel = 'Working',
    className,
    children,
    disabled,
    ...rest
  },
  ref,
) {
  const classes = cn('acp-btn', className);
  const common = {
    className: classes,
    'data-variant': variant,
    'data-size': size,
    'data-full': fullWidth ? '' : undefined,
    'aria-busy': loading || undefined,
  } as const;

  const content = loading ? (
    <>
      <span className="acp-btn__spinner" aria-hidden="true" />
      <span className="acp-btn__label" aria-hidden="true">
        {iconLeft}
        {children}
      </span>
      <span className="acp-visually-hidden">{loadingLabel}</span>
    </>
  ) : (
    <span className="acp-btn__label">
      {iconLeft}
      {children}
      {iconRight}
    </span>
  );

  if (as === 'a') {
    const anchorProps = rest as AnchorHTMLAttributes<HTMLAnchorElement>;

    return (
      <a
        {...anchorProps}
        {...common}
        ref={ref as Ref<HTMLAnchorElement>}
        href={href}
        aria-disabled={disabled || loading ? true : undefined}
        data-disabled={disabled || loading ? '' : undefined}
        onClick={(event) => {
          if (disabled || loading) {
            event.preventDefault();
            return;
          }
          anchorProps.onClick?.(event);
        }}
      >
        {content}
      </a>
    );
  }

  return (
    <button
      {...rest}
      {...common}
      ref={ref as Ref<HTMLButtonElement>}
      type={type}
      disabled={disabled || loading}
    >
      {content}
    </button>
  );
});
