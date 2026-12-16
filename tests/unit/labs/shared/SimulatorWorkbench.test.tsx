import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SimulatorWorkbench } from '@modules/labs/simulators/shared';

/**
 * A ResizeObserver that reports one fixed inline size as soon as it observes.
 *
 * The real workbench decides between three panes and tabs from the width of its
 * own column, which in jsdom is always zero. This stub is how a test states the
 * width the browser would have measured.
 */
function observeWidth(width: number): void {
  class FixedResizeObserver {
    private readonly callback: ResizeObserverCallback;

    constructor(callback: ResizeObserverCallback) {
      this.callback = callback;
    }

    observe(target: Element): void {
      this.callback(
        [{ target, contentRect: { width } } as unknown as ResizeObserverEntry],
        this as unknown as ResizeObserver,
      );
    }

    unobserve(): void {}

    disconnect(): void {}
  }

  vi.stubGlobal('ResizeObserver', FixedResizeObserver);
}

afterEach(() => {
  vi.unstubAllGlobals();
});

function renderWorkbench(props: Partial<Parameters<typeof SimulatorWorkbench>[0]> = {}): void {
  render(
    <SimulatorWorkbench
      rail={<p>rail content</p>}
      canvas={<p>canvas content</p>}
      inspector={<p>inspector content</p>}
      {...props}
    />,
  );
}

describe('SimulatorWorkbench — wide layout', () => {
  it('renders the three zones as named regions plus the topbar', () => {
    renderWorkbench({ forceCompact: false, topbar: <p>topbar content</p> });
    expect(screen.getByText('topbar content')).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Resources' })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Canvas' })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Evaluation' })).toBeInTheDocument();
    expect(screen.getByText('rail content')).toBeVisible();
    expect(screen.getByText('canvas content')).toBeVisible();
    expect(screen.getByText('inspector content')).toBeVisible();
  });

  it('does not render a tab strip on wide screens', () => {
    renderWorkbench({ forceCompact: false });
    expect(screen.queryByRole('tablist')).not.toBeInTheDocument();
  });

  it('uses custom zone labels', () => {
    renderWorkbench({
      forceCompact: false,
      railLabel: 'Buckets',
      canvasLabel: 'Bucket',
      inspectorLabel: 'Report',
    });
    expect(screen.getByRole('region', { name: 'Buckets' })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Report' })).toBeInTheDocument();
  });
});

describe('SimulatorWorkbench — stacked layout', () => {
  it('renders a tab strip and starts on the canvas', async () => {
    renderWorkbench({ forceCompact: true });
    const tabs = screen.getAllByRole('tab');
    expect(tabs.map((tab) => tab.textContent)).toEqual(['Resources', 'Canvas', 'Evaluation']);
    expect(screen.getByRole('tab', { name: 'Canvas' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByText('canvas content')).toBeVisible();
    expect(screen.getByText('rail content')).not.toBeVisible();
  });

  it('switches zones when a tab is chosen', async () => {
    const user = userEvent.setup();
    renderWorkbench({ forceCompact: true });
    await user.click(screen.getByRole('tab', { name: 'Evaluation' }));
    expect(screen.getByText('inspector content')).toBeVisible();
    expect(screen.getByText('canvas content')).not.toBeVisible();
  });

  it('honours defaultZone', () => {
    renderWorkbench({ forceCompact: true, defaultZone: 'inspector' });
    expect(screen.getByRole('tab', { name: 'Evaluation' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    expect(screen.getByText('inspector content')).toBeVisible();
  });

  it('keeps every zone mounted so form state survives a tab change', () => {
    renderWorkbench({ forceCompact: true });
    // All three zones exist in the DOM; the inactive ones are hidden from the
    // accessibility tree but their inputs keep their values.
    expect(screen.getByText('rail content')).toBeInTheDocument();
    expect(screen.getByText('canvas content')).toBeInTheDocument();
    expect(screen.getByText('inspector content')).toBeInTheDocument();
  });
});

describe('SimulatorWorkbench — the space it is actually given', () => {
  it('stacks when its own column is narrower than the three-pane minimum', () => {
    observeWidth(640);
    renderWorkbench();
    expect(document.querySelector('.acp-workbench')).toHaveAttribute('data-layout', 'stacked');
    expect(screen.getByRole('tablist')).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Canvas' })).toBeVisible();
  });

  it('keeps three panes when its column is wide, even inside a wide page', () => {
    observeWidth(1200);
    renderWorkbench();
    expect(document.querySelector('.acp-workbench')).toHaveAttribute('data-layout', 'split');
    expect(screen.queryByRole('tablist')).not.toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Resources' })).toBeVisible();
    expect(screen.getByRole('region', { name: 'Evaluation' })).toBeVisible();
  });

  it('lets an explicit override win over the measurement', () => {
    observeWidth(640);
    renderWorkbench({ forceCompact: false });
    expect(document.querySelector('.acp-workbench')).toHaveAttribute('data-layout', 'split');
  });
});
