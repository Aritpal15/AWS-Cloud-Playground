import { useState } from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { Tabs } from '@design';

const ITEMS = [
  { id: 'findings', label: 'Findings' },
  { id: 'metrics', label: 'Metrics' },
  { id: 'trace', label: 'Trace' },
] as const;

function Harness() {
  const [value, setValue] = useState('findings');

  return (
    <Tabs items={ITEMS} value={value} onValueChange={setValue} label="Simulation report">
      <p>Panel: {value}</p>
    </Tabs>
  );
}

describe('Tabs', () => {
  it('keeps one tab stop and moves it with selection', async () => {
    const user = userEvent.setup();
    render(<Harness />);

    const findings = screen.getByRole('tab', { name: 'Findings' });
    const metrics = screen.getByRole('tab', { name: 'Metrics' });

    expect(findings).toHaveAttribute('aria-selected', 'true');
    expect(findings).toHaveAttribute('tabindex', '0');
    expect(metrics).toHaveAttribute('aria-selected', 'false');
    expect(metrics).toHaveAttribute('tabindex', '-1');

    await user.click(metrics);

    expect(metrics).toHaveAttribute('aria-selected', 'true');
    expect(metrics).toHaveAttribute('tabindex', '0');
    expect(findings).toHaveAttribute('tabindex', '-1');
  });

  it('moves selection and focus with arrow keys, and wraps', async () => {
    const user = userEvent.setup();
    render(<Harness />);

    const findings = screen.getByRole('tab', { name: 'Findings' });
    findings.focus();
    expect(findings).toHaveFocus();

    await user.keyboard('{ArrowRight}');
    const metrics = screen.getByRole('tab', { name: 'Metrics' });
    expect(metrics).toHaveAttribute('aria-selected', 'true');
    expect(metrics).toHaveFocus();

    await user.keyboard('{ArrowLeft}{ArrowLeft}');
    const trace = screen.getByRole('tab', { name: 'Trace' });
    expect(trace).toHaveAttribute('aria-selected', 'true');
    expect(trace).toHaveFocus();
  });

  it('jumps to the first and last tab with Home and End', async () => {
    const user = userEvent.setup();
    render(<Harness />);

    screen.getByRole('tab', { name: 'Findings' }).focus();

    await user.keyboard('{End}');
    expect(screen.getByRole('tab', { name: 'Trace' })).toHaveAttribute('aria-selected', 'true');

    await user.keyboard('{Home}');
    expect(screen.getByRole('tab', { name: 'Findings' })).toHaveAttribute('aria-selected', 'true');
  });

  it('labels the panel by the tab that owns it', () => {
    render(<Harness />);
    const panel = screen.getByRole('tabpanel');
    const selected = screen.getByRole('tab', { name: 'Findings' });
    expect(panel).toHaveAttribute('aria-labelledby', selected.id);
  });
});
