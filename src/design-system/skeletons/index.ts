/**
 * `src/design-system/skeletons` — the loading surface.
 *
 * Two rules hold the whole folder together:
 *
 *  1. A skeleton reserves the dimensions of the thing it stands in for, so
 *     swapping one for real content moves nothing. The heights in `skeletons.css`
 *     are measured from the screens this system mirrors, and each component's
 *     doc comment records what it matched.
 *  2. Placeholders are shapes, never content: no heading elements, no text, no
 *     colour that carries meaning. The shapes are `aria-hidden`; the status
 *     semantics belong to `SkeletonRegion` (or `SkeletonSwap`, which owns one).
 */
import './skeletons.css';

export { SkeletonShade } from './SkeletonShade';
export type {
  SkeletonShadeDensity,
  SkeletonShadeProps,
  SkeletonShadeVariant,
} from './SkeletonShade';

export { SkeletonRegion } from './SkeletonRegion';
export type { SkeletonRegionProps } from './SkeletonRegion';

export { SkeletonSwap } from './SkeletonSwap';
export type { SkeletonSwapProps } from './SkeletonSwap';

export { PageHeaderSkeleton } from './PageHeaderSkeleton';
export type { PageHeaderSkeletonProps } from './PageHeaderSkeleton';

export { NavigationSkeleton } from './NavigationSkeleton';
export type { NavigationSkeletonProps } from './NavigationSkeleton';

export {
  ConsoleHeaderSkeleton,
  InspectorSkeleton,
  LabWorkspaceSkeleton,
  MetricStripSkeleton,
  ResourceRailSkeleton,
  TopologySkeleton,
} from './WorkbenchSkeletons';
export type {
  ConsoleHeaderSkeletonProps,
  InspectorSkeletonProps,
  LabWorkspaceSkeletonProps,
  MetricStripSkeletonProps,
  ResourceRailSkeletonProps,
  TopologySkeletonProps,
} from './WorkbenchSkeletons';

export { ServiceDetailSkeleton, ServiceListSkeleton, ServiceRowSkeleton } from './LibrarySkeletons';
export type {
  ServiceDetailSkeletonProps,
  ServiceListSkeletonProps,
  ServiceRowSkeletonProps,
} from './LibrarySkeletons';

export { ScenarioLedgerSkeleton } from './ScenarioLedgerSkeleton';
export type { ScenarioLedgerSkeletonProps } from './ScenarioLedgerSkeleton';

export { WorkspaceSkeleton } from './WorkspaceSkeleton';
export type { WorkspaceSkeletonProps } from './WorkspaceSkeleton';

export { ExploreJourneySkeleton } from './ExploreJourneySkeleton';
export type { ExploreJourneySkeletonProps } from './ExploreJourneySkeleton';
