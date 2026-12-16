import { cn } from '@lib/dom';
import { SkeletonShade } from './SkeletonShade';

/* ==========================================================================
   ConsoleHeaderSkeleton
   ========================================================================== */

export interface ConsoleHeaderSkeletonProps {
  /**
   * Tagline lines reserved. One is what the 70ch tagline occupies at desktop
   * width; raise it for narrow layouts where the real tagline wraps.
   */
  readonly taglineLines?: number;
  readonly className?: string;
}

/**
 * The lab console header above every simulator.
 *
 * Measured from `LabWorkspacePage`: the page pads `pt-6`, the header is
 * `pb-4` over a hairline, then a 12px back link (19.2px line box), an `mt-2`
 * display title at `clamp(1.5rem, 2.6vw, 2.1rem)` / leading-none (33.6px), an
 * `mt-2` 12.5px tagline at 1.625 (20.3px) and a right-hand cluster of 32px
 * (`h-8`) buttons:
 *
 *   back 20 + 8 + 32 + 8 + 20 + 16 + 1 = 105px, against 105px measured.
 */
export function ConsoleHeaderSkeleton({
  taglineLines = 1,
  className,
}: ConsoleHeaderSkeletonProps): React.JSX.Element {
  return (
    <header className={cn('acp-sk-console-head', className)}>
      <div className="acp-sk-console-head__main">
        <div className="acp-sk-console-head__back">
          <SkeletonShade variant="line" density="quiet" width="5rem" />
        </div>

        <div className="acp-sk-console-head__title">
          <SkeletonShade width="42%" height="var(--space-6)" radius="var(--radius-sm)" />
        </div>

        <div className="acp-sk-console-head__tagline">
          {Array.from({ length: taglineLines }, (_, index) => (
            <div className="acp-sk-console-head__tagline-line" key={index}>
              <SkeletonShade
                variant="line"
                width={index === 0 ? '58%' : '44%'}
                density={index === 0 ? 'base' : 'quiet'}
              />
            </div>
          ))}
        </div>
      </div>

      {/* Activity, undo, redo, save — the real cluster, at its real heights. */}
      <div className="acp-sk-console-head__actions">
        <div className="acp-sk-console-head__action">
          <SkeletonShade width="5.5rem" height="var(--space-8)" radius="var(--radius-md)" />
        </div>
        <div className="acp-sk-console-head__action">
          <SkeletonShade width="2rem" height="var(--space-8)" radius="var(--radius-md)" />
        </div>
        <div className="acp-sk-console-head__action">
          <SkeletonShade width="2rem" height="var(--space-8)" radius="var(--radius-md)" />
        </div>
        <div className="acp-sk-console-head__action">
          <SkeletonShade width="4.5rem" height="var(--space-8)" radius="var(--radius-md)" />
        </div>
      </div>
    </header>
  );
}

/* ==========================================================================
   ResourceRailSkeleton
   ========================================================================== */

export interface ResourceRailSkeletonProps {
  /** Number of rows reserved. Defaults to five. */
  readonly rows?: number;
  readonly className?: string;
}

/**
 * The resource collection in the left zone.
 *
 * Measured from `.acp-resource`: rows are `min-height: 34px`, `2px` apart, with
 * a 16px icon column, a 13px name that truncates and an 11px mono meta column.
 * Five rows = 5 x 34 + 4 x 2 = 178px.
 */
export function ResourceRailSkeleton({
  rows = 5,
  className,
}: ResourceRailSkeletonProps): React.JSX.Element {
  return (
    <div className={cn('acp-sk-rail', className)}>
      {Array.from({ length: rows }, (_, index) => (
        <div className="acp-sk-rail__row" key={index}>
          <span className="acp-sk-rail__icon">
            <SkeletonShade width="var(--space-4)" height="var(--space-4)" radius="var(--radius-xs)" />
          </span>
          <span className="acp-sk-rail__name">
            <SkeletonShade
              variant="line"
              width={index % 3 === 0 ? '72%' : index % 3 === 1 ? '58%' : '64%'}
            />
          </span>
          <span className="acp-sk-rail__meta">
            <SkeletonShade
              variant="line"
              density="quiet"
              width="2.5rem"
              height="var(--space-2)"
            />
          </span>
        </div>
      ))}
    </div>
  );
}

