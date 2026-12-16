import type { ReactNode } from 'react';
import { cn } from '@lib/dom';

export type SectionHeaderLevel = 1 | 2 | 3 | 4;

export interface SectionHeaderProps {
  readonly title: ReactNode;
  /** One sentence of context. Subsentence case, no trailing period. */
  readonly description?: string;
  /** Mono, right-aligned instrument reading: a count, a region, an id. */
  readonly meta?: ReactNode;
  readonly actions?: ReactNode;
  readonly level?: SectionHeaderLevel;
  /** Hairline under the header. On by default: it separates sections the way
   *  the altitude strip does, without decoration. */
  readonly rule?: boolean;
  readonly id?: string;
  readonly className?: string;
}

const HEADING_TAGS = {
  1: 'h1',
  2: 'h2',
  3: 'h3',
  4: 'h4',
} as const;

/**
 * The heading block for a section or a panel. Display face at level 1–2,
 * interface face at 3–4, one weight, one colour, sentence case, never an
 * uppercase tracked label above it.
 */
export function SectionHeader({
  title,
  description,
  meta,
  actions,
  level = 2,
  rule = true,
  id,
  className,
}: SectionHeaderProps) {
  const Heading = HEADING_TAGS[level];

  return (
    <div className={cn('acp-section-header', className)} data-level={level} data-rule={rule ? '' : undefined}>
      <div className="acp-section-header__text">
        <Heading className="acp-section-header__title" id={id}>
          {title}
        </Heading>
        {description ? <p className="acp-section-header__description">{description}</p> : null}
      </div>

      {meta || actions ? (
        <div className="acp-section-header__actions">
          {meta ? <span className="acp-section-header__meta">{meta}</span> : null}
          {actions}
        </div>
      ) : null}
    </div>
  );
}
