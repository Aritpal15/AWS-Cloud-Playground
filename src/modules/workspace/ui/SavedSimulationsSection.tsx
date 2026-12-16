import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { formatCount, formatDateTime, formatRelative } from '@lib/format';
import { announce } from '@lib/dom';
import { Button, Dialog, EmptyState, SectionHeader, TextInput } from '@design';
import { useWorkspace } from '@modules/workspace/store';
import type { SavedSimulationMeta } from '@modules/workspace/store';
import { ActionLink } from './ActionLink';
import { simulatorLabel } from './content-lookup';

const NAME_MAX_LENGTH = 80;

function validateName(value: string): string | undefined {
  const trimmed = value.trim();
  if (trimmed.length === 0) return 'Enter a name, then save.';
  if (trimmed.length > NAME_MAX_LENGTH) {
    return `Use ${NAME_MAX_LENGTH} characters or fewer. This one is ${trimmed.length}.`;
  }
  return undefined;
}

interface SavedRowProps {
  readonly simulation: SavedSimulationMeta;
  readonly editing: boolean;
  readonly draft: string;
  readonly error: string | undefined;
  readonly inputRef: React.RefObject<HTMLInputElement | null>;
  readonly registerRenameButton: (node: HTMLButtonElement | null) => void;
  readonly onDraftChange: (value: string) => void;
  readonly onSubmit: () => void;
  readonly onStartRename: () => void;
  readonly onCancelRename: () => void;
  readonly onRequestDelete: () => void;
}

function SavedRow({
  simulation,
  editing,
  draft,
  error,
  inputRef,
  registerRenameButton,
  onDraftChange,
  onSubmit,
  onStartRename,
  onCancelRename,
  onRequestDelete,
}: SavedRowProps): React.JSX.Element {
  return (
    <li className="border-b border-[var(--line)] py-4">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <span className="text-[15px] leading-snug text-[var(--text-primary)]">
          {simulation.name}
        </span>
        <span className="font-[family-name:var(--font-mono)] text-[11px] text-[var(--text-muted)]">
          {simulatorLabel(simulation.simulatorId)} console
        </span>
      </div>

      <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 font-[family-name:var(--font-mono)] text-[11px] text-[var(--text-muted)]">
        <span title={formatDateTime(simulation.updatedAt)}>
          updated {formatRelative(simulation.updatedAt)}
        </span>
        <span aria-hidden="true">·</span>
        <span className="tnum">schema v{simulation.schemaVersion}</span>
        <span aria-hidden="true">·</span>
        <span title={formatDateTime(simulation.createdAt)}>
          created {formatRelative(simulation.createdAt)}
        </span>
      </p>

      {editing ? (
        <form
          className="mt-4 flex flex-wrap items-start gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            onSubmit();
          }}
        >
          <div className="min-w-[18rem] flex-1">
            <TextInput
              ref={inputRef}
              id={`rename-${simulation.id}`}
              label="Simulation name"
              hint={`1 to ${NAME_MAX_LENGTH} characters.`}
              value={draft}
              error={error}
              inputSize="sm"
              onChange={(event) => onDraftChange(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Escape') {
                  event.preventDefault();
                  onCancelRename();
                }
              }}
            />
          </div>
          <div className="flex gap-2 pt-6">
            <Button type="submit" size="sm" variant="primary">
              Save name
            </Button>
            <Button size="sm" variant="ghost" onClick={onCancelRename}>
              Cancel
            </Button>
          </div>
        </form>
      ) : (
        <div className="mt-3 flex flex-wrap gap-2">
          <ActionLink to={`/labs/${simulation.simulatorId}?save=${simulation.id}`} size="sm">
            Open
          </ActionLink>
          <Button
            ref={registerRenameButton}
            size="sm"
            variant="ghost"
            onClick={onStartRename}
          >
            Rename
          </Button>
          <Button size="sm" variant="ghost" onClick={onRequestDelete}>
            Delete
          </Button>
        </div>
      )}
    </li>
  );
}

/**
 * Saved simulator configurations.
 *
 * Renaming happens in place, inside the row, because the name is the only thing
 * being changed and a dialog for it would hide the list you are renaming in.
 * Deleting is a dialog, because it cannot be undone.
 */
