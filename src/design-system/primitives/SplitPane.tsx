import { useCallback, useId, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';
import { cn } from '@lib/dom';

export type SplitOrientation = 'vertical' | 'horizontal';

export interface SplitPaneProps {
  /** First pane: the one the divider resizes. */
  readonly start: ReactNode;
  /** Second pane: fills whatever is left. */
  readonly end: ReactNode;
  /** `vertical` puts the panes side by side; `horizontal` stacks them. */
  readonly orientation?: SplitOrientation;
  /** Starting share of the start pane, as a percentage. */
  readonly defaultSize?: number;
  readonly min?: number;
  readonly max?: number;
  /** Percentage moved per arrow key press. */
  readonly step?: number;
  /** Accessible name for the divider, e.g. "Resize inspector". */
  readonly label: string;
  readonly onResize?: (percent: number) => void;
  readonly className?: string;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

/**
 * Two panes with a draggable, keyboard-operable divider.
 *
 * The divider is a real `separator` widget: it is focusable, Arrow keys move it
 * by `step`, Home and End jump to the limits, and `aria-valuenow` reports the
 * percentage so a screen-reader user can resize the lab shell without a pointer.
 */
export function SplitPane({
  start,
  end,
  orientation = 'vertical',
  defaultSize = 50,
  min = 20,
  max = 80,
  step = 2,
  label,
  onResize,
  className,
}: SplitPaneProps) {
  const [size, setSize] = useState(() => clamp(defaultSize, min, max));
  const [dragging, setDragging] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const startPaneId = `acp-split-start-${useId()}`;

  const commit = useCallback(
    (next: number) => {
      const bounded = clamp(next, min, max);
      setSize(bounded);
      onResize?.(bounded);
    },
    [max, min, onResize],
  );

  const onPointerDown = (event: PointerEvent<HTMLDivElement>): void => {
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    setDragging(true);
  };

  const onPointerMove = (event: PointerEvent<HTMLDivElement>): void => {
    if (!dragging) return;
    const container = containerRef.current;
    if (!container) return;
    const rect = container.getBoundingClientRect();
    const ratio =
      orientation === 'vertical'
        ? (event.clientX - rect.left) / rect.width
        : (event.clientY - rect.top) / rect.height;
    commit(ratio * 100);
  };

  const endDrag = (event: PointerEvent<HTMLDivElement>): void => {
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    setDragging(false);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    const back = orientation === 'vertical' ? 'ArrowLeft' : 'ArrowUp';
    const forward = orientation === 'vertical' ? 'ArrowRight' : 'ArrowDown';

    if (event.key === back) {
      event.preventDefault();
      commit(size - step);
    } else if (event.key === forward) {
      event.preventDefault();
      commit(size + step);
    } else if (event.key === 'Home') {
      event.preventDefault();
      commit(min);
    } else if (event.key === 'End') {
      event.preventDefault();
      commit(max);
    }
  };

  const style = { '--_split-a': `${size}%` } as CSSProperties;

  return (
    <div
      ref={containerRef}
      className={cn('acp-split', className)}
      data-orientation={orientation}
      style={style}
    >
      <div className="acp-split__pane" id={startPaneId}>
        {start}
      </div>

      {/* A focusable separator is a window splitter in ARIA: it is meant to take
          focus, report aria-valuenow and respond to arrow keys. The a11y linter
          classifies every separator as non-interactive and cannot express that
          widget, so both rules are waived here on the record. */}
      {/* eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions */}
      <div
        className="acp-split__divider"
        role="separator"
        aria-orientation={orientation}
        aria-label={label}
        aria-controls={startPaneId}
        aria-valuenow={Math.round(size)}
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuetext={`${Math.round(size)} percent`}
        /* eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex */
        tabIndex={0}
        data-dragging={dragging ? '' : undefined}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onKeyDown={onKeyDown}
      />

      <div className="acp-split__pane">{end}</div>
    </div>
  );
}
