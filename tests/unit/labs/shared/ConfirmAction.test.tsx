import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { ConfirmAction } from '@modules/labs/simulators/shared';

describe('ConfirmAction', () => {
  it('opens a dialog that names the action and its consequence', async () => {
    const user = userEvent.setup();
    render(
      <ConfirmAction
        triggerLabel="Delete bucket"
        title="Delete this bucket?"
        description="The bucket and every object in it are removed."
        confirmLabel="Delete"
        destructive
        onConfirm={() => {}}
      />,
    );
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Delete bucket' }));
    const dialog = screen.getByRole('dialog');
    expect(dialog).toBeInTheDocument();
    expect(screen.getByText('Delete this bucket?')).toBeInTheDocument();
    expect(screen.getByText('The bucket and every object in it are removed.')).toBeInTheDocument();
  });

  it('puts initial focus on Cancel so Enter cannot destroy anything by reflex', async () => {
    const user = userEvent.setup();
    render(
      <ConfirmAction
        triggerLabel="Delete bucket"
        title="Delete this bucket?"
        description="The bucket and every object in it are removed."
        onConfirm={() => {}}
        destructive
      />,
    );
    await user.click(screen.getByRole('button', { name: 'Delete bucket' }));
    expect(screen.getByRole('button', { name: 'Cancel' })).toHaveFocus();
  });

  it('closes on Escape without confirming', async () => {
    const user = userEvent.setup();
    const onConfirm = vi.fn();
    const onCancel = vi.fn();
    render(
      <ConfirmAction
        triggerLabel="Delete bucket"
        title="Delete this bucket?"
        description="This cannot be undone."
        onConfirm={onConfirm}
        onCancel={onCancel}
      />,
    );
    await user.click(screen.getByRole('button', { name: 'Delete bucket' }));
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(onConfirm).not.toHaveBeenCalled();
    expect(onCancel).toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Delete bucket' })).toHaveFocus();
  });

  it('confirms once and closes the dialog', async () => {
    const user = userEvent.setup();
    const onConfirm = vi.fn();
    render(
      <ConfirmAction
        triggerLabel="Detach policy"
        title="Detach this policy?"
        description="The role loses these permissions."
        confirmLabel="Detach"
        onConfirm={onConfirm}
      />,
    );
    await user.click(screen.getByRole('button', { name: 'Detach policy' }));
    await user.click(screen.getByRole('button', { name: 'Detach' }));
    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('uses Cancel as the safe default action name', async () => {
    const user = userEvent.setup();
    const onCancel = vi.fn();
    render(
      <ConfirmAction
        triggerLabel="Reset state"
        title="Reset the simulation?"
        description="Everything you built is replaced with the starting state."
        onConfirm={() => {}}
        onCancel={onCancel}
      />,
    );
    await user.click(screen.getByRole('button', { name: 'Reset state' }));
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onCancel).toHaveBeenCalled();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('cannot be opened while the trigger is disabled', async () => {
    const user = userEvent.setup();
    render(
      <ConfirmAction
        triggerLabel="Delete bucket"
        title="Delete this bucket?"
        description="This cannot be undone."
        triggerDisabled
        onConfirm={() => {}}
      />,
    );
    await user.click(screen.getByRole('button', { name: 'Delete bucket' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});
