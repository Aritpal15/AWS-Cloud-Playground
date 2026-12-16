import type { ReactNode } from 'react';
import { Link, type LinkProps } from 'react-router-dom';
import { cn } from '@lib/dom';

interface ActionLinkProps extends Omit<LinkProps, 'className'> {
  readonly variant?: 'primary' | 'secondary' | 'ghost';
  readonly size?: 'sm' | 'md';
  readonly className?: string;
  readonly children: ReactNode;
}

/**
 * A router link that carries the button surface.
 *
 * `Button` renders a `<button>`, and a button inside a link is invalid, so the
 * few navigations that should look like the primary action reuse the button's
 * own classes instead of duplicating its styling. This is the one place in the
 * module that knows the class names.
 */
export function ActionLink({
  variant = 'secondary',
  size = 'md',
  className,
  children,
  ...rest
}: ActionLinkProps): React.JSX.Element {
  return (
    <Link {...rest} className={cn('acp-btn', className)} data-variant={variant} data-size={size}>
      <span className="acp-btn__label">{children}</span>
    </Link>
  );
}
