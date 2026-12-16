import { useState } from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { Switch } from '@design';

function Harness({ onChange }: { readonly onChange?: (next: boolean) => void }) {
  const [checked, setChecked] = useState(false);

  return (
    <Switch
      checked={checked}
      onCheckedChange={(next) => {
        onChange?.(next);
        setChecked(next);
      }}
      label="Block public access"
      description="Rejects every request made without credentials"
    />
  );
}

describe('Switch', () => {
  it('reports its state through aria-checked, not styling alone', async () => {
    const user = userEvent.setup();
    render(<Harness />);

    const control = screen.getByRole('switch', { name: 'Block public access' });
    expect(control).toHaveAttribute('aria-checked', 'false');

    await user.click(control);

    expect(control).toHaveAttribute('aria-checked', 'true');
    expect(control).toHaveAccessibleDescription(
      'Rejects every request made without credentials',
    );
  });

  it('flips with the Space and Enter keys', async () => {
    const onChange = vi.fn();
    const user = userEvent.setup();
    render(<Harness onChange={onChange} />);

    const control = screen.getByRole('switch');
    control.focus();
    expect(control).toHaveFocus();

    await user.keyboard(' ');
    expect(onChange).toHaveBeenLastCalledWith(true);
    expect(control).toHaveAttribute('aria-checked', 'true');

    await user.keyboard('{Enter}');
    expect(onChange).toHaveBeenLastCalledWith(false);
    expect(control).toHaveAttribute('aria-checked', 'false');
  });
});
