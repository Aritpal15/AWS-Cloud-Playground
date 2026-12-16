import type { ReactNode } from 'react';
import { cn } from '@lib/dom';

export type ReadoutSize = 'sm' | 'md' | 'lg';
export type DeltaTone = 'good' | 'bad' | 'neutral';

export interface ReadoutDelta {
  /** Already-formatted comparison, including what it compares to: `+12% vs last week`. */
  readonly text: string;
  readonly tone?: DeltaTone;
}

export interface ReadoutProps {
  readonly label: string;
  /** Numbers arrive pre-formatted from `@lib/format`, never inline. */
  readonly value: ReactNode;
  /** Unit held outside the formatted value so figures stay aligned. */
  readonly unit?: string;
  readonly hint?: string;
  readonly delta?: ReadoutDelta;
  readonly size?: ReadoutSize;
  readonly className?: string;
}

/**
 * Label above, tabular-mono figure below, optional comparison.
 *
 * The figure is mono and `tabular-nums` so a column of readouts lines up digit
 * for digit; the delta always says what it is being compared against.
 */
export function Readout({ label, value, unit, hint, delta, size = 'md', className }: ReadoutProps) {
  return (
    <div className={cn('acp-readout', className)} data-size={size}>
      <span className="acp-readout__label">{label}</span>
      <span className="acp-readout__row">
        <span className="acp-readout__value tnum">
          {value}
          {unit ? <span className="acp-readout__unit"> {unit}</span> : null}
        </span>
        {delta ? (
          <span className="acp-readout__delta" data-delta-tone={delta.tone ?? 'neutral'}>
            {delta.text}
          </span>
        ) : null}
      </span>
      {hint ? <span className="acp-readout__hint">{hint}</span> : null}
    </div>
  );
}
