import { useCallback, useEffect, useMemo, useRef } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowRight, SearchX } from 'lucide-react';
import { Button, EmptyState, Select, StatusDot } from '@design';
import { AltitudeStrip } from '@components/atmosphere';
import { getSimulator } from '@modules/labs/simulators/registry';
import { useWorkspace } from '@modules/workspace/store';
import { announce } from '@lib/dom';
import { formatCount, formatDate, pluralise } from '@lib/format';
import { DEFAULT_PASS_MARK } from './engine';
import {
  AREA_DESCRIPTION,
  AREA_LABEL,
  DIFFICULTY_LABEL,
  SCENARIOS,
  SCENARIO_AREAS,
  SCENARIO_DIFFICULTIES,
  isScenarioArea,
  isScenarioDifficulty,
} from './data';
import type { ScenarioArea, ScenarioDefinition, ScenarioDifficulty } from './engine';

type Scenario = ScenarioDefinition<Record<string, unknown>>;

/**
 * The scenario ledger.
 *
 * Deliberately not the lab index: this page leads with the symptom, because that
 * is the thing you recognise from standup, and puts the attempt history in its
 * own column so twelve rows read as a case list rather than a catalogue. The
 * filters live in the address bar, so a filtered ledger can be sent to someone
 * else or survive a reload.
 */
