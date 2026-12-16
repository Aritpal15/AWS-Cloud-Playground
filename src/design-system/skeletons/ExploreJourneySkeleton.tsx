import { cn } from '@lib/dom';
import { SkeletonShade } from './SkeletonShade';

export interface ExploreJourneySkeletonProps {
  /** Editorial points reserved. Defaults to three. */
  readonly points?: number;
  readonly className?: string;
}

/**
 * The Explore journey: the hero band, then the editorial premise.
 *
 * Measured from `HeroSection` and `PremiseSection`: the hero is a
 * `min-h-[calc(100dvh-3.5rem)]` column with `pt-16` content and a foot at the
 * bottom; the eyebrow is mono 11px, the headline is
 * `clamp(2.9rem, 7.4vw, 6.4rem)` at 0.9 leading (92px per line at the cap, so a
 * 96px row), the lede is `clamp(0.98rem, 1.5vw, 1.15rem)` at 1.625, the actions
 * are 44px tall, and the standing note is 11.5px at 1.625.
 *
 * The premise is `py-24 sm:py-28` over a hairline, `grid gap-12
 * lg:grid-cols-[minmax(0,26rem)_minmax(0,1fr)] lg:gap-20`, with a numbered list
 * of `py-7` rows on hairlines, each `grid-cols-[2.5rem_1fr] sm:grid-cols-[3rem_14rem_1fr]`.
 */
export function ExploreJourneySkeleton({
  points = 3,
  className,
}: ExploreJourneySkeletonProps): React.JSX.Element {
  return (
    <div className={cn('acp-sk-explore', className)}>
      <section className="acp-sk-explore__hero">
        <div className="acp-sk-explore__hero-inner">
          <div className="acp-sk-explore__eyebrow">
            <SkeletonShade variant="line" density="quiet" width="13rem" />
          </div>

          <div className="acp-sk-explore__headline">
            <div className="acp-sk-explore__headline-line">
              <SkeletonShade width="86%" height="var(--space-12)" radius="var(--radius-sm)" />
            </div>
            <div className="acp-sk-explore__headline-line">
              <SkeletonShade width="54%" height="var(--space-12)" radius="var(--radius-sm)" />
            </div>
          </div>

          <div className="acp-sk-explore__lede">
            {[0, 1, 2].map((line) => (
              <div className="acp-sk-explore__lede-line" key={line}>
                <SkeletonShade
                  variant="line"
                  density={line === 2 ? 'quiet' : 'base'}
                  width={line === 2 ? '58%' : line === 1 ? '92%' : '100%'}
                  height="var(--space-3)"
                />
              </div>
            ))}
          </div>

          <div className="acp-sk-explore__actions">
            <SkeletonShade width="9.5rem" height="2.75rem" radius="var(--radius-md)" />
            <SkeletonShade width="12rem" height="2.75rem" radius="var(--radius-md)" density="quiet" />
          </div>

          <div className="acp-sk-explore__note">
            {[0, 1].map((line) => (
              <div className="acp-sk-explore__note-line" key={line}>
                <SkeletonShade
                  variant="line"
                  density="quiet"
                  width={line === 1 ? '64%' : '100%'}
                  height="var(--space-2)"
                />
              </div>
            ))}
          </div>
        </div>

        <div className="acp-sk-explore__hero-foot">
          <SkeletonShade variant="line" density="quiet" width="11rem" />
          <SkeletonShade variant="line" density="quiet" width="6rem" />
        </div>
      </section>

      <section className="acp-sk-explore__editorial">
        <div className="acp-sk-explore__editorial-inner">
          <div className="acp-sk-explore__editorial-lead">
            <div className="acp-sk-explore__editorial-label">
              <SkeletonShade variant="line" density="quiet" width="8rem" height="var(--space-2)" />
            </div>

            <div className="acp-sk-explore__editorial-heading">
              {[0, 1, 2].map((line) => (
                <div className="acp-sk-explore__editorial-heading-line" key={line}>
                  <SkeletonShade
                    width={line === 2 ? '58%' : '92%'}
                    height="var(--space-6)"
                    radius="var(--radius-sm)"
                  />
                </div>
              ))}
            </div>

            <div className="acp-sk-explore__editorial-body">
              {[0, 1].map((line) => (
                <div className="acp-sk-explore__editorial-line" key={line}>
                  <SkeletonShade
                    variant="line"
                    density={line === 1 ? 'quiet' : 'base'}
                    width={line === 1 ? '72%' : '100%'}
                  />
                </div>
              ))}
            </div>
          </div>

          <ol className="acp-sk-explore__points">
            {Array.from({ length: points }, (_, index) => (
              <li className="acp-sk-explore__point" key={index}>
                <span className="acp-sk-explore__point-index">
                  <SkeletonShade
                    variant="line"
                    density="quiet"
                    width="var(--space-5)"
                    height="var(--space-2)"
                  />
                </span>

                <span className="acp-sk-explore__point-label">
                  <SkeletonShade variant="line" width={index === 1 ? '58%' : '72%'} />
                </span>

                <span className="acp-sk-explore__point-detail">
                  <SkeletonShade variant="line" density="quiet" width="100%" />
                </span>
              </li>
            ))}
          </ol>
        </div>
      </section>
    </div>
  );
}
