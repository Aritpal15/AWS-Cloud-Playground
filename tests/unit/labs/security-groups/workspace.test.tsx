import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import SecurityGroupsWorkspace from '@modules/labs/simulators/security-groups/SecurityGroupsWorkspace';
import { createState } from '@modules/labs/simulators/security-groups/state';
import type { SecurityGroupsState } from '@modules/labs/simulators/security-groups/types';
import type { OperationRecord } from '@simulation/types';

function Harness({
  initial,
  onOperation,
}: {
  readonly initial: SecurityGroupsState;
  readonly onOperation: (record: Omit<OperationRecord, 'id' | 'at'>) => void;
}) {
  const [state, setState] = useState<SecurityGroupsState>(initial);
  return (
    <SecurityGroupsWorkspace
      state={state}
      onChange={setState}
      onOperation={onOperation}
      isCompact={false}
    />
  );
}

function renderWorkspace(initial: SecurityGroupsState = createState()) {
  const onOperation = vi.fn();
  render(<Harness initial={initial} onOperation={onOperation} />);
  return { onOperation };
}

describe('SecurityGroupsWorkspace', () => {
  it('renders the topology for the seeded instance → instance test', () => {
    renderWorkspace();
    const diagram = screen.getByRole('group', { name: /security-group-lab topology/ });
    expect(diagram).toBeInTheDocument();
    expect(within(diagram).getByText('web-1a')).toBeInTheDocument();
    expect(within(diagram).getByText('app-1a')).toBeInTheDocument();
    expect(within(diagram).getByText('db-sg')).toBeInTheDocument();
  });

  it('shows the stateful reply in the numbered trace', () => {
    renderWorkspace();
    expect(screen.getByTestId('trace-outcome')).toHaveTextContent('Allowed');
    const traceRegion = screen.getByRole('region', { name: 'Why this result' });
    expect(within(traceRegion).getByText(/Security groups are stateful/)).toBeInTheDocument();
    for (let step = 1; step <= 4; step += 1) {
      expect(screen.getByTestId(`trace-verdict-${step}`)).toBeInTheDocument();
    }
  });

  it('renders both rule tables with the seeded descriptions', () => {
    renderWorkspace();
    expect(screen.getByText('HTTPS from the internet')).toBeInTheDocument();
    expect(screen.getByText('Allow all outbound traffic (AWS default)')).toBeInTheDocument();
  });

  it('shows the safety score for the seeded exposure', () => {
    renderWorkspace();
    expect(screen.getAllByText('52 / 100').length).toBeGreaterThan(0);
    expect(screen.getByText(/poor/)).toBeInTheDocument();
  });

  it('explains the difference between a security group and a network ACL', () => {
    renderWorkspace();
    expect(screen.getByText(/A network ACL is stateless/)).toBeInTheDocument();
    expect(screen.getByText(/Attached to a subnet/)).toBeInTheDocument();
  });

  it('reports the accidental SSH exposure once the findings tab is open', async () => {
    const user = userEvent.setup();
    renderWorkspace();
    await user.click(screen.getByRole('tab', { name: 'Findings' }));
    expect(
      screen.getByText('web-sg accepts SSH from anywhere on the internet'),
    ).toBeInTheDocument();
    expect(screen.getByText(/brute-force/)).toBeInTheDocument();
  });

  it('rejects the duplicate rule the seeded state already carries', async () => {
    const user = userEvent.setup();
    const { onOperation } = renderWorkspace();
    await user.click(screen.getByRole('button', { name: 'Add inbound rule' }));
    const dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByLabelText('Description'), 'same as HTTPS');
    await user.click(within(dialog).getByRole('button', { name: 'Add rule' }));
    expect(onOperation).toHaveBeenCalledWith(
      expect.objectContaining({
        label: 'Added a rule',
        status: 'rejected',
        detail: expect.stringContaining('already'),
      }),
    );
  });

  it('adds a rule to a group that does not have it yet', async () => {
    const user = userEvent.setup();
    const { onOperation } = renderWorkspace();
    await user.click(screen.getByRole('option', { name: /app-sg/ }));
    await user.click(screen.getByRole('button', { name: 'Add inbound rule' }));
    const dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByLabelText('Description'), 'metrics scrape');
    await user.click(within(dialog).getByRole('button', { name: 'Add rule' }));
    expect(onOperation).toHaveBeenCalledWith(
      expect.objectContaining({ label: 'Added a rule', status: 'applied' }),
    );
  });

  it('switches the trace to the stateless comparison on request', async () => {
    const user = userEvent.setup();
    renderWorkspace();
    await user.click(screen.getByRole('switch', { name: /stateless network ACL/i }));
    expect(screen.getByText(/stateless comparison/)).toBeInTheDocument();
  });

  it('keeps every group and instance reachable by keyboard in the rail', () => {
    renderWorkspace();
    const rail = screen.getByRole('listbox', { name: 'Security groups and instances' });
    const options = within(rail).getAllByRole('option');
    expect(options.length).toBe(5);
    for (const option of options) {
      option.focus();
      expect(option).toHaveFocus();
    }
  });
});
