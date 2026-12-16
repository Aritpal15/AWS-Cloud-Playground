import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, ArrowRight, CircleCheck, Lightbulb, RotateCcw, ShieldAlert } from 'lucide-react';
import {
  Button,
  Callout,
  Panel,
  ProgressMeter,
  ScrollArea,
  SectionHeader,
  StatusDot,
} from '@design';
import { AltitudeStrip } from '@components/atmosphere';
import { RouteFallback } from '@app/RouteFallback';
import { getSimulator } from '@modules/labs/simulators/registry';
import { useWorkspace } from '@modules/workspace/store';
import { announce } from '@lib/dom';
import { formatCount, pluralise } from '@lib/format';
import { useIsCompact } from '@lib/useMediaQuery';
import type { OperationRecord } from '@simulation/types';
import { evaluateScenario } from './engine';
import type { ScenarioDefinition, ScenarioEvaluation } from './engine';
import { AREA_LABEL, DIFFICULTY_LABEL, getScenario, nextScenario } from './data';

type Scenario = ScenarioDefinition<Record<string, unknown>>;

/**
 * The scenario runner.
 *
 * The workspace is the real simulator, mounted with the scenario's starting
 * state, so every rule the learner meets is the rule the console enforces. The
 * evaluation is debounced: a keystroke is never a scoring event, a settled
 * configuration is. Score changes are announced, and every check reads as text
 * ("Passed", "Not yet") so colour is never the only signal.
 */
export default function ScenarioRunPage(): React.JSX.Element {
  const { scenarioId } = useParams<{ scenarioId: string }>();
  const scenario = getScenario(scenarioId ?? '');

  if (!scenario) {
    return <UnknownScenario scenarioId={scenarioId ?? ''} />;
  }

  // The key remounts the runner when the address changes, so a new scenario
  // always starts from its own createState() and no stale edit survives.
  return <ScenarioRunner key={scenario.id} scenario={scenario} />;
}

const DEBOUNCE_MS = 420;

