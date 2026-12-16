import { useId, useState, type ReactNode } from 'react';
import { ScrollArea, Tabs } from '@design';
import { useElementWidth } from '@lib/useElementWidth';
import { cn } from '@lib/dom';

export type WorkbenchZone = 'rail' | 'canvas' | 'inspector';

export interface SimulatorWorkbenchProps {
  /** Toolbar above the zones: title, primary actions, save state. */
  readonly topbar?: ReactNode;
  /** Resource collection: the list of things this simulator owns. */
  readonly rail: ReactNode;
  /** Main configuration surface. */
  readonly canvas: ReactNode;
  /** Evaluation rail: metrics, findings, trace, activity. */
  readonly inspector: ReactNode;
  readonly railLabel?: string;
  readonly canvasLabel?: string;
  readonly inspectorLabel?: string;
  /** Zone shown first when the layout is stacked. Defaults to `canvas`. */
  readonly defaultZone?: WorkbenchZone;
  /**
   * Forces one layout regardless of the measured width. `true` stacks the
   * zones; `false` keeps three columns. Omit it to let the workbench choose
   * from the space it is actually given.
   */
  readonly forceCompact?: boolean;
  readonly ariaLabel?: string;
  readonly className?: string;
}

const ZONES: readonly WorkbenchZone[] = ['rail', 'canvas', 'inspector'];

/**
 * Three columns need a comfortable canvas between the two rails. Below this
 * inline size the zones become tabs instead of squeezing the canvas to nothing.
 * Measured on the workbench itself, not the viewport: the scenario runner puts
 * this console in a column beside the evaluation panel.
 */
export const WORKBENCH_SPLIT_MIN_WIDTH = 960;

/**
 * The three-zone workbench every simulator sits in.
 *
 * Wide layout: rail, canvas and inspection rail side by side, each in its own
 * scroll region so a long rule list and a long findings list never fight over
 * one scrollbar. The zones become tabs when the workbench is narrower than
 * `WORKBENCH_SPLIT_MIN_WIDTH` — whether that is a small window or a wide window
 * where the console sits in a narrow column — and the tab strip is a real tab
 * list (arrow keys move, Home/End jump) rather than a row of buttons.
 *
 * Every zone stays mounted when the layout is stacked: a half-filled form keeps
 * its values while the user peeks at the report.
 */
export function SimulatorWorkbench({
  topbar,
  rail,
  canvas,
  inspector,
  railLabel = 'Resources',
  canvasLabel = 'Canvas',
  inspectorLabel = 'Evaluation',
  defaultZone = 'canvas',
  forceCompact,
  ariaLabel,
  className,
}: SimulatorWorkbenchProps) {
  const [containerRef, containerWidth] = useElementWidth<HTMLDivElement>();
  const measuredCompact =
    containerWidth !== null && containerWidth < WORKBENCH_SPLIT_MIN_WIDTH;
  // An explicit override always wins; otherwise the workbench decides from the
  // space it was actually given. The simulator shells pass `true` when the
  // viewport itself is compact, so a phone never waits for a measurement.
  const compact = forceCompact ?? measuredCompact;
  const [zone, setZone] = useState<WorkbenchZone>(defaultZone);
  const baseId = useId();

  const labels: Readonly<Record<WorkbenchZone, string>> = {
    rail: railLabel,
    canvas: canvasLabel,
    inspector: inspectorLabel,
  };
  const content: Readonly<Record<WorkbenchZone, ReactNode>> = {
    rail,
    canvas,
    inspector,
  };

  if (compact) {
    return (
      <div
        ref={containerRef}
        className={cn('acp-workbench', className)}
        data-layout="stacked"
      >
        {topbar ? <div className="acp-workbench__topbar">{topbar}</div> : null}
        <div className="acp-workbench__stacked">
          <Tabs
            label={ariaLabel ?? 'Simulator zones'}
            value={zone}
            onValueChange={(next) => {
              if (ZONES.includes(next as WorkbenchZone)) setZone(next as WorkbenchZone);
            }}
            items={ZONES.map((key) => ({
              id: key,
              label: labels[key],
              content: (
                <div className="acp-workbench__zone" data-zone={key} id={`${baseId}-${key}`}>
                  <ScrollArea label={labels[key]}>{content[key]}</ScrollArea>
                </div>
              ),
            }))}
          />
        </div>
      </div>
    );
  }

  return (
    <div ref={containerRef} className={cn('acp-workbench', className)} data-layout="split">
      {topbar ? <div className="acp-workbench__topbar">{topbar}</div> : null}
      <div className="acp-workbench__zones">
        {ZONES.map((key) => (
          <div key={key} className="acp-workbench__zone" data-zone={key}>
            <ScrollArea label={labels[key]}>{content[key]}</ScrollArea>
          </div>
        ))}
      </div>
    </div>
  );
}