/* ==========================================================================
   InspectorSkeleton
   ========================================================================== */

export interface InspectorSkeletonProps {
  /**
   * Number of numbered trace rows. Three is what the evaluation rail opens with
   * after a denied request.
   */
  readonly traceSteps?: number;
  readonly className?: string;
}

/**
 * The evaluation rail: header, tab strip, the stamped "why this result" panel
 * and the numbered trace.
 *
 * Measured from the kit and the evaluation panel:
 *   header (32 + 4 + 20 + 8 + 16) + 12 bottom padding + 1 hairline + 12 margin
 *     = 105px;
 *   tab strip 40px + hairline = 41px (`.acp-tabs__tab` is `--control-h-md`);
 *   finding card: 12px padding twice + badge/title/detail/evidence inside
 *     ~120px; `mt-4` above it;
 *   trace step: 8px padding twice + badge + source + detail = 80px each,
 *     `gap-2` between, `mt-3` above the list.
 */
export function InspectorSkeleton({
  traceSteps = 3,
  className,
}: InspectorSkeletonProps): React.JSX.Element {
  return (
    <div className={cn('acp-sk-inspector', className)}>
      <div className="acp-sk-inspector__head">
        <div className="acp-sk-inspector__title">
          <SkeletonShade width="55%" height="var(--space-4)" radius="var(--radius-sm)" />
        </div>
        <div className="acp-sk-inspector__subtitle">
          <SkeletonShade variant="line" width="72%" />
        </div>
        <div className="acp-sk-inspector__id">
          <SkeletonShade variant="line" density="quiet" width="44%" height="var(--space-2)" />
        </div>
      </div>

      {/* Findings / Trace / Activity, at the real 40px tab height. */}
      <div className="acp-sk-inspector__tabs">
        <div className="acp-sk-inspector__tab">
          <SkeletonShade variant="line" width="100%" height="var(--space-2)" />
        </div>
        <div className="acp-sk-inspector__tab">
          <SkeletonShade variant="line" width="100%" height="var(--space-2)" />
        </div>
        <div className="acp-sk-inspector__tab">
          <SkeletonShade variant="line" width="100%" height="var(--space-2)" />
        </div>
      </div>

      {/* The stamped verdict card: severity, title, the sentence that explains
          it, and the evidence row underneath. */}
      <div className="acp-sk-inspector__verdict">
        <div className="acp-sk-inspector__verdict-eyebrow">
          <SkeletonShade variant="line" density="quiet" width="30%" height="var(--space-2)" />
        </div>
        <SkeletonShade width="66%" height="var(--space-3)" radius="var(--radius-xs)" />
        <SkeletonShade variant="line" width="100%" />
        <SkeletonShade variant="line" density="quiet" width="86%" />
        <div className="acp-sk-inspector__evidence">
          <SkeletonShade variant="line" density="quiet" width="2rem" height="var(--space-2)" />
          <SkeletonShade variant="line" density="quiet" width="3rem" height="var(--space-2)" />
          <SkeletonShade variant="line" density="quiet" width="2.5rem" height="var(--space-2)" />
        </div>
      </div>

      <ol className="acp-sk-inspector__trace">
        {Array.from({ length: traceSteps }, (_, index) => (
          <li className="acp-sk-inspector__step" key={index}>
            <div className="acp-sk-inspector__step-index">
              <SkeletonShade
                variant="line"
                density="quiet"
                width="var(--space-4)"
                height="var(--space-2)"
              />
            </div>
            <div className="acp-sk-inspector__step-body">
              <SkeletonShade width={index === 2 ? '54%' : '62%'} height="var(--space-2)" />
              <SkeletonShade
                variant="line"
                density={index === 2 ? 'base' : 'quiet'}
                width={index === 2 ? '84%' : '100%'}
              />
            </div>
          </li>
        ))}
      </ol>
    </div>
  );
}

/* ==========================================================================
   MetricStripSkeleton
   ========================================================================== */

