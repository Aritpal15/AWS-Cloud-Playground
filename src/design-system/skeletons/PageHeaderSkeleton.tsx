import { cn } from '@lib/dom';
import { SkeletonShade } from './SkeletonShade';

export interface PageHeaderSkeletonProps {
  /** Display lines reserved. Two matches the library, scenarios and workspace. */
  readonly headingLines?: number;
  /** Lede lines reserved. Three is the widest of the three headers. */
  readonly ledeLines?: number;
  readonly className?: string;
}

/**
 * The editorial page header: mono eyebrow, display heading, lede.
 *
 * Measured from `LibraryPage` / `ScenariosPage` / `WorkspacePage`, where the
 * header is `<header class="max-w-[64rem]">` holding a mono row (17.6px), an
 * `mt-6` display heading at `clamp(2.4rem, 5vw, 4.2rem)` / 0.94 line-height
 * (63.2px per line at the 1440px cap) and an `mt-6` 15px lede at 1.625
 * line-height (24.4px per line):
 *
 *   eyebrow 16 + 24 + 2 x 64 + 24 + 3 x 24 = 264px, against 265px measured.
 */
export function PageHeaderSkeleton({
  headingLines = 2,
  ledeLines = 3,
  className,
}: PageHeaderSkeletonProps): React.JSX.Element {
  return (
    <div className={cn('acp-sk-page-header', className)}>
      <div className="acp-sk-page-header__eyebrow">
        <SkeletonShade variant="line" width="15rem" />
      </div>

      <div className="acp-sk-page-header__heading">
        {Array.from({ length: headingLines }, (_, index) => (
          <div className="acp-sk-page-header__heading-line" key={index}>
            <SkeletonShade
              width={index === headingLines - 1 ? '46%' : '78%'}
              height="var(--space-8)"
              radius="var(--radius-sm)"
            />
          </div>
        ))}
      </div>

      <div className="acp-sk-page-header__lede">
        {Array.from({ length: ledeLines }, (_, index) => (
          <div className="acp-sk-page-header__lede-line" key={index}>
            <SkeletonShade
              variant="line"
              density={index === 0 ? 'base' : 'quiet'}
              width={index === ledeLines - 1 ? '62%' : index === 0 ? '100%' : '94%'}
            />
          </div>
        ))}
      </div>
    </div>
  );
}
