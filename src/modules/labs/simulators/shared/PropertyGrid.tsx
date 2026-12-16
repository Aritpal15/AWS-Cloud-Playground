import type { ReactNode } from 'react';
import { cn } from '@lib/dom';

export interface PropertyItem {
  /** The term: `Region`, `ARN`, `Encryption`. */
  readonly label: string;
  readonly value: ReactNode;
  /** Renders the value in mono tabular figures — identifiers, ARNs, counts. */
  readonly mono?: boolean;
  /** A quiet second line under the value. */
  readonly hint?: string;
}

export interface PropertyGridProps {
  readonly items: readonly PropertyItem[];
  /** One column (default) or two, side by side in wide inspectors. */
  readonly columns?: 1 | 2;
  readonly ariaLabel?: string;
  readonly className?: string;
}

/**
 * Properties of the selected resource as a real definition list.
 *
 * `dl` / `dt` / `dd` gives a screen reader the term/value relationship for free;
 * a div grid with two spans would not. An aria label is applied on a wrapping
 * group because `aria-label` is not valid on `dl` itself.
 */
export function PropertyGrid({ items, columns = 1, ariaLabel, className }: PropertyGridProps) {
  return (
    <div
      className={cn('acp-props-wrap', className)}
      role={ariaLabel ? 'group' : undefined}
      aria-label={ariaLabel}
    >
      <dl className="acp-props" data-columns={columns}>
        {items.map((item) => (
          <div key={item.label} className="acp-props__row">
            <dt className="acp-props__term">{item.label}</dt>
            <dd className="acp-props__value" data-mono={item.mono ? 'true' : undefined}>
              {item.value}
              {item.hint ? <span className="acp-props__hint">{item.hint}</span> : null}
            </dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
