import { Suspense, useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { ArrowLeft, Redo2, Save, Undo2 } from 'lucide-react';
import { getSimulator } from './simulators/registry';
import { useWorkspace } from '@modules/workspace/store';
import { RouteFallback } from '@app/RouteFallback';
import { NotFoundPage } from '@app/NotFoundPage';
import { announce } from '@lib/dom';
import { useIsCompact } from '@lib/useMediaQuery';
import { createId } from '@lib/ids';
import { formatCount } from '@lib/format';
import type { OperationRecord, SimulatorDefinition } from '@simulation/types';

const HISTORY_LIMIT = 60;

interface HistoryState {
  readonly past: readonly unknown[];
  readonly present: unknown;
  readonly future: readonly unknown[];
}

/**
 * The lab shell.
 *
 * Owns everything identical for all six simulators — history, persistence, the
 * operation log, the header — so each simulator only describes its own resources
 * and rules. That is why adding a simulator does not touch this file.
 *
 * The workspace body is keyed by simulator id: switching console remounts it with
 * a fresh state instead of resetting through an effect, which keeps the first
 * paint correct and avoids a cascading render on every navigation.
 */
export default function LabWorkspacePage(): React.JSX.Element {
  const { simulatorId } = useParams<{ simulatorId: string }>();
  const definition = getSimulator(simulatorId ?? '');

  if (!simulatorId) return <RouteFallback />;
  if (!definition) return <NotFoundPage />;

  return <LabWorkspace key={definition.id} definition={definition} />;
}

function LabWorkspace({
  definition,
}: {
  readonly definition: SimulatorDefinition<unknown>;
}): React.JSX.Element {
  const [searchParams] = useSearchParams();
  const isCompact = useIsCompact();
  const storageWarning = useWorkspace((state) => state.storageWarning);

  /**
   * Initial state comes from the deep-link save when one is present, otherwise
   * from the simulator's own seeded configuration. Restoring during the first
   * render (not in an effect) means the first paint already shows the saved
   * design, and nothing has to be reset afterwards.
   *
   * `boot` is computed once by a lazy initialiser; the two states below only read
   * it, so no state is set while rendering.
   */
  const [boot] = useState(() => {
    const saveId = searchParams.get('save');
    const fresh: HistoryState = { past: [], present: definition.createState(), future: [] };
    if (!saveId) return { history: fresh, note: null as string | null };

    const saved = useWorkspace.getState().readSimulation(saveId);
    if (!saved || saved.simulatorId !== definition.id) return { history: fresh, note: null };

    const restored = definition.migrate(saved.state, saved.schemaVersion);
    if (!restored) {
      return {
        history: fresh,
        note: 'That saved configuration could not be read, so a fresh one was started',
      };
    }
    return { history: { past: [], present: restored, future: [] }, note: `Restored ${saved.name}` };
  });
  const [history, setHistory] = useState<HistoryState>(boot.history);
  const [restoreNote] = useState<string | null>(boot.note);

  const [operations, setOperations] = useState<readonly OperationRecord[]>([]);
  const [saveOpen, setSaveOpen] = useState(false);
  const [activityOpen, setActivityOpen] = useState(false);
  const [saveName, setSaveName] = useState('');
  const [saveError, setSaveError] = useState<string | null>(null);
  const saveDialogRef = useRef<HTMLDialogElement>(null);
  const activityDialogRef = useRef<HTMLDialogElement>(null);

  const result = useMemo(() => definition.evaluate(history.present), [definition, history.present]);

  // Record the visit and announce a restore, once per mounted console.
  useEffect(() => {
    useWorkspace.getState().recordSimulatorOpen(definition.id);
  }, [definition.id]);

  useEffect(() => {
    if (restoreNote) announce(restoreNote);
  }, [restoreNote]);

  const applyChange = useCallback((next: unknown) => {
    setHistory((current) => {
      if (Object.is(current.present, next)) return current;
      const past = [...current.past, current.present].slice(-HISTORY_LIMIT);
      return { past, present: next, future: [] };
    });
  }, []);

  const appendOperation = useCallback((record: Omit<OperationRecord, 'id' | 'at'>) => {
    setOperations((current) =>
      [{ ...record, id: createId('op'), at: new Date().toISOString() }, ...current].slice(0, 100),
    );
  }, []);

  const undo = useCallback(() => {
    setHistory((current) => {
      const previous = current.past.at(-1);
      if (previous === undefined) return current;
      return {
        past: current.past.slice(0, -1),
        present: previous,
        future: [current.present, ...current.future],
      };
    });
    announce('Undone');
  }, []);

  const redo = useCallback(() => {
    setHistory((current) => {
      const next = current.future.at(0);
      if (next === undefined) return current;
      return {
        past: [...current.past, current.present],
        present: next,
        future: current.future.slice(1),
      };
    });
    announce('Redone');
  }, []);

  const openSaveDialog = useCallback(() => {
    setSaveName(
      `${definition.shortTitle} — ${new Date().toLocaleDateString('en-US', {
        month: 'short',
        day: 'numeric',
      })}`,
    );
    setSaveError(null);
    setSaveOpen(true);
  }, [definition.shortTitle]);

  // ⌘/Ctrl+Z, ⇧Z, S. Registered on window so it works wherever focus sits.
  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (!event.metaKey && !event.ctrlKey) return;
      const key = event.key.toLowerCase();
      if (key === 'z') {
        event.preventDefault();
        if (event.shiftKey) redo();
        else undo();
      } else if (key === 's') {
        event.preventDefault();
        setIsSaving();
      }
    };
    const setIsSaving = (): void => openSaveDialog();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [openSaveDialog, redo, undo]);

  // <dialog> owns its own focus trap and top layer; we only drive its open state.
  useEffect(() => {
    const dialog = saveDialogRef.current;
    if (!dialog) return;
    if (saveOpen && !dialog.open) dialog.showModal();
    else if (!saveOpen && dialog.open) dialog.close();
  }, [saveOpen]);

  useEffect(() => {
    const dialog = activityDialogRef.current;
    if (!dialog) return;
    if (activityOpen && !dialog.open) dialog.showModal();
    else if (!activityOpen && dialog.open) dialog.close();
  }, [activityOpen]);

  const handleSave = (): void => {
    const trimmed = saveName.trim();
    if (trimmed.length === 0) {
      setSaveError('Give the configuration a name');
      return;
    }
    const saved = useWorkspace.getState().saveSimulation({
      simulatorId: definition.id,
      name: trimmed,
      state: history.present,
      schemaVersion: definition.schemaVersion,
    });
    if (!saved) {
      setSaveError('Storage is full. Delete a saved simulation from My Workspace first.');
      return;
    }
    setSaveOpen(false);
    announce(`Saved as ${saved.name}`);
  };

  const Workspace = definition.Workspace;
  const criticalCount = result.findings.filter(
    (finding) => finding.severity === 'critical' || finding.severity === 'high',
  ).length;

  return (
    <div className="mx-auto max-w-[var(--shell-max)] px-[var(--shell-gutter)] pt-6 pb-16">
      <header className="flex flex-col gap-4 border-b border-[var(--line)] pb-4 sm:flex-row sm:flex-wrap sm:items-start">
        <div className="min-w-0 flex-1">
          <Link
            to="/labs"
            className="inline-flex items-center gap-1.5 text-[12px] text-[var(--text-muted)] transition-colors duration-[120ms] hover:text-[var(--text-primary)]"
          >
            <ArrowLeft aria-hidden size={13} strokeWidth={1.5} />
            Cloud Labs
          </Link>
          <h1 className="mt-2 font-[family-name:var(--font-display)] text-[clamp(1.5rem,2.6vw,2.1rem)] leading-none text-[var(--text-primary)]">
            {definition.title}
          </h1>
          <p className="mt-2 max-w-[70ch] text-[12.5px] leading-relaxed text-[var(--text-muted)]">
            {definition.tagline}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <p className="mr-2 hidden text-[11px] text-[var(--text-faint)] sm:block">
            {result.findings.length === 0
              ? 'No findings'
              : criticalCount > 0
                ? `${formatCount(criticalCount)} to address`
                : `${formatCount(result.findings.length)} notes`}
          </p>
          <button
            type="button"
            onClick={() => setActivityOpen(true)}
            disabled={operations.length === 0}
            className="inline-flex h-8 items-center gap-1.5 rounded-[var(--radius-md)] border border-[var(--line)] px-2.5 text-[12px] text-[var(--text-secondary)] transition-colors duration-[120ms] hover:bg-[var(--surface-control)] disabled:opacity-40"
          >
            Activity
            <span className="tnum text-[var(--text-faint)]">{operations.length}</span>
          </button>
          <button
            type="button"
            onClick={undo}
            disabled={history.past.length === 0}
            className="inline-flex h-8 w-8 items-center justify-center rounded-[var(--radius-md)] border border-[var(--line)] text-[var(--text-secondary)] transition-colors duration-[120ms] hover:bg-[var(--surface-control)] disabled:opacity-40"
            aria-label="Undo"
            title="Undo (Ctrl+Z)"
          >
            <Undo2 aria-hidden size={14} strokeWidth={1.5} />
          </button>
          <button
            type="button"
            onClick={redo}
            disabled={history.future.length === 0}
            className="inline-flex h-8 w-8 items-center justify-center rounded-[var(--radius-md)] border border-[var(--line)] text-[var(--text-secondary)] transition-colors duration-[120ms] hover:bg-[var(--surface-control)] disabled:opacity-40"
            aria-label="Redo"
            title="Redo (Ctrl+Shift+Z)"
          >
            <Redo2 aria-hidden size={14} strokeWidth={1.5} />
          </button>
          <button
            type="button"
            onClick={openSaveDialog}
            className="inline-flex h-8 items-center gap-1.5 rounded-[var(--radius-md)] bg-[var(--color-ink-0)] px-3 text-[12px] font-medium text-[var(--color-ink-950)] transition-colors duration-[120ms] hover:bg-[var(--color-ink-100)]"
          >
            <Save aria-hidden size={13} strokeWidth={1.7} />
            Save
          </button>
        </div>
      </header>

      {storageWarning ? (
        <p
          role="status"
          className="mt-3 border-l-2 border-[var(--color-warn-400)] pl-3 text-[12px] text-[var(--color-warn-300)]"
        >
          {storageWarning}
        </p>
      ) : null}

      <div className="mt-4">
        <Suspense fallback={<RouteFallback />}>
          <Workspace
            state={history.present}
            onChange={applyChange}
            onOperation={appendOperation}
            isCompact={isCompact}
          />
        </Suspense>
      </div>

      <dialog
        ref={saveDialogRef}
        onClose={() => setSaveOpen(false)}
        aria-label="Save configuration"
        className="w-[min(28rem,calc(100vw-2rem))] rounded-[var(--radius-xl)] border border-[var(--line-strong)] bg-[var(--surface-panel)] p-0 text-[var(--text-primary)] backdrop:bg-[rgba(5,8,11,0.72)]"
      >
        <form
          className="p-5"
          onSubmit={(event) => {
            event.preventDefault();
            handleSave();
          }}
        >
          <h2 className="font-[family-name:var(--font-display)] text-[19px]">Save configuration</h2>
          <p className="mt-2 text-[12.5px] leading-relaxed text-[var(--text-muted)]">
            Saved in this browser only. Nothing is uploaded, and it survives a reload.
          </p>
          <label className="mt-4 block text-[11px] text-[var(--text-faint)]" htmlFor="save-name">
            Name
          </label>
          <input
            id="save-name"
            value={saveName}
            onChange={(event: ChangeEvent<HTMLInputElement>) => {
              setSaveName(event.target.value);
              if (saveError) setSaveError(null);
            }}
            maxLength={80}
            required
            autoComplete="off"
            spellCheck={false}
            aria-invalid={saveError ? true : undefined}
            aria-describedby={saveError ? 'save-name-error' : 'save-name-hint'}
            className="mt-1 w-full rounded-[var(--radius-md)] border border-[var(--line-strong)] bg-[var(--surface-control)] px-3 py-2 text-[13px] outline-none focus-visible:border-[var(--color-signal-400)] aria-[invalid=true]:border-[var(--color-deny-400)]"
          />
          <p id="save-name-hint" className="mt-1 text-[11px] text-[var(--text-faint)]">
            Up to 80 characters. A date is added by default so saves stay distinguishable.
          </p>
          {saveError ? (
            <p id="save-name-error" role="alert" className="mt-2 text-[12px] text-[var(--color-deny-300)]">
              {saveError}
            </p>
          ) : null}
          <div className="mt-5 flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setSaveOpen(false)}
              className="rounded-[var(--radius-md)] border border-[var(--line-strong)] px-3 py-1.5 text-[12.5px] text-[var(--text-secondary)]"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="rounded-[var(--radius-md)] bg-[var(--color-ink-0)] px-3 py-1.5 text-[12.5px] font-medium text-[var(--color-ink-950)]"
            >
              Save
            </button>
          </div>
        </form>
      </dialog>

      <dialog
        ref={activityDialogRef}
        onClose={() => setActivityOpen(false)}
        aria-label="Activity log"
        className="w-[min(34rem,calc(100vw-2rem))] rounded-[var(--radius-xl)] border border-[var(--line-strong)] bg-[var(--surface-panel)] p-0 text-[var(--text-primary)] backdrop:bg-[rgba(5,8,11,0.72)]"
      >
        <div className="flex items-center justify-between border-b border-[var(--line)] px-5 py-3">
          <h2 className="font-[family-name:var(--font-display)] text-[17px]">Activity</h2>
          <button
            type="button"
            onClick={() => setActivityOpen(false)}
            className="rounded-[var(--radius-sm)] border border-[var(--line)] px-2 py-1 text-[11.5px] text-[var(--text-secondary)]"
          >
            Close
          </button>
        </div>
        <ol className="max-h-[60vh] overflow-y-auto px-5 py-3">
          {operations.map((record) => (
            <li key={record.id} className="border-b border-[var(--line-quiet)] py-2.5 last:border-0">
              <div className="flex items-baseline justify-between gap-3">
                <span className="text-[12.5px] text-[var(--text-secondary)]">{record.label}</span>
                <span className="shrink-0 font-[family-name:var(--font-mono)] text-[10.5px] text-[var(--text-faint)]">
                  {new Date(record.at).toLocaleTimeString('en-US', {
                    hour: '2-digit',
                    minute: '2-digit',
                    second: '2-digit',
                    hour12: false,
                  })}
                </span>
              </div>
              {record.detail ? (
                <p className="mt-1 text-[11.5px] leading-relaxed text-[var(--text-faint)]">
                  {record.detail}
                </p>
              ) : null}
              <span
                className={
                  record.status === 'applied'
                    ? 'mt-1 block font-[family-name:var(--font-mono)] text-[10.5px] text-[var(--color-allow-300)]'
                    : record.status === 'pending'
                      ? 'mt-1 block font-[family-name:var(--font-mono)] text-[10.5px] text-[var(--color-warn-300)]'
                      : 'mt-1 block font-[family-name:var(--font-mono)] text-[10.5px] text-[var(--color-deny-300)]'
                }
              >
                {record.status}
              </span>
            </li>
          ))}
        </ol>
      </dialog>
    </div>
  );
}
