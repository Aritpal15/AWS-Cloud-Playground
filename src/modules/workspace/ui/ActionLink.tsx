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
 * A router link carrying the button surface, for navigations that are the action
 * of a section. `Button` renders a `<button>`, and a button inside a link is
 * invalid markup, so the few that need it reuse the button classes.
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
