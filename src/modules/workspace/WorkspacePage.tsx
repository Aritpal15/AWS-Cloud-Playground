import { Callout } from '@design';
import { AWS_REGIONS } from '@lib/constants';
import { formatAltitude, formatCount } from '@lib/format';
import { useWorkspace } from '@modules/workspace/store';
import { BookmarkedServicesSection } from './ui/BookmarkedServicesSection';
import { CompletedScenariosSection } from './ui/CompletedScenariosSection';
import { LearningProgressSection } from './ui/LearningProgressSection';
import { PreferencesSection } from './ui/PreferencesSection';
import { SavedSimulationsSection } from './ui/SavedSimulationsSection';

function countLabel(count: number, singular: string, plural: string): string {
  return `${formatCount(count)} ${count === 1 ? singular : plural}`;
}

/**
 * My Workspace.
 *
 * One page over everything the studio persists in this browser: saved console
 * state, bookmarks, scenario results, progress and preferences. Sections are
 * ordered by how often they are opened, so the list you came for is first.
 */
export default function WorkspacePage(): React.JSX.Element {
  const region = useWorkspace((state) => state.preferences.region);
  const savedCount = useWorkspace((state) => state.savedSimulations.length);
  const bookmarkCount = useWorkspace((state) => state.bookmarkedServices.length);
  const scenarioCount = useWorkspace(
    (state) => Object.keys(state.progress.scenariosCompleted).length,
  );
  const storageWarning = useWorkspace((state) => state.storageWarning);

  const altitude = AWS_REGIONS.find((item) => item.code === region)?.altitude ?? 0;

  return (
    <div className="mx-auto max-w-[var(--shell-max)] px-[var(--shell-gutter)] pt-12 pb-24">
      <header className="max-w-[64rem]">
        <p className="flex flex-wrap items-center gap-x-3 gap-y-1 font-[family-name:var(--font-mono)] text-[11px] text-[var(--text-faint)]">
          <span>{region}</span>
          <span aria-hidden="true">·</span>
          <span className="tnum">{formatAltitude(altitude)}</span>
          <span aria-hidden="true">·</span>
          <span>my workspace</span>
        </p>

        <h1 className="mt-6 font-[family-name:var(--font-display)] text-[clamp(2.4rem,5vw,4.2rem)] leading-[0.94] tracking-[-0.02em] text-[var(--text-primary)]">
          My workspace
          <span className="block text-[var(--text-muted)]">
            Everything the studio remembers, and nothing more.
          </span>
        </h1>

        <p className="mt-6 max-w-[62ch] text-[15px] leading-relaxed text-[var(--text-secondary)]">
          Saved console state, bookmarked entries and progress all live in this browser. There is no
          account and no server: clearing site data deletes them, and opening the studio on another
          device starts from zero.
        </p>

        <p className="mt-5 flex flex-wrap items-center gap-x-3 gap-y-1 font-[family-name:var(--font-mono)] text-[11px] text-[var(--text-muted)]">
          <span className="tnum">{countLabel(savedCount, 'saved simulation', 'saved simulations')}</span>
          <span aria-hidden="true">·</span>
          <span className="tnum">{countLabel(bookmarkCount, 'bookmark', 'bookmarks')}</span>
          <span aria-hidden="true">·</span>
          <span className="tnum">
            {countLabel(scenarioCount, 'completed scenario', 'completed scenarios')}
          </span>
        </p>
      </header>

      {storageWarning ? (
        <Callout
          className="mt-8"
          variant="warning"
          title="The last write was rejected by browser storage"
        >
          <p>{storageWarning}</p>
          <p className="mt-2">
            Delete one saved simulation below and try the action again. Private windows and a full
            quota both reject writes; what you recorded earlier is still here.
          </p>
        </Callout>
      ) : null}

      <div className="mt-12 grid gap-12 lg:grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)] lg:items-start lg:gap-16">
        <div data-reveal-item className="space-y-14">
          <SavedSimulationsSection />
          <BookmarkedServicesSection />
          <CompletedScenariosSection />
        </div>

        <div data-reveal-item className="space-y-14">
          <LearningProgressSection />
          <PreferencesSection />
        </div>
      </div>
    </div>
  );
}
