/**
 * The loading state of every route.
 *
 * Each route is a lazy chunk, so the shell renders before the page's own code
 * arrives. `RouteFallback` used to stand in for all of them with the same three
 * bars, which reserved nothing: the real page then replaced it with a shape
 * three times as tall and the viewport jumped.
 *
 * These fallbacks are page-shaped instead. The page-level skeletons in
 * `src/design-system/skeletons` were measured from the real screens (each one's
 * doc comment records the measurement), so a fallback reserves the height the
 * page will occupy. Three of the routes have no dedicated skeleton — the labs
 * index, the scenario runner and the two legal documents — and are composed here
 * from the same primitives at the real layout's dimensions.
 *
 * Rules that hold for every fallback:
 *
 *  - exactly one `SkeletonRegion`, so a screen reader hears one "Loading …"
 *    instead of one per shape group;
 *  - no heading, no link and no text: a placeholder is not content, and the
 *    route announcer has already spoken the destination's title;
 *  - token values only, like the rest of the design system.
 */
import type { ReactNode } from 'react';
import {
  ExploreJourneySkeleton,
  LabWorkspaceSkeleton,
  PageHeaderSkeleton,
  ScenarioLedgerSkeleton,
  ServiceDetailSkeleton,
  ServiceListSkeleton,
  SkeletonRegion,
  SkeletonShade,
  WorkspaceSkeleton,
} from '@design';
import { cn } from '@lib/dom';

interface PageFrameProps {
  readonly className?: string;
  readonly children: ReactNode;
}

/** The shell container every editorial page uses, so the gutter never shifts. */
function PageFrame({ className, children }: PageFrameProps): React.JSX.Element {
  return (
    <div
      className={cn('mx-auto max-w-[var(--shell-max)] px-[var(--shell-gutter)] pb-24', className)}
    >
      {children}
    </div>
  );
}

/** Explore reserves its whole journey: the hero band is the first screenful. */
export function ExploreRouteSkeleton(): React.JSX.Element {
  return (
    <SkeletonRegion label="Loading the Explore journey">
      <ExploreJourneySkeleton />
    </SkeletonRegion>
  );
}

/**
 * Cloud Labs: the editorial header, its one clear action, then the six console
 * entries on hairlines beside the suggested-path column — the same
 * `lg:grid-cols-[1fr_18rem]` the index uses.
 */
export function LabsIndexRouteSkeleton(): React.JSX.Element {
  return (
    <PageFrame className="pt-14">
      <SkeletonRegion label="Loading Cloud Labs">
        <PageHeaderSkeleton headingLines={2} ledeLines={2} />

        <div className="mt-8 flex flex-wrap items-center gap-3">
          <SkeletonShade width="12rem" height="var(--space-10)" radius="var(--radius-md)" />
          <SkeletonShade variant="line" density="quiet" width="14rem" height="var(--space-2)" />
        </div>

        <div className="mt-14 grid gap-12 lg:grid-cols-[1fr_18rem]">
          <ul className="border-t border-[var(--line)]">
            {[0, 1, 2, 3, 4, 5].map((index) => (
              <li className="border-b border-[var(--line)]" key={index}>
                <div className="grid grid-cols-[2.5rem_1fr] items-start gap-4 py-6 sm:grid-cols-[3rem_1fr_10rem] sm:gap-6">
                  <SkeletonShade
                    variant="line"
                    density="quiet"
                    width="1.75rem"
                    height="var(--space-2)"
                  />

                  <div className="min-w-0">
                    <SkeletonShade
                      width={index % 2 === 0 ? '38%' : '46%'}
                      height="var(--space-5)"
                      radius="var(--radius-sm)"
                    />
                    <div className="mt-2">
                      <SkeletonShade variant="line" density="quiet" width="86%" />
                    </div>
                    <div className="mt-3">
                      <SkeletonShade variant="line" density="quiet" width="62%" />
                    </div>
                  </div>

                  <div className="hidden sm:block">
                    <SkeletonShade variant="line" density="quiet" width="4rem" />
                    <div className="mt-1">
                      <SkeletonShade variant="line" density="quiet" width="3rem" />
                    </div>
                  </div>
                </div>
              </li>
            ))}
          </ul>

          <aside className="hidden lg:block">
            <SkeletonShade variant="line" density="quiet" width="6rem" height="var(--space-2)" />
            <ol className="mt-4 space-y-4 border-l border-[var(--line)] pl-5">
              {[0, 1, 2, 3, 4].map((index) => (
                <li key={index}>
                  <SkeletonShade variant="line" width={index % 2 === 0 ? '58%' : '72%'} />
                  <div className="mt-1">
                    <SkeletonShade variant="line" density="quiet" width="92%" />
                  </div>
                </li>
              ))}
            </ol>
          </aside>
        </div>
      </SkeletonRegion>
    </PageFrame>
  );
}

