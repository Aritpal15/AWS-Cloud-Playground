import { APP } from '@lib/constants';
import { cn } from '@lib/dom';

export interface WordmarkProps {
  readonly size?: 'sm' | 'md' | 'lg';
  readonly tone?: 'default' | 'muted';
  /** Renders `Cloud Playground` without the `AWS` prefix, for tight chrome. */
  readonly short?: boolean;
  /** Renders as a link when given. */
  readonly href?: string;
  readonly className?: string;
}

/**
 * The wordmark: the product name set in Newsreader, one colour, nothing else.
 *
 * No gradient, no sparkle tile, no icon lock-up. A wordmark that is only type is
 * the honest choice for a product whose identity lives in its atmosphere and its
 * instrument detail, not in a logo.
 */
export function Wordmark({ size = 'md', tone = 'default', short = false, href, className }: WordmarkProps) {
  const text = short ? APP.shortName : APP.name;
  const classes = cn('acp-wordmark', className);

  if (href) {
    return (
      <a className={classes} data-size={size} data-tone={tone} href={href}>
        {text}
      </a>
    );
  }

  return (
    <span className={classes} data-size={size} data-tone={tone}>
      {text}
    </span>
  );
}
