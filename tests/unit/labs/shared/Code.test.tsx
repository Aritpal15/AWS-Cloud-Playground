import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CodeBlock, JsonViewer } from '@modules/labs/simulators/shared';

const writeText = vi.fn<(value: string) => Promise<void>>();

beforeEach(() => {
  writeText.mockReset();
  writeText.mockResolvedValue(undefined);
  Object.defineProperty(navigator, 'clipboard', {
    value: { writeText },
    configurable: true,
  });
});

describe('CodeBlock', () => {
  it('renders code as inert text, never as markup', () => {
    const code = 'const policy = "<script>alert(1)</script>";';
    const { container } = render(<CodeBlock code={code} />);
    expect(container.querySelector('script')).toBeNull();
    expect(container.querySelector('pre')?.textContent).toBe(code);
  });

  it('shows a label and copies the exact code', async () => {
    const onCopy = vi.fn();
    render(<CodeBlock code={'{ "Version": "2012-10-17" }'} label="Policy document" onCopy={onCopy} />);
    expect(screen.getByText('Policy document')).toBeInTheDocument();
    // fireEvent, not userEvent: user-event installs its own clipboard stub in setup().
    fireEvent.click(screen.getByRole('button', { name: 'Copy policy document' }));
    await waitFor(() =>
      expect(writeText).toHaveBeenCalledWith('{ "Version": "2012-10-17" }'),
    );
    expect(onCopy).toHaveBeenCalledWith('{ "Version": "2012-10-17" }');
  });

  it('wraps long lines only when asked', () => {
    const { container, rerender } = render(<CodeBlock code="a very long line" />);
    expect(container.querySelector('pre')?.getAttribute('data-wrap')).toBeNull();
    rerender(<CodeBlock code="a very long line" wrap />);
    expect(container.querySelector('pre')?.getAttribute('data-wrap')).toBe('true');
  });

  it('scrolls inside a named region when a max height is given', () => {
    render(<CodeBlock code={'line\nline\nline'} maxHeight="120px" label="Evidence" />);
    const region = screen.getByRole('region', { name: 'Evidence' });
    expect(region).toHaveStyle({ maxHeight: '120px' });
  });
});

describe('JsonViewer', () => {
  it('renders nested keys and leaf values', () => {
    render(
      <JsonViewer
        value={{ Version: '2012-10-17', Statement: [{ Effect: 'Allow', Resource: '*' }] }}
      />,
    );
    expect(screen.getByText('Version')).toBeInTheDocument();
    expect(screen.getByText('Statement')).toBeInTheDocument();
    expect(screen.getByText('2012-10-17')).toBeInTheDocument();
  });

  it('opens the first levels and keeps deeper ones collapsed', () => {
    const { container } = render(
      <JsonViewer
        value={{ a: { b: { c: { d: 'deep' } } } }}
        initialExpandedDepth={1}
        maxDepth={3}
      />,
    );
    const details = container.querySelectorAll('details');
    expect(details.length).toBeGreaterThan(2);
    expect(details[0]?.hasAttribute('open')).toBe(true);
    expect(details[2]?.hasAttribute('open')).toBe(false);
  });

  it('survives a circular structure instead of throwing', () => {
    const circular: Record<string, unknown> = { name: 'loop' };
    circular['self'] = circular;
    expect(() => render(<JsonViewer value={circular} />)).not.toThrow();
    expect(screen.getByText(/circular/i)).toBeInTheDocument();
  });

  it('shows the label above the tree', () => {
    render(<JsonViewer value={{ ok: true }} label="State document" />);
    expect(screen.getByText('State document')).toBeInTheDocument();
  });
});
