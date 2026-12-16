import { useCallback, useEffect, useRef } from 'react';
import type { OperationRecord, OperationStatus } from '@simulation/types';
import { announce } from '@lib/dom';
import { createId } from '@lib/ids';

export interface UseSimulatorOperationOptions {
  /** The shell's append-only log callback from `SimulatorWorkspaceProps`. */
  readonly onOperation: (record: Omit<OperationRecord, 'id' | 'at'>) => void;
  /** Announce the result to assistive technology. Defaults to true. */
  readonly announceResults?: boolean;
}

export interface SimulatorOperationInput {
  /** Imperative, past tense: `Created bucket`, `Deleted rule`. */
  readonly label: string;
  readonly status: OperationStatus;
  readonly detail?: string;
}

export interface SimulatorOperationApi {
  /** Record any operation. Returns the record that was appended. */
  run: (operation: SimulatorOperationInput) => OperationRecord;
  applied: (label: string, detail?: string) => OperationRecord;
  rejected: (label: string, detail?: string) => OperationRecord;
  denied: (label: string, detail?: string) => OperationRecord;
}

const STATUS_WORD: Readonly<Record<OperationStatus, string>> = {
  applied: 'applied',
  rejected: 'rejected',
  denied: 'denied',
  pending: 'pending',
};

/**
 * Wraps `onOperation` so a simulator never hand-rolls the audit entry.
 *
 * Generates the id and the timestamp, appends the record through the shell's
 * callback, and announces the outcome in one short sentence — the same sentence
 * for every simulator, so a screen-reader user hears a consistent log.
 *
 * The returned functions are referentially stable: the callback is read through
 * a ref, so a handler passed to a memoised child never changes identity when the
 * shell re-renders.
 */
export function useSimulatorOperation({
  onOperation,
  announceResults = true,
}: UseSimulatorOperationOptions): SimulatorOperationApi {
  const callbackRef = useRef(onOperation);

  useEffect(() => {
    callbackRef.current = onOperation;
  }, [onOperation]);

  const run = useCallback(
    (operation: SimulatorOperationInput): OperationRecord => {
      const record: OperationRecord = {
        id: createId('op'),
        at: new Date().toISOString(),
        label: operation.label,
        status: operation.status,
        detail: operation.detail,
      };

      callbackRef.current({
        label: record.label,
        status: record.status,
        detail: record.detail,
      });

      if (announceResults) {
        const detail = record.detail ? `. ${record.detail}` : '';
        announce(`${record.label} ${STATUS_WORD[record.status]}${detail}`);
      }

      return record;
    },
    [announceResults],
  );

  return {
    run,
    applied: useCallback(
      (label: string, detail?: string) => run({ label, status: 'applied', detail }),
      [run],
    ),
    rejected: useCallback(
      (label: string, detail?: string) => run({ label, status: 'rejected', detail }),
      [run],
    ),
    denied: useCallback(
      (label: string, detail?: string) => run({ label, status: 'denied', detail }),
      [run],
    ),
  };
}
