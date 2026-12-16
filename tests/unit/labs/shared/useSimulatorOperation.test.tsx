import { act, renderHook } from '@testing-library/react';
import type { OperationRecord } from '@simulation/types';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useSimulatorOperation } from '@modules/labs/simulators/shared';

function addLiveRegion(id: string): HTMLDivElement {
  const region = document.createElement('div');
  region.id = id;
  document.body.appendChild(region);
  return region;
}

describe('useSimulatorOperation', () => {
  let polite: HTMLDivElement;

  beforeEach(() => {
    polite = addLiveRegion('acp-live-polite');
  });

  afterEach(() => {
    polite.remove();
  });

  it('records the operation with a generated id and timestamp', () => {
    const onOperation = vi.fn<(record: Omit<OperationRecord, 'id' | 'at'>) => void>();
    const { result } = renderHook(() =>
      useSimulatorOperation({ onOperation, announceResults: false }),
    );

    let record: OperationRecord | undefined;
    act(() => {
      record = result.current.applied('Created bucket', 'reports');
    });

    expect(onOperation).toHaveBeenCalledWith({
      label: 'Created bucket',
      status: 'applied',
      detail: 'reports',
    });
    expect(record?.label).toBe('Created bucket');
    expect(record?.id.length).toBeGreaterThan(0);
    expect(Number.isNaN(Date.parse(record?.at ?? ''))).toBe(false);
  });

  it('is stable across re-renders and always calls the latest callback', () => {
    const first = vi.fn();
    const second = vi.fn();
    const { result, rerender } = renderHook(
      ({ onOperation }) => useSimulatorOperation({ onOperation, announceResults: false }),
      { initialProps: { onOperation: first } },
    );

    const run = result.current.run;
    rerender({ onOperation: second });
    expect(result.current.run).toBe(run);

    act(() => {
      result.current.rejected('Deleted rule', 'The default rule cannot be removed');
    });
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledWith({
      label: 'Deleted rule',
      status: 'rejected',
      detail: 'The default rule cannot be removed',
    });
  });

  it('announces the result politely for screen-reader users', async () => {
    const onOperation = vi.fn();
    const { result } = renderHook(() => useSimulatorOperation({ onOperation }));
    act(() => {
      result.current.denied('Put bucket policy', 'Deny wins');
    });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(polite.textContent).toBe('Put bucket policy denied. Deny wins');
  });

  it('stays silent when announcements are turned off', async () => {
    const { result } = renderHook(() =>
      useSimulatorOperation({ onOperation: vi.fn(), announceResults: false }),
    );
    act(() => {
      result.current.applied('Created bucket');
    });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(polite.textContent).toBe('');
  });

  it('supports a pending operation without inventing a verdict', () => {
    const onOperation = vi.fn();
    const { result } = renderHook(() =>
      useSimulatorOperation({ onOperation, announceResults: false }),
    );
    act(() => {
      result.current.run({ label: 'Applying policy', status: 'pending' });
    });
    expect(onOperation).toHaveBeenCalledWith({
      label: 'Applying policy',
      status: 'pending',
      detail: undefined,
    });
  });
});