export function SavedSimulationsSection(): React.JSX.Element {
  const savedSimulations = useWorkspace((state) => state.savedSimulations);
  const renameSimulation = useCallback((id: string, name: string) => {
    useWorkspace.getState().renameSimulation(id, name);
  }, []);
  const deleteSimulation = useCallback((id: string) => {
    useWorkspace.getState().deleteSimulation(id);
  }, []);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const [error, setError] = useState<string | undefined>(undefined);
  const [pendingDelete, setPendingDelete] = useState<SavedSimulationMeta | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const renameButtons = useRef(new Map<string, HTMLButtonElement>());

  const ordered = useMemo(
    () => [...savedSimulations].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
    [savedSimulations],
  );

  useEffect(() => {
    if (editingId === null) return;
    const input = inputRef.current;
    if (!input) return;
    input.focus();
    input.select();
  }, [editingId]);

  const startRename = (simulation: SavedSimulationMeta): void => {
    setEditingId(simulation.id);
    setDraft(simulation.name);
    setError(undefined);
  };

  const cancelRename = (): void => {
    const id = editingId;
    setEditingId(null);
    setError(undefined);
    if (id) renameButtons.current.get(id)?.focus();
  };

  const submitRename = (id: string): void => {
    const trimmed = draft.trim();
    const nextError = validateName(draft);
    if (nextError) {
      setError(nextError);
      return;
    }
    renameSimulation(id, trimmed);
    setEditingId(null);
    setError(undefined);
    announce(`Renamed to ${trimmed}`);
    renameButtons.current.get(id)?.focus();
  };

  const confirmDelete = (): void => {
    if (!pendingDelete) return;
    deleteSimulation(pendingDelete.id);
    announce(`Deleted ${pendingDelete.name}`);
    setPendingDelete(null);
  };

  return (
    <section aria-labelledby="saved-simulations-heading" id="saved-simulations">
      <SectionHeader
        id="saved-simulations-heading"
        title="Saved simulations"
        description="Configurations you kept from a console. They live in this browser, not in an account."
        meta={
          savedSimulations.length === 0
            ? 'none saved'
            : `${formatCount(savedSimulations.length)} saved`
        }
        level={2}
      />

      {ordered.length === 0 ? (
        <EmptyState
          className="mt-6"
          title="No saved simulations"
          body="Build something in a console, then use Save in the top bar of the lab. It appears here with its schema version."
          actions={
            <ActionLink to="/labs" variant="secondary">
              Open Cloud Labs
            </ActionLink>
          }
        />
      ) : (
        <ul className="mt-2 border-t border-[var(--line)]">
          {ordered.map((simulation) => (
            <SavedRow
              key={simulation.id}
              simulation={simulation}
              editing={editingId === simulation.id}
              draft={draft}
              error={editingId === simulation.id ? error : undefined}
              inputRef={inputRef}
              registerRenameButton={(node) => {
                if (node) renameButtons.current.set(simulation.id, node);
                else renameButtons.current.delete(simulation.id);
              }}
              onDraftChange={(value) => {
                setDraft(value);
                if (error) setError(undefined);
              }}
              onSubmit={() => submitRename(simulation.id)}
              onStartRename={() => startRename(simulation)}
              onCancelRename={cancelRename}
              onRequestDelete={() => setPendingDelete(simulation)}
            />
          ))}
        </ul>
      )}

      <Dialog
        open={pendingDelete !== null}
        onOpenChange={(open) => {
          if (!open) setPendingDelete(null);
        }}
        title="Delete this saved simulation"
        description={
          pendingDelete
            ? `Deleting “${pendingDelete.name}” removes its configuration from this browser.`
            : undefined
        }
        size="sm"
        footer={
          <>
            <Button variant="secondary" onClick={() => setPendingDelete(null)}>
              Keep it
            </Button>
            <Button variant="danger" onClick={confirmDelete}>
              Delete simulation
            </Button>
          </>
        }
      >
        <p className="text-[13.5px] leading-relaxed text-[var(--text-secondary)]">
          The name, the schema version and every value you configured go with it. This cannot be
          undone, and there is no copy anywhere else: nothing was ever sent to AWS or to a server.
        </p>
      </Dialog>
    </section>
  );
}
