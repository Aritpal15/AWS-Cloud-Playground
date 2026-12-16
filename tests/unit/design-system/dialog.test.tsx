import { useState } from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { Button, Dialog } from '@design';

/**
 * jsdom implements no layout, so `offsetParent` is always null and `trapFocus`
 * (which skips hidden elements that way) would only ever see the focused node.
 * Reporting every element as laid out makes the trap behave as it does in a
 * browser, so the wrap-around assertion below is a real check.
 */
Object.defineProperty(HTMLElement.prototype, 'offsetParent', {
  configurable: true,
  get(this: HTMLElement) {
    return this.parentNode;
  },
});

function Harness() {
  const [open, setOpen] = useState(false);

  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        Create bucket
      </button>
      <Dialog
        open={open}
        onOpenChange={setOpen}
        title="Create bucket"
        description="Bucket names are globally unique across every AWS account."
        footer={<Button variant="primary">Create bucket</Button>}
      >
        <input aria-label="Bucket name" />
        <input aria-label="Region" />
      </Dialog>
    </>
  );
}

describe('Dialog', () => {
  it('moves focus inside on open and marks itself modal', async () => {
    const user = userEvent.setup();
    render(<Harness />);

    await user.click(screen.getByRole('button', { name: 'Create bucket' }));

    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    expect(dialog).toHaveAccessibleName('Create bucket');
    expect(dialog).toHaveFocus();
    expect(dialog.contains(document.activeElement)).toBe(true);
  });

  it('closes on Escape and returns focus to the element that opened it', async () => {
    const user = userEvent.setup();
    render(<Harness />);

    const trigger = screen.getByRole('button', { name: 'Create bucket' });
    await user.click(trigger);
    expect(screen.getByRole('dialog')).toBeInTheDocument();

    await user.keyboard('{Escape}');

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
  });

  it('keeps Tab inside the dialog', async () => {
    const user = userEvent.setup();
    render(<Harness />);

    await user.click(screen.getByRole('button', { name: 'Create bucket' }));

    const regionInput = screen.getByLabelText('Region');
    regionInput.focus();
    expect(regionInput).toHaveFocus();

    await user.tab();

    const focusStillInside = screen.getByRole('dialog').contains(document.activeElement);
    expect(focusStillInside).toBe(true);
  });

  it('does not close on Escape while it is not dismissible', async () => {
    const user = userEvent.setup();

    function Locked() {
      const [open, setOpen] = useState(true);
      return (
        <Dialog open={open} onOpenChange={setOpen} title="Deleting objects" dismissible={false}>
          <p>Waiting for the simulation to finish</p>
        </Dialog>
      );
    }

    render(<Locked />);
    await user.keyboard('{Escape}');

    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Close dialog' })).not.toBeInTheDocument();
  });
});