function ScenarioRunner({ scenario }: { readonly scenario: Scenario }): React.JSX.Element {
  const simulator = getSimulator(scenario.simulatorId);
  const isCompact = useIsCompact();
  // The action is read at call time rather than selected off the store: a
  // selected method loses its `this` binding, and the action identity never
  // changes anyway.
  const bestAttempt = useWorkspace((state) => state.progress.scenariosCompleted[scenario.id]);
  const density = useWorkspace((state) => state.preferences.density);

  const [state, setState] = useState<Record<string, unknown>>(() => scenario.createState());
  const [scored, setScored] = useState<Record<string, unknown>>(state);
  const [operations, setOperations] = useState<readonly OperationRecord[]>([]);
  const [hintsShown, setHintsShown] = useState(0);
  const [result, setResult] = useState<{ readonly score: number; readonly passed: boolean } | null>(
    null,
  );

  // Debounce, so a slider drag or a text field costs one evaluation, not forty.
  useEffect(() => {
    if (state === scored) return;
    const timer = setTimeout(() => setScored(state), DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [state, scored]);

  const evaluation = useMemo(() => evaluateScenario(scenario, scored), [scenario, scored]);
  const pending = state !== scored;

  // Announce the score when it moves, never on first paint.
  const announcedScore = useRef<number | null>(null);
  useEffect(() => {
    if (announcedScore.current === null) {
      announcedScore.current = evaluation.score;
      return;
    }
    if (announcedScore.current === evaluation.score) return;
    announcedScore.current = evaluation.score;
    announce(
      `Score ${evaluation.score} out of 100. ${passedCount(evaluation)} of ${pluralise(
        evaluation.checks.length,
        'check',
      )} pass.`,
    );
  }, [evaluation]);

  const onOperation = useCallback((record: Omit<OperationRecord, 'id' | 'at'>) => {
    setOperations((current) =>
      [{ ...record, id: `${current.length}-${record.label}`, at: new Date().toISOString() }, ...current].slice(
        0,
        40,
      ),
    );
  }, []);

  const checkNow = (): void => {
    setScored(state);
    const next = evaluateScenario(scenario, state);
    announce(
      next.passed
        ? `Checked. Score ${next.score}. Every check passes.`
        : `Checked. Score ${next.score}. ${pluralise(
            next.checks.length - passedCount(next),
            'check',
          )} still ${next.checks.length - passedCount(next) === 1 ? 'needs' : 'need'} work.`,
    );
  };

  const finish = (): void => {
    useWorkspace.getState().recordScenarioResult(scenario.id, evaluation.score);
    setResult({ score: evaluation.score, passed: evaluation.passed });
    announce(
      `Result recorded. Score ${evaluation.score} out of 100. ${
        evaluation.passed ? 'The scenario is passed.' : 'The pass mark is not reached yet.'
      }`,
    );
  };

  const reset = (): void => {
    const fresh = scenario.createState();
    setState(fresh);
    setScored(fresh);
    setOperations([]);
    setHintsShown(0);
    setResult(null);
    announce('Scenario reset to its starting state.');
  };

  const Workspace = simulator?.Workspace ?? null;
  const guardrailViolations = evaluation.guardrailViolations;
  const passed = evaluation.passed;

  return (
    <div className="mx-auto max-w-[var(--shell-max)] px-[var(--shell-gutter)] pt-8 pb-20">
      <header className="border-b border-[var(--line)] pb-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Link
            to="/scenarios"
            className="inline-flex items-center gap-1.5 text-[12px] text-[var(--text-muted)] transition-colors duration-[120ms] hover:text-[var(--text-primary)]"
          >
            <ArrowLeft aria-hidden size={13} strokeWidth={1.5} />
            Scenario ledger
          </Link>
          <AltitudeStrip
            region="us-east-1"
            tail={`${AREA_LABEL[scenario.area]} · ${DIFFICULTY_LABEL[scenario.difficulty]} · ${scenario.estimatedMinutes} min`}
          />
        </div>

        <h1 className="mt-4 max-w-[34ch] font-[family-name:var(--font-display)] text-[clamp(1.8rem,3.4vw,2.8rem)] leading-[1.02] tracking-[-0.01em] text-[var(--text-primary)]">
          {scenario.title}
        </h1>

        <div className="mt-3 flex flex-wrap items-center gap-3">
          <p className="font-[family-name:var(--font-mono)] text-[11px] text-[var(--text-faint)]">
            {simulator?.title ?? scenario.simulatorId} · {scenario.checks.length} checks · pass mark{' '}
            {evaluation.passMark}
          </p>
          <Button variant="ghost" size="sm" iconLeft={<RotateCcw aria-hidden size={13} strokeWidth={1.5} />} onClick={reset}>
            Reset
          </Button>
        </div>
      </header>

      <div className="mt-6 grid gap-8 lg:grid-cols-[minmax(0,1fr)_22rem] lg:items-start lg:gap-10">
        <div className="min-w-0">
          <section data-reveal-item aria-labelledby="scenario-brief">
            <SectionHeader
              id="scenario-brief"
              level={2}
              title="What is happening"
              meta={pluralise(scenario.objectives.length, 'objective')}
            />
            <p className="mt-4 max-w-[76ch] text-[14.5px] leading-relaxed text-[var(--text-secondary)]">
              {scenario.brief}
            </p>

            <div className="mt-6 grid gap-6 sm:grid-cols-2">
              <div>
                <h3 className="font-[family-name:var(--font-mono)] text-[11px] text-[var(--text-faint)]">
                  What good looks like
                </h3>
                <ul className="mt-3 space-y-2.5">
                  {scenario.objectives.map((objective) => (
                    <li key={objective} className="flex gap-2.5 text-[13px] leading-relaxed text-[var(--text-secondary)]">
                      <CircleCheck aria-hidden size={14} strokeWidth={1.5} className="mt-0.5 shrink-0 text-[var(--text-faint)]" />
                      <span>{objective}</span>
                    </li>
                  ))}
                </ul>
              </div>

              {(scenario.guardrails ?? []).length > 0 ? (
                <div>
                  <h3 className="font-[family-name:var(--font-mono)] text-[11px] text-[var(--text-faint)]">
                    What must not break
                  </h3>
                  <ul className="mt-3 space-y-2.5">
                    {(scenario.guardrails ?? []).map((guardrail) => (
                      <li key={guardrail.id} className="flex gap-2.5">
                        <ShieldAlert aria-hidden size={14} strokeWidth={1.5} className="mt-0.5 shrink-0 text-[var(--color-warn-400)]" />
                        <span>
                          <span className="block text-[13px] leading-relaxed text-[var(--text-secondary)]">
                            {guardrail.label}
                          </span>
                          <span className="mt-0.5 block text-[12px] leading-relaxed text-[var(--text-faint)]">
                            {guardrail.explanation}
                          </span>
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
            </div>
          </section>

          <section aria-labelledby="scenario-console" className="mt-10">
            <SectionHeader id="scenario-console" level={2} title="The console" description={simulator?.tagline} />
            <div className="mt-4">
              {Workspace && simulator ? (
                <Suspense fallback={<RouteFallback />}>
                  <Workspace
                    state={state}
                    onChange={setState}
                    onOperation={onOperation}
                    isCompact={isCompact}
                  />
                </Suspense>
              ) : (
                <Callout variant="warning" title="This console is not available in this build">
                  The {scenario.simulatorId} simulator is not registered, so the scenario cannot be
                  operated. The brief, the checks and the evaluation still explain what the fix is.
                </Callout>
              )}
            </div>

            {operations.length > 0 ? (
              <div className="mt-6">
                <h3 className="font-[family-name:var(--font-mono)] text-[11px] text-[var(--text-faint)]">
                  What you changed
                </h3>
                <ol className="mt-2 max-h-40 overflow-y-auto border-t border-[var(--line)]">
                  {operations.slice(0, 8).map((operation) => (
                    <li
                      key={operation.id}
                      className="flex items-baseline justify-between gap-3 border-b border-[var(--line-quiet)] py-1.5"
                    >
                      <span className="text-[12px] text-[var(--text-muted)]">{operation.label}</span>
                      <span className="shrink-0 font-[family-name:var(--font-mono)] text-[10.5px] text-[var(--text-faint)]">
                        {operation.status}
                      </span>
                    </li>
                  ))}
                </ol>
              </div>
            ) : null}
          </section>
        </div>

        {/* Seated below the fixed 56px top bar, and capped to the viewport so a
            tall report (checks + hints + actions) scrolls instead of hiding its
            own controls under the fold. */}
        <aside
          className="lg:sticky lg:top-20 lg:max-h-[calc(100dvh-6.5rem)] lg:overflow-y-auto"
          aria-label="Live evaluation"
        >
          {result ? (
            <ResultPanel
              scenario={scenario}
              evaluation={evaluation}
              result={result}
              onKeepWorking={() => setResult(null)}
            />
          ) : (
            <Panel
              as="div"
              tone="raised"
              padding="md"
              radius="xl"
              className={density === 'compact' ? 'space-y-5' : 'space-y-6'}
            >
              <div>
                <div className="flex items-baseline justify-between gap-3">
                  <h2 className="font-[family-name:var(--font-display)] text-[1.05rem] text-[var(--text-primary)]">
                    Live evaluation
                  </h2>
                  <StatusDot
                    tone={passed ? 'good' : guardrailViolations.length > 0 ? 'deny' : 'warn'}
                    label={passed ? 'Passed' : 'Not passed'}
                  />
                </div>

                <div className="mt-4">
                  <ProgressMeter
                    label="Score"
                    value={evaluation.score}
                    max={100}
                    valueLabel={`${evaluation.score} / 100`}
                    tone={passed ? 'good' : guardrailViolations.length > 0 ? 'deny' : 'warn'}
                    hint={`Pass mark ${evaluation.passMark}. ${passedCount(evaluation)} of ${evaluation.checks.length} checks pass.`}
                  />
                </div>

                <p className="mt-3 text-[12.5px] leading-relaxed text-[var(--text-muted)]">
                  {evaluation.summary}
                </p>
                {pending ? (
                  <p className="mt-2 font-[family-name:var(--font-mono)] text-[10.5px] text-[var(--text-faint)]">
                    Re-evaluating your latest change
                  </p>
                ) : null}
                {bestAttempt ? (
                  <p className="mt-2 font-[family-name:var(--font-mono)] text-[10.5px] text-[var(--text-faint)]">
                    Best recorded: {formatCount(bestAttempt.score)}
                  </p>
                ) : null}
              </div>

              {guardrailViolations.length > 0 ? (
                <Callout variant="deny" title={guardrailViolations.length === 1 ? 'A guardrail is broken' : 'Guardrails are broken'}>
                  <ul className="space-y-2">
                    {guardrailViolations.map((violation) => (
                      <li key={violation} className="text-[12.5px] leading-relaxed">
                        {violation}
                      </li>
                    ))}
                  </ul>
                </Callout>
              ) : null}

              <div>
                <h3 className="font-[family-name:var(--font-mono)] text-[11px] text-[var(--text-faint)]">
                  Checks
                </h3>
                <ScrollArea maxHeight="24rem" label="Scenario checks">
                  <ul className="mt-2 divide-y divide-[var(--line-quiet)]">
                    {evaluation.checks.map((check) => (
                      <li key={check.id} className="py-2.5">
                        <div className="flex items-start justify-between gap-3">
                          <span className="flex items-start gap-2">
                            <StatusDot
                              tone={check.error ? 'deny' : check.passed ? 'good' : 'warn'}
                              srLabel={check.passed ? 'Passed' : 'Not yet'}
                              className="mt-1.5"
                            />
                            <span className="text-[12.5px] leading-relaxed text-[var(--text-secondary)]">
                              {check.label}
                            </span>
                          </span>
                          <span
                            className={
                              check.passed
                                ? 'shrink-0 font-[family-name:var(--font-mono)] text-[10.5px] text-[var(--color-allow-300)]'
                                : 'shrink-0 font-[family-name:var(--font-mono)] text-[10.5px] text-[var(--text-faint)]'
                            }
                          >
                            {check.error ? 'Unreadable' : check.passed ? 'Passed' : 'Not yet'}
                          </span>
                        </div>
                        <p className="mt-1.5 pl-5 text-[11.5px] leading-relaxed text-[var(--text-faint)]">
                          {check.error ? `This check could not be evaluated: ${check.error}` : check.passed ? check.affirmation : check.explanation}
                        </p>
                      </li>
                    ))}
                  </ul>
                </ScrollArea>
              </div>

              <div>
                <h3 className="font-[family-name:var(--font-mono)] text-[11px] text-[var(--text-faint)]">
                  Hints
                </h3>
                {hintsShown > 0 ? (
                  <ol className="mt-2 space-y-2">
                    {scenario.hints.slice(0, hintsShown).map((hint, index) => (
                      <li
                        key={hint}
                        className="border-l-2 border-[var(--color-signal-700)] pl-3 text-[12px] leading-relaxed text-[var(--text-muted)]"
                      >
                        <span className="mr-2 font-[family-name:var(--font-mono)] text-[10.5px] text-[var(--text-faint)]">
                          {index + 1}
                        </span>
                        {hint}
                      </li>
                    ))}
                  </ol>
                ) : null}
                <div className="mt-3 flex items-center gap-2">
                  <Button
                    variant="ghost"
                    size="sm"
                    iconLeft={<Lightbulb aria-hidden size={13} strokeWidth={1.5} />}
                    disabled={hintsShown >= scenario.hints.length}
                    onClick={() => {
                      const next = Math.min(hintsShown + 1, scenario.hints.length);
                      setHintsShown(next);
                      announce(`Hint ${next} of ${scenario.hints.length} shown.`);
                    }}
                  >
                    {hintsShown === 0 ? 'Show a hint' : 'Show another hint'}
                  </Button>
                  <span className="font-[family-name:var(--font-mono)] text-[10.5px] text-[var(--text-faint)]">
                    {hintsShown} of {scenario.hints.length}
                  </span>
                </div>
              </div>

              <div className="flex flex-col gap-2">
                <Button variant="primary" fullWidth onClick={checkNow}>
                  Check my work
                </Button>
                <Button variant="secondary" fullWidth onClick={finish}>
                  Finish and record {evaluation.score}
                </Button>
              </div>
            </Panel>
          )}
        </aside>
      </div>
    </div>
  );
}

function passedCount(evaluation: ScenarioEvaluation): number {
  return evaluation.checks.filter((check) => check.passed).length;
}

interface ResultPanelProps {
  readonly scenario: Scenario;
  readonly evaluation: ScenarioEvaluation;
  readonly result: { readonly score: number; readonly passed: boolean };
  readonly onKeepWorking: () => void;
}

/**
 * What was recorded, what was right, what was not, and where to go next.
 *
 * The score is the number the ledger keeps; the lists are the part worth
 * reading, so a failed run still ends with the mechanism it was testing.
 */
function ResultPanel({ scenario, evaluation, result, onKeepWorking }: ResultPanelProps): React.JSX.Element {
  const simulator = getSimulator(scenario.simulatorId);
  const next = nextScenario(scenario.id);
  const right = evaluation.checks.filter((check) => check.passed);
  const notYet = evaluation.checks.filter((check) => !check.passed);

  return (
    <Panel tone="raised" padding="md" radius="xl" className="space-y-5">
      <div>
        <p className="font-[family-name:var(--font-mono)] text-[11px] text-[var(--text-faint)]">
          Recorded
        </p>
        <div className="mt-2 flex items-baseline gap-3">
          <span className="font-[family-name:var(--font-display)] text-[2.4rem] leading-none text-[var(--text-primary)] tnum">
            {result.score}
          </span>
          <span className="text-[12px] text-[var(--text-muted)]">
            / 100, pass mark {evaluation.passMark}
          </span>
        </div>
        <p className="mt-2 flex items-center gap-2 text-[12.5px] text-[var(--text-secondary)]">
          <StatusDot tone={result.passed ? 'good' : 'warn'} srLabel={result.passed ? 'Passed' : 'Not passed'} />
          {result.passed
            ? 'Every check passes and the guardrails held.'
            : 'Saved as your best attempt. The checks below say what is left.'}
        </p>
      </div>

      {right.length > 0 ? (
        <div>
          <h3 className="font-[family-name:var(--font-mono)] text-[11px] text-[var(--text-faint)]">
            What was right
          </h3>
          <ul className="mt-2 space-y-2">
            {right.map((check) => (
              <li key={check.id} className="text-[12px] leading-relaxed text-[var(--text-muted)]">
                {check.affirmation}
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {notYet.length > 0 ? (
        <div>
          <h3 className="font-[family-name:var(--font-mono)] text-[11px] text-[var(--text-faint)]">
            What was not
          </h3>
          <ul className="mt-2 space-y-2">
            {notYet.map((check) => (
              <li key={check.id} className="text-[12px] leading-relaxed text-[var(--text-faint)]">
                <span className="text-[var(--text-secondary)]">{check.label}. </span>
                {check.explanation}
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      <div className="flex flex-col gap-2 border-t border-[var(--line)] pt-4">
        <Button variant="primary" fullWidth onClick={onKeepWorking}>
          Keep working
        </Button>
        {next ? (
          <Link
            to={`/scenarios/${next.id}`}
            className="inline-flex items-center justify-between gap-2 rounded-[var(--radius-md)] border border-[var(--line)] px-3 py-2 text-[12.5px] text-[var(--text-secondary)] transition-colors duration-[120ms] hover:bg-[var(--surface-control)]"
          >
            Next: {next.title}
            <ArrowRight aria-hidden size={13} strokeWidth={1.5} />
          </Link>
        ) : null}
        {simulator ? (
          <Link
            to={`/labs/${simulator.id}`}
            className="inline-flex items-center justify-between gap-2 rounded-[var(--radius-md)] border border-[var(--line)] px-3 py-2 text-[12.5px] text-[var(--text-secondary)] transition-colors duration-[120ms] hover:bg-[var(--surface-control)]"
          >
            Open the {simulator.shortTitle} console
            <ArrowRight aria-hidden size={13} strokeWidth={1.5} />
          </Link>
        ) : null}
        {simulator ? (
          <Link
            to={`/library/${simulator.libraryServiceId}`}
            className="inline-flex items-center justify-between gap-2 rounded-[var(--radius-md)] border border-[var(--line)] px-3 py-2 text-[12.5px] text-[var(--text-secondary)] transition-colors duration-[120ms] hover:bg-[var(--surface-control)]"
          >
            Read the service entry
            <ArrowRight aria-hidden size={13} strokeWidth={1.5} />
          </Link>
        ) : null}
      </div>
    </Panel>
  );
}

function UnknownScenario({ scenarioId }: { readonly scenarioId: string }): React.JSX.Element {
  const navigate = useNavigate();

  return (
    <div className="mx-auto max-w-[var(--shell-max)] px-[var(--shell-gutter)] pt-16 pb-24">
      <p className="font-[family-name:var(--font-mono)] text-[11px] text-[var(--text-faint)]">
        scenarios · {scenarioId.length > 0 ? scenarioId : 'no id'}
      </p>
      <h1 className="mt-4 max-w-[26ch] font-[family-name:var(--font-display)] text-[clamp(2rem,4vw,3.2rem)] leading-[1] text-[var(--text-primary)]">
        This scenario is not in the ledger
      </h1>
      <p className="mt-5 max-w-[56ch] text-[14px] leading-relaxed text-[var(--text-secondary)]">
        Twelve scenarios ship with this build, and none of them uses that id. A saved link from an
        older build can land here. The ledger lists every case with its area, difficulty and best
        attempt.
      </p>
      <div className="mt-8 flex flex-wrap gap-3">
        <Button
          variant="primary"
          iconRight={<ArrowRight aria-hidden size={13} strokeWidth={1.7} />}
          onClick={() => navigate('/scenarios')}
        >
          Open the scenario ledger
        </Button>
        <Button variant="secondary" onClick={() => navigate('/labs')}>
          Browse the cloud labs
        </Button>
      </div>
    </div>
  );
}