export interface MetricStripSkeletonProps {
  /** Number of metric cards reserved. Defaults to four. */
  readonly items?: number;
  readonly className?: string;
}

/**
 * The metric readout row at the top of the evaluation rail.
 *
 * Measured from `.acp-metrics__item`: `min-width: 96px`, `8px 12px` padding,
 * an 11px label (17.6px), a 17px mono value (27.2px) and an optional 11px hint,
 * inside a 1px hairline border — four cards come out at 80px each.
 */
export function MetricStripSkeleton({
  items = 4,
  className,
}: MetricStripSkeletonProps): React.JSX.Element {
  return (
    <div className={cn('acp-sk-metrics', className)}>
      {Array.from({ length: items }, (_, index) => (
        <div className="acp-sk-metrics__item" key={index}>
          <SkeletonShade variant="line" density="quiet" width="3.5rem" height="var(--space-2)" />
          <SkeletonShade width={index % 2 === 0 ? '3.5rem' : '2.5rem'} height="var(--space-4)" />
          <SkeletonShade variant="line" density="quiet" width="2rem" height="var(--space-2)" />
        </div>
      ))}
    </div>
  );
}

/* ==========================================================================
   TopologySkeleton
   ========================================================================== */

export interface TopologySkeletonProps {
  /** Accessible name of the diagram. Defaults to `Topology diagram`. */
  readonly ariaLabel?: string;
  readonly className?: string;
}

/**
 * The diagram's own loading state.
 *
 * Echoes `TopologyCanvas` rather than approximating it: the same 1000 x 420
 * viewBox and therefore the same aspect ratio, the same 172 x 48 node box with
 * a label and a detail line inside it, the same orthogonal routes bending in the
 * gutter between two columns, and the same legend along the bottom edge. All the
 * geometry lives as percentages of the box, so it scales exactly like the SVG.
 *
 * It exposes the same landmark as the real canvas — `role="img"` with a name and
 * `data-topology="canvas"` — so a test can compare the two without a snapshot.
 */
export function TopologySkeleton({
  ariaLabel = 'Topology diagram',
  className,
}: TopologySkeletonProps): React.JSX.Element {
  return (
    <div
      className={cn('acp-sk-topo', className)}
      role="img"
      aria-label={ariaLabel}
      data-topology="canvas"
    >
      {[0, 1, 2].map((index) => (
        <div className="acp-sk-topo__node" key={index}>
          <SkeletonShade variant="line" width="62%" height="var(--space-2)" />
          <SkeletonShade variant="line" density="quiet" width="44%" height="var(--space-2)" />
        </div>
      ))}

      {/* Two routes: entry point to the first resource, then down to the second. */}
      <span className="acp-sk-topo__edge" data-edge="1-h1" />
      <span className="acp-sk-topo__edge" data-edge="1-v" />
      <span className="acp-sk-topo__edge" data-edge="1-h2" />
      <span className="acp-sk-topo__edge" data-edge="2-h1" />
      <span className="acp-sk-topo__edge" data-edge="2-v" />
      <span className="acp-sk-topo__edge" data-edge="2-h2" />

      <ul className="acp-sk-topo__legend">
        {[0, 1, 2].map((index) => (
          <li className="acp-sk-topo__legend-item" key={index}>
            <span className="acp-sk-topo__legend-swatch" aria-hidden="true" />
            <SkeletonShade variant="line" width="2.5rem" height="var(--space-2)" />
          </li>
        ))}
      </ul>
    </div>
  );
}

/* ==========================================================================
   LabWorkspaceSkeleton
   ========================================================================== */

export interface LabWorkspaceSkeletonProps {
  /** Resource rows reserved in the rail. Defaults to five. */
  readonly railRows?: number;
  /** Trace steps reserved in the inspector. Defaults to three. */
  readonly traceSteps?: number;
  readonly className?: string;
}

