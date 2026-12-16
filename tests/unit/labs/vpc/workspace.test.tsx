import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import VpcWorkspace from '@modules/labs/simulators/vpc/VpcWorkspace';
import { createState } from '@modules/labs/simulators/vpc/state';
import type { VpcState } from '@modules/labs/simulators/vpc/types';
import type { OperationRecord } from '@simulation/types';

/** Holds the state in a real component boundary, exactly as the lab shell does. */
function Harness({
  initial,
  onOperation,
}: {
  readonly initial: VpcState;
  readonly onOperation: (record: Omit<OperationRecord, 'id' | 'at'>) => void;
}) {
  const [state, setState] = useState<VpcState>(initial);
  return (
    <VpcWorkspace state={state} onChange={setState} onOperation={onOperation} isCompact={false} />
  );
}

function renderWorkspace(initial: VpcState = createState()) {
  const onOperation = vi.fn();
  render(<Harness initial={initial} onOperation={onOperation} />);
  return { onOperation };
}

describe('VpcWorkspace', () => {
  it('renders the seeded topology with every subnet and instance labelled', () => {
    renderWorkspace();
    const diagram = screen.getByRole('group', { name: /vpc-lab topology/ });
    expect(diagram).toBeInTheDocument();
    expect(within(diagram).getByText('public-1a')).toBeInTheDocument();
    expect(within(diagram).getByText('private-1b')).toBeInTheDocument();
    expect(within(diagram).getByText('web-1a')).toBeInTheDocument();
    expect(within(diagram).getByText('prod-nat-1a')).toBeInTheDocument();
  });

  it('marks the derived access of every subnet in its label', () => {
    renderWorkspace();
    const diagram = screen.getByRole('group', { name: /vpc-lab topology/ });
    expect(within(diagram).getByText(/10\.0\.0\.0\/24 · public/)).toBeInTheDocument();
    expect(within(diagram).getByText(/10\.0\.10\.0\/24 · private/)).toBeInTheDocument();
  });

  it('shows the numbered trace for the seeded internet → instance test', () => {
    renderWorkspace();
    expect(screen.getByTestId('trace-outcome')).toHaveTextContent('Allowed');
    for (let step = 1; step <= 8; step += 1) {
      expect(screen.getByTestId(`trace-verdict-${step}`)).toBeInTheDocument();
    }
  });

  it('lists the derived public/private split and the monthly cost as metrics', async () => {
    const user = userEvent.setup();
    renderWorkspace();
    await user.click(screen.getByRole('tab', { name: 'Findings' }));
    expect(screen.getByText('2 / 2')).toBeInTheDocument();
    expect(screen.getByText('$40.15')).toBeInTheDocument();
  });

  it('reports the single-AZ NAT dependency as a real finding', async () => {
    const user = userEvent.setup();
    renderWorkspace();
    await user.click(screen.getByRole('tab', { name: 'Findings' }));
    expect(screen.getByText('Egress depends on one Availability Zone')).toBeInTheDocument();
  });

  it('exposes every resource in the rail as a keyboard-reachable option', () => {
    renderWorkspace();
    const rail = screen.getByRole('listbox', { name: 'VPC resources' });
    const options = within(rail).getAllByRole('option');
    expect(options.length).toBeGreaterThanOrEqual(9);
    for (const option of options) {
      option.focus();
      expect(option).toHaveFocus();
    }
  });

  it('opens the subnet dialog by keyboard and closes it with Escape', async () => {
    const user = userEvent.setup();
    renderWorkspace();
    const trigger = screen.getByRole('button', { name: 'New subnet' });
    trigger.focus();
    await user.keyboard('{Enter}');
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('rejects a subnet outside the VPC and announces the reason', async () => {
    const user = userEvent.setup();
    const { onOperation } = renderWorkspace();
    await user.click(screen.getByRole('button', { name: 'New subnet' }));
    const dialog = await screen.findByRole('dialog');
    const cidr = within(dialog).getByLabelText('IPv4 CIDR block');
    fireEvent.change(cidr, { target: { value: '172.16.0.0/24' } });
    await user.click(within(dialog).getByRole('button', { name: 'Create subnet' }));
    expect(onOperation).toHaveBeenCalledWith(
      expect.objectContaining({
        label: 'Created a subnet',
        status: 'rejected',
        detail: expect.stringContaining('10.0.0.0/16'),
      }),
    );
  });
});
