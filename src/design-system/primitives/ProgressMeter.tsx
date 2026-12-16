import type { CSSProperties } from 'react';
import { cn } from '@lib/dom';

export type MeterTone = 'neutral' | 'good' | 'warn' | 'deny';

export interface ProgressMeterProps {
  readonly label: string;
  readonly value: number;
  /** Defaults to 100. */
  readonly max?: number;
  /** What the number means, if the plain percentage is not enough. */
  readonly valueLabel?: string;
  readonly hint?: string;
  readonly tone?: MeterTone;
  readonly size?: 'sm' | 'md';
  readonly className?: string;
}

/**
 * Determinate meter for a score, a quota or a rule count.
 *
 * There is no indeterminate mode: a looping bar is decoration and the design
 * contract rules it out. When work is pending, show the last known value and
 * say it is pending in the label.
 */
export function ProgressMeter({
  label,
  value,
  max = 100,
  valueLabel,
  hint,
  tone = 'neutral',
  size = 'md',
  className,
}: ProgressMeterProps) {
  const safeMax = max > 0 ? max : 1;
  const clamped = Math.min(Math.max(value, 0), safeMax);
  const ratio = clamped / safeMax;
  const percent = Math.round(ratio * 100);
  const fillStyle = { '--_pct': String(ratio) } as CSSProperties;

  return (
    <div className={cn('acp-meter', className)} data-tone={tone} data-size={size}>
      <div className="acp-meter__head">
        <span className="acp-meter__label">{label}</span>
        <span className="acp-meter__value tnum">{valueLabel ?? `${percent}%`}</span>
      </div>
      <div
        className="acp-meter__track"
        role="progressbar"
        aria-valuenow={clamped}
        aria-valuemin={0}
        aria-valuemax={safeMax}
        aria-valuetext={valueLabel ?? `${percent}%`}
        aria-label={label}
      >
        <div className="acp-meter__fill" style={fillStyle} />
      </div>
      {hint ? <p className="acp-meter__hint">{hint}</p> : null}
    </div>
  );
}