/** A console: the whole three-zone workbench, in its own full-bleed frame. */
export function LabRouteSkeleton(): React.JSX.Element {
  return (
    <SkeletonRegion label="Loading the simulator console">
      <LabWorkspaceSkeleton />
    </SkeletonRegion>
  );
}

/** The service library index: header, search, category index, entries. */
export function LibraryRouteSkeleton(): React.JSX.Element {
  return (
    <PageFrame className="pt-12">
      <SkeletonRegion label="Loading the service library">
        <PageHeaderSkeleton />
        <ServiceListSkeleton />
      </SkeletonRegion>
    </PageFrame>
  );
}

/** One library entry: breadcrumb, identity, sub-nav, reading column. */
export function ServiceDetailRouteSkeleton(): React.JSX.Element {
  return (
    <PageFrame className="pt-12">
      <SkeletonRegion label="Loading the service entry">
        <ServiceDetailSkeleton />
      </SkeletonRegion>
    </PageFrame>
  );
}

/** The scenario ledger: header, area/difficulty filters, cases on hairlines. */
export function ScenariosRouteSkeleton(): React.JSX.Element {
  return (
    <PageFrame className="pt-12">
      <SkeletonRegion label="Loading the scenario ledger">
        <PageHeaderSkeleton />
        <ScenarioLedgerSkeleton />
      </SkeletonRegion>
    </PageFrame>
  );
}

/**
 * A scenario run: the brief in its `1fr / 22rem` split above the console it
 * opens. The console is the largest block on the page, so it is the one that
 * most needs its height reserved.
 */
export function ScenarioRunRouteSkeleton(): React.JSX.Element {
  return (
    <PageFrame className="pt-8">
      <SkeletonRegion label="Loading the scenario">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--line)] pb-5">
          <SkeletonShade variant="line" density="quiet" width="12rem" height="var(--space-2)" />
          <SkeletonShade width="8rem" height="var(--space-8)" radius="var(--radius-md)" />
        </div>

        <div className="mt-6 grid gap-8 lg:grid-cols-[minmax(0,1fr)_22rem] lg:items-start lg:gap-10">
          <div className="min-w-0">
            <SkeletonShade width="34%" height="var(--space-4)" radius="var(--radius-sm)" />
            <div className="mt-6 grid gap-6 sm:grid-cols-2">
              {[0, 1].map((column) => (
                <div key={column}>
                  {[0, 1, 2].map((line) => (
                    <div className={line === 0 ? undefined : 'mt-2'} key={line}>
                      <SkeletonShade
                        variant="line"
                        density="quiet"
                        width={line === 2 ? '68%' : '100%'}
                      />
                    </div>
                  ))}
                </div>
              ))}
            </div>
          </div>

          <div className="hidden lg:block">
            {[0, 1, 2, 3].map((line) => (
              <div className={line === 0 ? undefined : 'mt-4'} key={line}>
                <SkeletonShade variant="line" density="quiet" width="72%" />
              </div>
            ))}
          </div>
        </div>

        <div className="mt-10">
          <LabWorkspaceSkeleton railRows={4} traceSteps={2} />
        </div>
      </SkeletonRegion>
    </PageFrame>
  );
}

/** My Workspace: header, counts, and the five persisted sections. */
export function WorkspaceRouteSkeleton(): React.JSX.Element {
  return (
    <PageFrame className="pt-12">
      <SkeletonRegion label="Loading your workspace">
        <WorkspaceSkeleton />
      </SkeletonRegion>
    </PageFrame>
  );
}

/**
 * A legal document: the editorial header and a readable measure of prose.
 * Sections are ruled the way `LegalLayout` rules them, so the document does not
 * reflow when the real text arrives.
 */
export function LegalRouteSkeleton(): React.JSX.Element {
  return (
    <PageFrame className="pt-14">
      <SkeletonRegion label="Loading the policy">
        <PageHeaderSkeleton headingLines={2} ledeLines={2} />

        <article className="mt-10 min-w-0 max-w-[68ch]">
          {[0, 1, 2].map((section) => (
            <section className="border-t border-[var(--line)] pt-8" key={section}>
              <SkeletonShade
                width={section === 1 ? '52%' : '44%'}
                height="var(--space-4)"
                radius="var(--radius-sm)"
              />
              <div className="mt-5 space-y-2">
                {[0, 1, 2, 3].map((line) => (
                  <SkeletonShade
                    variant="line"
                    density={line === 3 ? 'quiet' : 'base'}
                    width={line === 3 ? '58%' : '100%'}
                    key={line}
                  />
                ))}
              </div>
            </section>
          ))}
        </article>
      </SkeletonRegion>
    </PageFrame>
  );
}
