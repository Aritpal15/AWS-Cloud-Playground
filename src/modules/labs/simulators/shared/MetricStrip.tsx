import type { Metric } from '@simulation/types';
import { useEffect, useRef } from 'react';

import { cn } from '@lib/dom';
import { isReducedMotion } from '@motion/reducedMotion';

export interface MetricStripProps {
  readonly metrics: readonly Metric[];
  /** Accessible name for the list. Defaults to `Report metrics`. */
  readonly ariaLabel?: string;
  readonly className?: string;
}

/**
 * A value that marks itself when it changes.
 *
 * The whole point of the consoles is that an operation you just ran changes the
 * evaluation, and the change is otherwise silent: the number is in a different
 * place in a rail you are not necessarily looking at. One 1px accent rule under
 * the figure, fading over the scene duration, is the smallest honest signal that
 * "this figure is new".
 *
 * It is written imperatively on the element (no state, no re-render), it never
 * fires on first paint, and it does nothing under reduced motion.
 */
function MetricValue({ value }: { readonly value: string }): React.JSX.Element {
  const ref = useRef<HTMLSpanElement>(null);
  const previous = useRef(value);

  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    if (previous.current === value) return;
    previous.current = value;
    if (isReducedMotion()) return;

    element.setAttribute('data-changed', '');
    const timer = window.setTimeout(() => {
      // A second change inside the window restarts the mark rather than stacking.
      element.removeAttribute('data-changed');
    }, 520);
    return () => {
      window.clearTimeout(timer);
      element.removeAttribute('data-changed');
    };
  }, [value]);

  return (
    <span ref={ref} className="acp-metrics__value">
      {value}
    </span>
  );
}

/**
 * The metric readout row at the top of the evaluation rail.
 *
 * Values are already formatted by the engine (`formatCount`, `formatPercent`,
 * `formatUsd`, `formatBytes`), so one screen never mixes `1.2 GB` with
 * `1200000000 B`. The number is mono and tabular so figures line up between
 * evaluations.
 */
export function MetricStrip({ metrics, ariaLabel, className }: MetricStripProps) {
  return (
    <ul className={cn('acp-metrics', className)} aria-label={ariaLabel ?? 'Report metrics'}>
      {metrics.map((metric) => (
        <li key={metric.id} className="acp-metrics__item">
          <span className="acp-metrics__label">{metric.label}</span>
          <MetricValue value={metric.value} />
          {metric.hint ? <span className="acp-metrics__hint">{metric.hint}</span> : null}
        </li>
      ))}
    </ul>
  );
}
