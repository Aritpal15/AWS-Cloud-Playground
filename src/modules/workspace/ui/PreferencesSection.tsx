import { useCallback, useMemo, useState } from 'react';
import { Button, Callout, Dialog, SectionHeader, SegmentedControl, Select, Switch } from '@design';
import { AWS_REGIONS } from '@lib/constants';
import { announce } from '@lib/dom';
import { formatCount } from '@lib/format';
import { useWorkspace } from '@modules/workspace/store';
import type { Preferences } from '@modules/workspace/store';

const REGION_OPTIONS = AWS_REGIONS.map((region) => ({
  value: region.code,
  label: `${region.code} · ${region.label}`,
}));

const MOTION_OPTIONS = [
  { value: 'system', label: 'System' },
  { value: 'reduced', label: 'Reduced' },
  { value: 'full', label: 'Full' },
] as const;

const DENSITY_OPTIONS = [
  { value: 'comfortable', label: 'Comfortable' },
  { value: 'compact', label: 'Compact' },
] as const;

function isMotion(value: string): value is Preferences['motion'] {
  return value === 'system' || value === 'reduced' || value === 'full';
}

function isDensity(value: string): value is Preferences['density'] {
  return value === 'comfortable' || value === 'compact';
}

function pluraliseCount(count: number, singular: string, plural: string): string {
  return `${formatCount(count)} ${count === 1 ? singular : plural}`;
}

/**
 * Studio preferences, plus the one destructive action.
 *
 * Every control writes through `setPreferences` on change: there is no Save
 * button, because a preference that needs confirming is a preference nobody
 * changes while comparing regions.
 */
export function PreferencesSection(): React.JSX.Element {
  const preferences = useWorkspace((state) => state.preferences);
  const setPreferences = useCallback((patch: Partial<Preferences>) => {
    useWorkspace.getState().setPreferences(patch);
  }, []);
  const resetAll = useCallback(() => {
    useWorkspace.getState().resetAll();
  }, []);

  const savedCount = useWorkspace((state) => state.savedSimulations.length);
  const bookmarkCount = useWorkspace((state) => state.bookmarkedServices.length);
  const scenarioCount = useWorkspace(
    (state) => Object.keys(state.progress.scenariosCompleted).length,
  );
  const consoleCount = useWorkspace((state) => Object.keys(state.progress.simulators).length);
  const serviceCount = useWorkspace(
    (state) => Object.keys(state.progress.conceptsUnderstood).length,
  );

  const [resetOpen, setResetOpen] = useState(false);

  const deletedSummary = useMemo(
    () => [
      `${pluraliseCount(savedCount, 'saved simulation', 'saved simulations')} and the configuration inside each one`,
      `${pluraliseCount(bookmarkCount, 'bookmarked service', 'bookmarked services')}`,
      `Progress for ${pluraliseCount(consoleCount, 'console', 'consoles')}, ${pluraliseCount(serviceCount, 'service', 'services')} and ${pluraliseCount(scenarioCount, 'completed scenario', 'completed scenarios')}`,
      'Preferences for region, motion, density and evaluation behaviour',
    ],
    [bookmarkCount, consoleCount, savedCount, scenarioCount, serviceCount],
  );

  const confirmReset = (): void => {
    resetAll();
    setResetOpen(false);
    announce('All local data deleted. The studio is back to its defaults.');
  };

  return (
    <section aria-labelledby="preferences-heading" id="preferences">
      <SectionHeader
        id="preferences-heading"
        title="Preferences"
        description="These settings are stored in this browser and applied immediately."
        level={2}
      />

      <div className="mt-6 space-y-6">
        <Select
          id="preference-region"
          label="Region"
          hint="The region every guide, simulator and altitude reading uses."
          options={REGION_OPTIONS}
          value={preferences.region}
          onChange={(event) => {
            const next = AWS_REGIONS.find((region) => region.code === event.target.value);
            if (next) setPreferences({ region: next.code });
          }}
        />

        <div>
          <SegmentedControl
            name="preference-motion"
            label="Motion"
            value={preferences.motion}
            options={[...MOTION_OPTIONS]}
            onValueChange={(next) => {
              if (isMotion(next)) setPreferences({ motion: next });
            }}
          />
          <p className="mt-2 text-[12px] leading-relaxed text-[var(--text-muted)]">
            System follows your operating system setting. Reduced stops the cloud drift and every
            reveal.
          </p>
        </div>

        <div>
          <SegmentedControl
            name="preference-density"
            label="Density"
            value={preferences.density}
            options={[...DENSITY_OPTIONS]}
            onValueChange={(next) => {
              if (isDensity(next)) setPreferences({ density: next });
            }}
          />
          <p className="mt-2 text-[12px] leading-relaxed text-[var(--text-muted)]">
            Compact tightens list rows and panel padding, which fits more on a laptop screen.
          </p>
        </div>

        <Switch
          checked={preferences.showEvaluationOnOpen}
          onCheckedChange={(next) => setPreferences({ showEvaluationOnOpen: next })}
          label="Show evaluation on open"
          description="The findings rail is open when a console loads instead of collapsed."
        />
      </div>

      <div className="mt-10 border-t border-[var(--line)] pt-6">
        <p className="text-[13.5px] text-[var(--text-primary)]">Reset all local data</p>
        <p className="mt-1 max-w-[52ch] text-[12.5px] leading-relaxed text-[var(--text-muted)]">
          Deletes everything this browser stored for the studio and restores the defaults. Nothing
          was ever sent anywhere, so there is no other copy to restore from.
        </p>
        <Button
          className="mt-4"
          variant="danger"
          size="sm"
          onClick={() => setResetOpen(true)}
        >
          Reset all local data
        </Button>

        <Callout className="mt-6" variant="info" title="What is stored">
          {pluraliseCount(savedCount, 'saved simulation', 'saved simulations')},{' '}
          {pluraliseCount(bookmarkCount, 'bookmark', 'bookmarks')} and{' '}
          {pluraliseCount(consoleCount, 'console visit', 'console visits')}. No account, no
          credentials and no personal data.
        </Callout>
      </div>

      <Dialog
        open={resetOpen}
        onOpenChange={setResetOpen}
        title="Reset all local data"
        description="This deletes every record the studio keeps in this browser."
        size="md"
        footer={
          <>
            <Button variant="secondary" onClick={() => setResetOpen(false)}>
              Keep my data
            </Button>
            <Button variant="danger" onClick={confirmReset}>
              Delete everything
            </Button>
          </>
        }
      >
        <ul className="list-disc space-y-2 pl-5 text-[13.5px] leading-relaxed text-[var(--text-secondary)]">
          {deletedSummary.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
        <p className="mt-4 text-[13px] leading-relaxed text-[var(--text-muted)]">
          This cannot be undone. There is no account and no server copy, so once it is gone the
          configurations cannot be recovered.
        </p>
      </Dialog>
    </section>
  );
}