/** The configuration canvas: a title, its prose, four form rows, a rule table. */
function CanvasShapes(): React.JSX.Element {
  return (
    <div className="acp-sk-workbench__canvas">
      <SkeletonShade width="40%" height="var(--space-5)" radius="var(--radius-sm)" />
      <SkeletonShade variant="line" density="quiet" width="68%" />

      <div className="acp-sk-workbench__fields">
        {[0, 1, 2, 3].map((index) => (
          <div className="acp-sk-workbench__field" key={index}>
            <SkeletonShade variant="line" density="quiet" width="5rem" />
            <SkeletonShade
              width="100%"
              height="var(--space-6)"
              radius="var(--radius-sm)"
              density="quiet"
            />
          </div>
        ))}
      </div>

      <div className="acp-sk-workbench__rows">
        {[0, 1, 2].map((index) => (
          <div className="acp-sk-workbench__row" key={index}>
            <SkeletonShade
              variant="line"
              width={index === 1 ? '22%' : '18%'}
              density="quiet"
            />
            <SkeletonShade variant="line" width="46%" density="quiet" />
            <SkeletonShade variant="line" width="12%" density="quiet" />
          </div>
        ))}
      </div>
    </div>
  );
}

/**
 * The whole lab screen while the simulator chunk loads.
 *
 * The console header, then the three-zone workbench in the same grid the real
 * `SimulatorWorkbench` uses — `minmax(208px, 264px) / minmax(0, 1fr) /
 * minmax(288px, 384px)`, 12px zone padding, a 56px topbar — with the zones named
 * exactly as the real component names them (`Resources`, `Canvas`,
 * `Evaluation`), so the landmarks a screen reader gets while loading are the
 * landmarks it keeps afterwards.
 *
 * Under 768px the real workbench becomes a tab list over one zone. The skeleton
 * ships both layouts and a media query picks one, so no JS, no second render and
 * no hydration mismatch: below 768px the split grid is `display: none` and the
 * stacked branch appears, with the active zone labelled `Canvas` — the real
 * component's `defaultZone`.
 *
 * The zones reserve `min(720px, 70dvh)` because the real workbench is as tall as
 * its content and a placeholder cannot know that number; the reserved height is
 * the console viewport, which is what the page is composed for.
 */
export function LabWorkspaceSkeleton({
  railRows = 5,
  traceSteps = 3,
  className,
}: LabWorkspaceSkeletonProps): React.JSX.Element {
  return (
    <div className={cn('acp-sk-lab', className)}>
      <ConsoleHeaderSkeleton />

      {/* Split layout: three zones side by side. */}
      <div className="acp-sk-workbench" data-layout="split">
        <div className="acp-sk-workbench__topbar">
          <SkeletonShade width="7rem" height="var(--space-5)" radius="var(--radius-sm)" />
          <SkeletonShade width="4.5rem" height="var(--space-8)" radius="var(--radius-md)" />
        </div>

        <div className="acp-sk-workbench__zones">
          <div className="acp-sk-workbench__zone" data-zone="rail" role="region" aria-label="Resources">
            <ResourceRailSkeleton rows={railRows} />
          </div>

          <div className="acp-sk-workbench__zone" data-zone="canvas" role="region" aria-label="Canvas">
            <CanvasShapes />
          </div>

          <div
            className="acp-sk-workbench__zone"
            data-zone="inspector"
            role="region"
            aria-label="Evaluation"
          >
            <InspectorSkeleton traceSteps={traceSteps} />
          </div>
        </div>
      </div>

      {/* Stacked layout: the same three zones behind a tab strip. */}
      <div className="acp-sk-workbench" data-layout="stacked">
        <div className="acp-sk-workbench__tabs">
          <div className="acp-sk-workbench__tab">
            <SkeletonShade variant="line" width="100%" height="var(--space-2)" />
          </div>
          <div className="acp-sk-workbench__tab">
            <SkeletonShade variant="line" width="100%" height="var(--space-2)" />
          </div>
          <div className="acp-sk-workbench__tab">
            <SkeletonShade variant="line" width="100%" height="var(--space-2)" />
          </div>
        </div>

        <div
          className="acp-sk-workbench__zone acp-sk-workbench__stacked-zone"
          data-zone="canvas"
          role="region"
          aria-label="Canvas"
        >
          <CanvasShapes />
        </div>
      </div>
    </div>
  );
}
