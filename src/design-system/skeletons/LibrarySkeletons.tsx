import { cn } from '@lib/dom';
import { SkeletonShade } from './SkeletonShade';

/* ==========================================================================
   ServiceRowSkeleton
   ========================================================================== */

export interface ServiceRowSkeletonProps {
  /**
   * Mirrors the workspace's `density` preference: comfortable rows are `py-5`,
   * compact rows `py-3`.
   */
  readonly density?: 'comfortable' | 'compact';
  readonly className?: string;
}

/**
 * One line of the atlas.
 *
 * Measured from `ServiceRow`, whose row is
 * `grid-cols-[2rem_minmax(0,1fr)_8rem_2.25rem]` with `gap-x-4`: a 20px service
 * mark, a display-face name at 17px / 1.375 (23.4px), an `mt-1` 13px one-liner
 * at 1.625 (21.1px), a two-line mono facts column and a 32px icon button.
 *
 *   comfortable: 20 + 20 + 24 + 4 + 21 = 89px -> reserved 88px;
 *   compact:     12 + 12 + 24 + 4 + 21 = 73px -> reserved 72px.
 */
export function ServiceRowSkeleton({
  density = 'comfortable',
  className,
}: ServiceRowSkeletonProps): React.JSX.Element {
  return (
    <li className={cn('acp-sk-service-row', className)} data-density={density}>
      <span className="acp-sk-service-row__mark">
        <SkeletonShade width="var(--space-5)" height="var(--space-5)" radius="var(--radius-xs)" />
      </span>

      <div className="acp-sk-service-row__text">
        <SkeletonShade variant="line" width="52%" height="var(--space-4)" />
        <SkeletonShade variant="line" density="quiet" width="86%" />
      </div>

      <div className="acp-sk-service-row__facts">
        <SkeletonShade variant="line" density="quiet" width="4rem" height="var(--space-2)" />
        <SkeletonShade variant="line" width="3.5rem" height="var(--space-2)" />
      </div>

      <span className="acp-sk-service-row__action">
        <SkeletonShade
          width="var(--space-5)"
          height="var(--space-5)"
          radius="var(--radius-xs)"
          density="quiet"
        />
      </span>
    </li>
  );
}

/* ==========================================================================
   ServiceListSkeleton
   ========================================================================== */

export interface ServiceListSkeletonProps {
  /** Rows reserved. Defaults to eight, the first screenful on a laptop. */
  readonly rows?: number;
  readonly density?: 'comfortable' | 'compact';
  /** Reserve the search field and the result summary above the list. */
  readonly withFilters?: boolean;
  readonly className?: string;
}

/** Labels of the category index, so the bars vary like real category names. */
const CATEGORY_WIDTHS: readonly string[] = [
  '62%',
  '54%',
  '70%',
  '46%',
  '58%',
  '66%',
  '50%',
  '60%',
];

/**
 * The atlas index: category column on the left, entries on hairlines on the
 * right.
 *
 * Measured from `LibraryPage`: the search row is `mt-10 border-t pt-6` with a
 * 40px control under a 16px label (88px), the body is `mt-8` into
 * `lg:grid-cols-[14rem_minmax(0,1fr)]` with `lg:gap-12`, the category index is a
 * mono label plus nine `py-1.5` rows of 32px, and the entries are `ServiceRow`s
 * divided on a hairline.
 */
export function ServiceListSkeleton({
  rows = 8,
  density = 'comfortable',
  withFilters = true,
  className,
}: ServiceListSkeletonProps): React.JSX.Element {
  return (
    <div className={cn('acp-sk-service-list', className)}>
      {withFilters ? (
        <div className="acp-sk-service-list__filters">
          <div className="acp-sk-service-list__field">
            <div className="acp-sk-service-list__field-label">
              <SkeletonShade variant="line" density="quiet" width="3.5rem" height="var(--space-2)" />
            </div>
            <div className="acp-sk-service-list__field-control">
              <SkeletonShade
                width="100%"
                height="var(--space-10)"
                radius="var(--radius-md)"
                density="quiet"
              />
            </div>
          </div>

          <div className="acp-sk-service-list__summary">
            <SkeletonShade variant="line" density="quiet" width="9rem" />
          </div>
        </div>
      ) : null}

      <div className="acp-sk-service-list__body">
        <nav className="acp-sk-service-list__index" aria-label="Service categories">
          <div className="acp-sk-service-list__index-label">
            <SkeletonShade variant="line" density="quiet" width="4rem" height="var(--space-2)" />
          </div>

          <ul className="acp-sk-service-list__index-rows">
            {CATEGORY_WIDTHS.map((width, index) => (
              <li className="acp-sk-service-list__index-row" key={index}>
                <SkeletonShade variant="line" width={width} />
                <SkeletonShade
                  variant="line"
                  density="quiet"
                  width="var(--space-5)"
                  height="var(--space-2)"
                />
              </li>
            ))}
          </ul>
        </nav>

        <ul className="acp-sk-service-list__rows" aria-label="Service entries">
          {Array.from({ length: rows }, (_, index) => (
            <ServiceRowSkeleton density={density} key={index} />
          ))}
        </ul>
      </div>
    </div>
  );
}

