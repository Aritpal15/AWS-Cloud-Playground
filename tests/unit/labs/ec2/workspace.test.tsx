import { describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import Ec2Workspace from '@modules/labs/simulators/ec2/Ec2Workspace';
import { createState } from '@modules/labs/simulators/ec2/state';

function renderWorkspace() {
  const onChange = vi.fn();
  const onOperation = vi.fn();
  const view = render(
    <Ec2Workspace state={createState()} onChange={onChange} onOperation={onOperation} isCompact={false} />,
  );
  return { ...view, onChange, onOperation };
}

describe('Ec2Workspace', () => {
  it('renders the instance rail with live and terminated instances', () => {
    renderWorkspace();

    const rail = screen.getByRole('listbox', { name: 'Instances in this account' });
    expect(within(rail).getByRole('option', { name: /web-1/ })).toBeInTheDocument();
    expect(within(rail).getByRole('option', { name: /db-legacy/ })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'web-1' })).toBeInTheDocument();
  });

  it('reports the unencrypted volume and the open SSH rule in the finding list', () => {
    renderWorkspace();

    // Two seeded volumes are unencrypted, so the same finding title appears twice.
    expect(screen.getAllByText(/An EBS volume is not encrypted at rest/).length).toBeGreaterThan(0);
    expect(
      screen.getAllByText(/A public instance accepts admin traffic from the whole internet/).length,
    ).toBeGreaterThan(0);
  });

  it('shows a terminated instance as history when it is selected', async () => {
    const user = userEvent.setup();
    renderWorkspace();

    await user.click(screen.getByRole('option', { name: /db-legacy/ }));

    expect(screen.getByRole('heading', { name: 'db-legacy' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Terminate' })).toBeDisabled();
  });

  it('asks for confirmation before terminating, and states the consequence', async () => {
    const user = userEvent.setup();
    const { onOperation } = renderWorkspace();

    await user.click(screen.getByRole('option', { name: /web-1/ }));
    await user.click(screen.getByRole('button', { name: 'Terminate' }));

    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(/cannot be started again/)).toBeInTheDocument();
    expect(onOperation).not.toHaveBeenCalledWith(
      expect.objectContaining({ label: 'Terminated instance' }),
    );

    await user.click(within(dialog).getByRole('button', { name: 'Terminate instance' }));

    expect(onOperation).toHaveBeenCalledWith(
      expect.objectContaining({ label: 'Terminated instance', status: 'applied' }),
    );
  });

  it('opens the launch dialog with a labelled form', async () => {
    const user = userEvent.setup();
    renderWorkspace();

    await user.click(screen.getByRole('button', { name: 'Launch instance' }));

    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByRole('textbox', { name: 'Name' })).toBeInTheDocument();
    expect(within(dialog).getByRole('combobox', { name: 'Instance type' })).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Launch instance' })).toBeInTheDocument();
  });
});
