import { cn } from '@lib/dom';
import { PageHeaderSkeleton } from './PageHeaderSkeleton';
import { SkeletonShade } from './SkeletonShade';

export interface WorkspaceSkeletonProps {
  /** Rows reserved per section. Defaults to three. */
  readonly rows?: number;
  readonly className?: string;
}

interface WorkspaceSectionShapesProps {
  readonly rows: number;
  /** Number of description lines in the section header. */
  readonly descriptionLines?: number;
}

/** One section: `SectionHeader` over a hairline list of rows. */
function WorkspaceSectionShapes({
  rows,
  descriptionLines = 1,
}: WorkspaceSectionShapesProps): React.JSX.Element {
  return (
    <section className="acp-sk-workspace__section">
      <div className="acp-sk-workspace__section-head">
        <div className="acp-sk-workspace__section-title">
          <SkeletonShade width="42%" height="var(--space-4)" radius="var(--radius-sm)" />
        </div>
        <div className="acp-sk-workspace__section-description">
          <SkeletonShade
            variant="line"
            density="quiet"
            width={descriptionLines > 1 ? '88%' : '62%'}
          />
        </div>
      </div>

      <ul className="acp-sk-workspace__rows">
        {Array.from({ length: rows }, (_, index) => (
          <li className="acp-sk-workspace__row" key={index}>
            <SkeletonShade
              variant="line"
              width={index === 0 ? '46%' : index === 1 ? '52%' : '40%'}
            />
            <SkeletonShade variant="line" density="quiet" width="64%" />
          </li>
        ))}
      </ul>
    </section>
  );
}

/**
 * My Workspace while the persisted store hydrates.
 *
 * Measured from `WorkspacePage`: the header is the same `max-w-[64rem]` block
 * with an `mt-5` mono counts row underneath; the body is
 * `mt-12 grid gap-12 lg:grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)] lg:gap-16`,
 * each column stacking sections at `space-y-14` (56px). A section is a
 * `SectionHeader` (24px title, 20px description, 12px padding, hairline) over
 * rows of `py-4` at 15px + 4 + 11px (64px each, divided on a hairline).
 */
export function WorkspaceSkeleton({
  rows = 3,
  className,
}: WorkspaceSkeletonProps): React.JSX.Element {
  return (
    <div className={cn('acp-sk-workspace', className)}>
      <PageHeaderSkeleton />

      <div className="acp-sk-workspace__counts">
        <SkeletonShade variant="line" density="quiet" width="7rem" height="var(--space-2)" />
        <SkeletonShade variant="line" density="quiet" width="5rem" height="var(--space-2)" />
        <SkeletonShade variant="line" density="quiet" width="8rem" height="var(--space-2)" />
      </div>

      <div className="acp-sk-workspace__columns">
        <div className="acp-sk-workspace__column">
          <WorkspaceSectionShapes rows={rows} />
          <WorkspaceSectionShapes rows={rows} descriptionLines={2} />
          <WorkspaceSectionShapes rows={rows} descriptionLines={2} />
        </div>

        <div className="acp-sk-workspace__column">
          <WorkspaceSectionShapes rows={rows} descriptionLines={2} />
          <WorkspaceSectionShapes rows={Math.max(2, rows - 1)} />
        </div>
      </div>
    </div>
  );
}