/* ==========================================================================
   ServiceDetailSkeleton
   ========================================================================== */

export interface ServiceDetailSkeletonProps {
  /** Reading-column sections reserved. Defaults to three. */
  readonly sections?: number;
  readonly className?: string;
}

/** Labels of the sticky sub-nav, so the anchor bars vary like the real ones. */
const NAV_WIDTHS: readonly string[] = [
  '58%',
  '64%',
  '70%',
  '54%',
  '72%',
  '48%',
  '62%',
  '56%',
  '68%',
];

/**
 * A library entry: the reading column and its sticky sub-nav.
 *
 * Measured from `ServiceDetailPage`: a 12px breadcrumb, an `mt-6` header that
 * holds the instrument line, a 40px mark beside a `clamp(2rem, 3.8vw, 3.1rem)`
 * display title at 1.02 (50.6px per line), an `mt-3` 15px one-liner, an `mt-6`
 * action row of 40px buttons, an `mt-6` mono meta row, then `pb-10` over a
 * hairline. The body is `mt-8` into `lg:grid-cols-[12rem_minmax(0,1fr)]` with
 * `lg:gap-14`; nav rows are `py-1` at 12.5px (27.2px -> 28px); each section is
 * `mt-12` with a 24px title, 20px description, 12px padding, a hairline, then
 * `mt-5` prose at 15px / 1.75 (26.3px per line).
 */
export function ServiceDetailSkeleton({
  sections = 3,
  className,
}: ServiceDetailSkeletonProps): React.JSX.Element {
  return (
    <div className={cn('acp-sk-detail', className)}>
      <div className="acp-sk-detail__breadcrumb">
        <SkeletonShade variant="line" density="quiet" width="7rem" />
      </div>

      <header className="acp-sk-detail__head">
        <div className="acp-sk-detail__instrument">
          <SkeletonShade variant="line" density="quiet" width="9rem" />
        </div>

        <div className="acp-sk-detail__identity">
          <span className="acp-sk-detail__mark">
            <SkeletonShade
              width="var(--space-10)"
              height="var(--space-10)"
              radius="var(--radius-sm)"
            />
          </span>

          <div className="acp-sk-detail__title">
            <div className="acp-sk-detail__title-line">
              <SkeletonShade width="64%" height="var(--space-8)" radius="var(--radius-sm)" />
            </div>
            <div className="acp-sk-detail__title-line">
              <SkeletonShade width="38%" height="var(--space-8)" radius="var(--radius-sm)" />
            </div>
            <div className="acp-sk-detail__lede">
              <div className="acp-sk-detail__lede-line">
                <SkeletonShade variant="line" width="92%" />
              </div>
              <div className="acp-sk-detail__lede-line">
                <SkeletonShade variant="line" density="quiet" width="64%" />
              </div>
            </div>
          </div>
        </div>

        <div className="acp-sk-detail__actions">
          <div className="acp-sk-detail__action">
            <SkeletonShade width="12rem" height="var(--space-10)" radius="var(--radius-md)" />
          </div>
          <div className="acp-sk-detail__action">
            <SkeletonShade width="8.5rem" height="var(--space-10)" radius="var(--radius-md)" />
          </div>
          <div className="acp-sk-detail__action">
            <SkeletonShade variant="line" width="8rem" height="var(--space-3)" density="quiet" />
          </div>
        </div>

        <div className="acp-sk-detail__meta">
          <SkeletonShade variant="line" density="quiet" width="6rem" height="var(--space-2)" />
          <SkeletonShade variant="line" density="quiet" width="4.5rem" height="var(--space-2)" />
          <SkeletonShade variant="line" density="quiet" width="5rem" height="var(--space-2)" />
        </div>
      </header>

      <div className="acp-sk-detail__body">
        <nav className="acp-sk-detail__nav" aria-label="Sections of this entry">
          <div className="acp-sk-detail__nav-label">
            <SkeletonShade variant="line" density="quiet" width="4.5rem" height="var(--space-2)" />
          </div>

          <ol className="acp-sk-detail__nav-rows">
            {NAV_WIDTHS.map((width, index) => (
              <li className="acp-sk-detail__nav-row" key={index}>
                <SkeletonShade variant="line" width={width} density={index === 0 ? 'base' : 'quiet'} />
              </li>
            ))}
          </ol>
        </nav>

        <article className="acp-sk-detail__article">
          {Array.from({ length: sections }, (_, index) => (
            <section className="acp-sk-detail__section" key={index}>
              <div className="acp-sk-detail__section-head">
                <div className="acp-sk-detail__section-title">
                  <SkeletonShade width="38%" height="var(--space-4)" radius="var(--radius-sm)" />
                </div>
                <div className="acp-sk-detail__section-description">
                  <SkeletonShade variant="line" density="quiet" width="52%" />
                </div>
              </div>

              <div className="acp-sk-detail__section-body">
                {[0, 1, 2].map((line) => (
                  <div className="acp-sk-detail__line" key={line}>
                    <SkeletonShade
                      variant="line"
                      density={line === 0 ? 'base' : 'quiet'}
                      width={line === 2 ? '68%' : '100%'}
                    />
                  </div>
                ))}
              </div>
            </section>
          ))}
        </article>
      </div>
    </div>
  );
}