export default function ScenariosPage(): React.JSX.Element {
  const [searchParams, setSearchParams] = useSearchParams();
  const completed = useWorkspace((state) => state.progress.scenariosCompleted);

  const areaParam = searchParams.get('area');
  const difficultyParam = searchParams.get('difficulty');
  const area: ScenarioArea | null = isScenarioArea(areaParam) ? areaParam : null;
  const difficulty: ScenarioDifficulty | null = isScenarioDifficulty(difficultyParam)
    ? difficultyParam
    : null;

  const updateParams = useCallback(
    (patch: { readonly area?: ScenarioArea | null; readonly difficulty?: ScenarioDifficulty | null }) => {
      const next = new URLSearchParams(searchParams);
      if (patch.area !== undefined) {
        if (patch.area !== null) next.set('area', patch.area);
        else next.delete('area');
      }
      if (patch.difficulty !== undefined) {
        if (patch.difficulty !== null) next.set('difficulty', patch.difficulty);
        else next.delete('difficulty');
      }
      setSearchParams(next, { replace: true });
    },
    [searchParams, setSearchParams],
  );

  const filtered = useMemo(
    () =>
      SCENARIOS.filter(
        (scenario) =>
          (area === null || scenario.area === area) &&
          (difficulty === null || scenario.difficulty === difficulty),
      ),
    [area, difficulty],
  );

  const attempted = SCENARIOS.filter((scenario) => completed[scenario.id] !== undefined).length;
  const hasFilters = area !== null || difficulty !== null;

  const summary = hasFilters
    ? `${pluralise(filtered.length, 'scenario')} shown`
    : `${pluralise(SCENARIOS.length, 'scenario')}, ${formatCount(attempted)} attempted`;

  // Announce the count once it changes, never on first paint: the route
  // announcer already reports the page itself.
  const lastAnnouncement = useRef<string | null>(null);
  useEffect(() => {
    const message = hasFilters ? `${summary}. Filters applied.` : `All ${summary}`;
    if (lastAnnouncement.current === null) {
      lastAnnouncement.current = message;
      return;
    }
    if (lastAnnouncement.current === message) return;
    lastAnnouncement.current = message;
    announce(message);
  }, [hasFilters, summary]);

  const clearFilters = (): void => updateParams({ area: null, difficulty: null });

  return (
    <div className="mx-auto max-w-[var(--shell-max)] px-[var(--shell-gutter)] pt-12 pb-24">
      <header className="max-w-[68rem]">
        <AltitudeStrip region="us-east-1" tail={`${formatCount(SCENARIOS.length)} scenarios`} emphasis />

        <h1 className="mt-6 font-[family-name:var(--font-display)] text-[clamp(2.4rem,5vw,4.2rem)] leading-[0.94] tracking-[-0.02em] text-[var(--text-primary)]">
          An account that is already in trouble
          <span className="block text-[var(--text-muted)]">and the checks that say you fixed it.</span>
        </h1>

        <p className="mt-6 max-w-[62ch] text-[15px] leading-relaxed text-[var(--text-secondary)]">
          Each case opens a console in a specific broken state. You change it, the checks re-run against
          the simulator's own report, and every failure names the component that made the decision. The
          guardrails are the ways people usually solve the wrong problem.
        </p>
      </header>

      <div className="mt-10 flex flex-wrap items-end justify-between gap-4 border-t border-[var(--line)] pt-6">
        <div className="flex flex-wrap items-end gap-4">
          <div className="w-[15rem]">
            <Select
              id="scenario-area"
              label="Area"
              inputSize="sm"
              value={area ?? ''}
              onChange={(event) => {
                const value = event.target.value;
                updateParams({ area: isScenarioArea(value) ? value : null });
              }}
              options={[
                { value: '', label: 'Every area' },
                ...SCENARIO_AREAS.map((entry) => ({ value: entry, label: AREA_LABEL[entry] })),
              ]}
            />
          </div>
          <div className="w-[13rem]">
            <Select
              id="scenario-difficulty"
              label="Difficulty"
              inputSize="sm"
              value={difficulty ?? ''}
              onChange={(event) => {
                const value = event.target.value;
                updateParams({ difficulty: isScenarioDifficulty(value) ? value : null });
              }}
              options={[
                { value: '', label: 'Any difficulty' },
                ...SCENARIO_DIFFICULTIES.map((entry) => ({
                  value: entry,
                  label: DIFFICULTY_LABEL[entry],
                })),
              ]}
            />
          </div>
        </div>

        <div className="flex items-center gap-3 pb-1">
          <p className="font-[family-name:var(--font-mono)] text-[11px] text-[var(--text-muted)]">
            {summary}
          </p>
          {/* When nothing matches, the empty state below carries the clearing
              action; two buttons with one intent on the same screen is noise. */}
          {hasFilters && filtered.length > 0 ? (
            <Button variant="ghost" size="sm" onClick={clearFilters}>
              Clear filters
            </Button>
          ) : null}
        </div>
      </div>

      {area ? (
        <p className="mt-4 max-w-[70ch] font-[family-name:var(--font-mono)] text-[11px] text-[var(--text-faint)]">
          {AREA_LABEL[area]}. {AREA_DESCRIPTION[area]}
        </p>
      ) : null}

      <section aria-label="Scenarios" className="mt-8">
        <div className="hidden grid-cols-[3rem_minmax(0,1fr)_11rem] gap-6 border-b border-[var(--line)] pb-3 font-[family-name:var(--font-mono)] text-[11px] text-[var(--text-faint)] md:grid">
          <span>Case</span>
          <span>Symptom</span>
          <span className="text-right">Best attempt</span>
        </div>

        {filtered.length === 0 ? (
          <div className="pt-8">
            <EmptyState
              icon={<SearchX aria-hidden="true" size={18} strokeWidth={1.5} />}
              title={
                area && difficulty
                  ? `No ${DIFFICULTY_LABEL[difficulty].toLowerCase()} scenario in ${AREA_LABEL[area]}`
                  : area
                    ? `No scenario in ${AREA_LABEL[area]} yet`
                    : `No ${difficulty ? DIFFICULTY_LABEL[difficulty].toLowerCase() : 'authored'} scenario yet`
              }
              body="Twelve cases exist, and each one belongs to both an area and a difficulty. Clearing one filter shows the neighbours."
              actions={
                <Button variant="secondary" onClick={clearFilters}>
                  Clear filters
                </Button>
              }
            />
          </div>
        ) : (
          <ul aria-label="Scenario cases" className="border-t border-[var(--line)] md:border-t-0">
            {filtered.map((scenario) => (
              <ScenarioRow
                key={scenario.id}
                scenario={scenario}
                index={SCENARIOS.indexOf(scenario) + 1}
                attempt={completed[scenario.id]}
              />
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

interface ScenarioRowProps {
  readonly scenario: Scenario;
  readonly index: number;
  readonly attempt: { readonly completedAt: string; readonly score: number } | undefined;
}

/**
 * One case. The symptom is the largest text in the row; the title is the quiet
 * label above it. Colour never carries the attempt result on its own: the score
 * and the word "Passed" or "Below the mark" are both present.
 */
function ScenarioRow({ scenario, index, attempt }: ScenarioRowProps): React.JSX.Element {
  const simulator = getSimulator(scenario.simulatorId);
  const passMark = scenario.passMark ?? DEFAULT_PASS_MARK;
  const passed = attempt !== undefined && attempt.score >= passMark;

  return (
    <li data-reveal-item className="border-b border-[var(--line)]">
      <Link
        to={`/scenarios/${scenario.id}`}
        className="group grid grid-cols-[2.5rem_minmax(0,1fr)] items-start gap-x-4 gap-y-3 py-6 transition-colors duration-[120ms] ease-[var(--ease-storm)] hover:bg-[var(--surface-raised)] md:grid-cols-[3rem_minmax(0,1fr)_11rem] md:gap-x-6"
      >
        <span className="pt-1 font-[family-name:var(--font-mono)] text-[11px] text-[var(--text-faint)] tnum">
          {String(index).padStart(2, '0')}
        </span>

        <span className="min-w-0">
          <span className="flex flex-wrap items-baseline gap-x-3 gap-y-1 font-[family-name:var(--font-mono)] text-[11px] text-[var(--text-faint)]">
            <span>{simulator?.shortTitle ?? scenario.simulatorId}</span>
            <span aria-hidden="true">·</span>
            <span>{AREA_LABEL[scenario.area]}</span>
            <span aria-hidden="true">·</span>
            <span>{DIFFICULTY_LABEL[scenario.difficulty]}</span>
            <span aria-hidden="true">·</span>
            <span className="tnum">{scenario.estimatedMinutes} min</span>
          </span>

          <span className="mt-2 block text-[13px] font-medium text-[var(--text-secondary)]">
            {scenario.title}
          </span>

          <span className="mt-2 block max-w-[72ch] font-[family-name:var(--font-display)] text-[clamp(1.05rem,1.7vw,1.35rem)] leading-[1.3] text-[var(--text-primary)]">
            {scenario.brief}
          </span>

          <span className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11.5px] text-[var(--text-faint)]">
            <span>{pluralise(scenario.checks.length, 'check')}</span>
            <span aria-hidden="true">·</span>
            <span>{pluralise((scenario.guardrails ?? []).length, 'guardrail')}</span>
            <span aria-hidden="true">·</span>
            <span>{pluralise(scenario.objectives.length, 'objective')}</span>
          </span>
        </span>

        <span className="col-start-2 flex items-start justify-between gap-3 md:col-start-3 md:justify-end md:pt-1">
          {attempt ? (
            <span className="text-right">
              <span className="flex items-center justify-end gap-2">
                <StatusDot tone={passed ? 'good' : 'warn'} srLabel={passed ? 'Passed' : 'Below the pass mark'} />
                <span className="font-[family-name:var(--font-mono)] text-[13px] text-[var(--text-primary)] tnum">
                  {formatCount(attempt.score)} / 100
                </span>
              </span>
              <span className="mt-1 block text-[11.5px] text-[var(--text-muted)]">
                {passed ? 'Passed' : `Below the mark of ${passMark}`}
              </span>
              <span className="mt-1 block font-[family-name:var(--font-mono)] text-[10.5px] text-[var(--text-faint)]">
                {formatDate(attempt.completedAt)}
              </span>
            </span>
          ) : (
            <span className="text-right text-[11.5px] text-[var(--text-faint)]">
              Not attempted
            </span>
          )}

          <ArrowRight
            aria-hidden
            size={15}
            strokeWidth={1.5}
            className="mt-1 shrink-0 text-[var(--text-faint)] transition-colors duration-[120ms] group-hover:text-[var(--color-signal-300)]"
          />
        </span>
      </Link>
    </li>
  );
}
