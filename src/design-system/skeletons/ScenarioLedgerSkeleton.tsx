import { cn } from '@lib/dom';
import { SkeletonShade } from './SkeletonShade';

export interface ScenarioLedgerSkeletonProps {
  /** Case rows reserved. Defaults to five, the first screenful. */
  readonly rows?: number;
  /** Reserve the area/difficulty selects and the result summary. */
  readonly withFilters?: boolean;
  readonly className?: string;
}

/**
 * The scenario ledger: a filter bar, the column rule, then cases led by their
 * symptom.
 *
 * Measured from `ScenariosPage`: the filter bar is `mt-10 border-t pt-6` with
 * two 32px selects under 16px labels and a mono summary (80px); the column rule
 * is `pb-3` over a hairline at 11px (29px); each case is `py-6` into
 * `grid-cols-[3rem_minmax(0,1fr)_11rem] gap-x-6` with a mono meta line (17.6px),
 * an `mt-2` 13px title (20.8px), an `mt-2` display symptom at
 * `clamp(1.05rem, 1.7vw, 1.35rem)` / 1.3 (28.1px) and an `mt-3` facts line
 * (18.4px):
 *
 *   24 + 17.6 + 8 + 20.8 + 8 + 28.1 + 12 + 18.4 + 24 = 161px -> reserved 160px.
 */
export function ScenarioLedgerSkeleton({
  rows = 5,
  withFilters = true,
  className,
}: ScenarioLedgerSkeletonProps): React.JSX.Element {
  return (
    <div className={cn('acp-sk-ledger', className)}>
      {withFilters ? (
        <div className="acp-sk-ledger__filters">
          <div className="acp-sk-ledger__selects">
            <div className="acp-sk-ledger__select">
              <div className="acp-sk-ledger__select-label">
                <SkeletonShade variant="line" density="quiet" width="2.5rem" height="var(--space-2)" />
              </div>
              <div className="acp-sk-ledger__select-control">
                <SkeletonShade
                  width="100%"
                  height="var(--space-8)"
                  radius="var(--radius-md)"
                  density="quiet"
                />
              </div>
            </div>

            <div className="acp-sk-ledger__select">
              <div className="acp-sk-ledger__select-label">
                <SkeletonShade variant="line" density="quiet" width="3.5rem" height="var(--space-2)" />
              </div>
              <div className="acp-sk-ledger__select-control">
                <SkeletonShade
                  width="100%"
                  height="var(--space-8)"
                  radius="var(--radius-md)"
                  density="quiet"
                />
              </div>
            </div>
          </div>

          <div className="acp-sk-ledger__summary">
            <SkeletonShade variant="line" density="quiet" width="8rem" />
          </div>
        </div>
      ) : null}

      <div className="acp-sk-ledger__columns">
        <div className="acp-sk-ledger__column">
          <SkeletonShade variant="line" density="quiet" width="2rem" height="var(--space-2)" />
        </div>
        <div className="acp-sk-ledger__column">
          <SkeletonShade variant="line" density="quiet" width="3.5rem" height="var(--space-2)" />
        </div>
        <div className="acp-sk-ledger__column" data-align="end">
          <SkeletonShade variant="line" density="quiet" width="5rem" height="var(--space-2)" />
        </div>
      </div>

      <ul className="acp-sk-ledger__rows" aria-label="Scenario cases">
        {Array.from({ length: rows }, (_, index) => (
          <li className="acp-sk-ledger__row" key={index}>
            <span className="acp-sk-ledger__index">
              <SkeletonShade
                variant="line"
                density="quiet"
                width="var(--space-5)"
                height="var(--space-2)"
              />
            </span>

            <span className="acp-sk-ledger__case">
              <span className="acp-sk-ledger__meta">
                <SkeletonShade variant="line" density="quiet" width="12rem" height="var(--space-2)" />
              </span>

              <span className="acp-sk-ledger__title">
                <SkeletonShade variant="line" width={index % 2 === 0 ? '34%' : '42%'} />
              </span>

              {/* The symptom: the largest text in the row, up to two lines. */}
              <span className="acp-sk-ledger__symptom">
                <span className="acp-sk-ledger__symptom-line">
                  <SkeletonShade width="88%" height="var(--space-4)" radius="var(--radius-xs)" />
                </span>
                <span className="acp-sk-ledger__symptom-line">
                  <SkeletonShade
                    width="54%"
                    height="var(--space-4)"
                    radius="var(--radius-xs)"
                    density="quiet"
                  />
                </span>
              </span>

              <span className="acp-sk-ledger__facts">
                <SkeletonShade variant="line" density="quiet" width="14rem" height="var(--space-2)" />
              </span>
            </span>

            <span className="acp-sk-ledger__attempt">
              <SkeletonShade variant="line" width="4.5rem" height="var(--space-2)" />
              <SkeletonShade variant="line" density="quiet" width="5rem" height="var(--space-2)" />
              <SkeletonShade variant="line" density="quiet" width="4rem" height="var(--space-2)" />
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
