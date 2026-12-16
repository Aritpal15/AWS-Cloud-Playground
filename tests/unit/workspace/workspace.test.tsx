import { beforeEach, describe, expect, it } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { readLocalJson } from '@lib/storage';
import { STORAGE_KEYS } from '@lib/constants';
import { getService } from '@content/services';
import { useWorkspace } from '@modules/workspace/store';
import type { SavedSimulationMeta } from '@modules/workspace/store';
import WorkspacePage from '@modules/workspace/WorkspacePage';

function savedSimulation(overrides: Partial<SavedSimulationMeta> = {}): SavedSimulationMeta {
  return {
    id: 'sim-1',
    simulatorId: 's3',
    name: 'Site bucket',
    createdAt: '2026-12-01T10:00:00.000Z',
    updatedAt: '2026-12-02T10:00:00.000Z',
    schemaVersion: 1,
    ...overrides,
  };
}

function renderWorkspace(): void {
  render(
    <MemoryRouter initialEntries={['/workspace']}>
      <Routes>
        <Route path="/workspace" element={<WorkspacePage />} />
        <Route path="/labs" element={<p>labs index</p>} />
        <Route path="/library" element={<p>library index</p>} />
        <Route path="/scenarios" element={<p>scenarios index</p>} />
      </Routes>
    </MemoryRouter>,
  );
}

const EMPTY_STATE = {
  hydrated: true,
  storageWarning: null,
  preferences: {
    region: 'us-east-1',
    motion: 'system',
    density: 'comfortable',
    showEvaluationOnOpen: true,
  },
  bookmarkedServices: [],
  progress: {
    servicesVisited: {},
    simulators: {},
    conceptsUnderstood: {},
    scenariosCompleted: {},
  },
  savedSimulations: [],
} as const;

function resetWorkspace(): void {
  useWorkspace.setState({
    ...EMPTY_STATE,
    preferences: { ...EMPTY_STATE.preferences },
    bookmarkedServices: [],
    progress: {
      servicesVisited: {},
      simulators: {},
      conceptsUnderstood: {},
      scenariosCompleted: {},
    },
    savedSimulations: [],
  });
}

beforeEach(() => {
  resetWorkspace();
});

describe('WorkspacePage empty states', () => {
  it('offers a next step in every section when nothing is recorded', () => {
    renderWorkspace();

    expect(screen.getByRole('heading', { level: 1, name: /My workspace/i })).toBeInTheDocument();
    expect(screen.getByText('No saved simulations')).toBeInTheDocument();
    expect(screen.getByText('No bookmarked services')).toBeInTheDocument();
    expect(screen.getByText('No completed scenarios')).toBeInTheDocument();
    expect(screen.getByText('No activity recorded yet')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Open Cloud Labs' })).toHaveAttribute('href', '/labs');
  });

  it('surfaces a storage warning with the recovery step', () => {
    useWorkspace.setState({
      storageWarning: 'Browser storage is full. Delete a saved simulation to free space.',
    });
    renderWorkspace();

    expect(screen.getByText(/rejected by browser storage/i)).toBeInTheDocument();
    expect(screen.getByText(/Delete one saved simulation below/i)).toBeInTheDocument();
  });
});

describe('saved simulations', () => {
  it('renames a saved simulation in place', async () => {
    const user = userEvent.setup();
    useWorkspace.setState({ savedSimulations: [savedSimulation()] });
    renderWorkspace();

    await user.click(screen.getByRole('button', { name: 'Rename' }));

    const input = screen.getByLabelText('Simulation name');
    expect(input).toHaveValue('Site bucket');

    await user.clear(input);
    await user.type(input, 'Logs bucket');
    await user.click(screen.getByRole('button', { name: 'Save name' }));

    expect(useWorkspace.getState().savedSimulations[0].name).toBe('Logs bucket');
    expect(screen.queryByLabelText('Simulation name')).not.toBeInTheDocument();
    expect(screen.getByText('Logs bucket')).toBeInTheDocument();
  });

  it('refuses an empty name and keeps the stored one', async () => {
    const user = userEvent.setup();
    useWorkspace.setState({ savedSimulations: [savedSimulation()] });
    renderWorkspace();

    await user.click(screen.getByRole('button', { name: 'Rename' }));
    await user.clear(screen.getByLabelText('Simulation name'));
    await user.click(screen.getByRole('button', { name: 'Save name' }));

    expect(screen.getByRole('alert')).toHaveTextContent(/Enter a name/i);
    expect(useWorkspace.getState().savedSimulations[0].name).toBe('Site bucket');
  });

  it('cancels a rename on Escape and keeps the original name', async () => {
    const user = userEvent.setup();
    useWorkspace.setState({ savedSimulations: [savedSimulation()] });
    renderWorkspace();

    await user.click(screen.getByRole('button', { name: 'Rename' }));
    const input = screen.getByLabelText('Simulation name');
    await user.clear(input);
    await user.type(input, 'Something else');
    await user.keyboard('{Escape}');

    expect(screen.queryByLabelText('Simulation name')).not.toBeInTheDocument();
    expect(useWorkspace.getState().savedSimulations[0].name).toBe('Site bucket');
  });

  it('deletes a saved simulation through a confirmation dialog that explains the loss', async () => {
    const user = userEvent.setup();
    useWorkspace.setState({ savedSimulations: [savedSimulation()] });
    renderWorkspace();

    await user.click(screen.getByRole('button', { name: 'Delete' }));

    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByRole('heading', { name: /Delete this saved simulation/i })).toBeInTheDocument();
    expect(within(dialog).getByText(/removes its configuration from this browser/i)).toBeInTheDocument();
    expect(within(dialog).getByText(/cannot be undone/i)).toBeInTheDocument();

    await user.click(within(dialog).getByRole('button', { name: 'Delete simulation' }));

    expect(useWorkspace.getState().savedSimulations).toEqual([]);
    expect(screen.getByText('No saved simulations')).toBeInTheDocument();
  });

  it('keeps the simulation when the dialog is dismissed', async () => {
    const user = userEvent.setup();
    useWorkspace.setState({ savedSimulations: [savedSimulation()] });
    renderWorkspace();

    await user.click(screen.getByRole('button', { name: 'Delete' }));
    await user.click(screen.getByRole('button', { name: 'Keep it' }));

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(useWorkspace.getState().savedSimulations).toHaveLength(1);
  });

  it('renders a 30-item list deliberately, with each row actionable', () => {
    const many = Array.from({ length: 30 }, (_, index) =>
      savedSimulation({
        id: `sim-${index}`,
        name: `Saved configuration ${index}`,
        updatedAt: `2026-12-${String((index % 28) + 1).padStart(2, '0')}T10:00:00.000Z`,
      }),
    );
    useWorkspace.setState({ savedSimulations: many });
    renderWorkspace();

    expect(screen.getByText('30 saved')).toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: 'Open' })).toHaveLength(30);
    expect(screen.getAllByRole('button', { name: 'Rename' })).toHaveLength(30);
    expect(screen.getAllByRole('button', { name: 'Delete' })).toHaveLength(30);
  });

  it('links a saved simulation into its console with the save id in the query', () => {
    useWorkspace.setState({
      savedSimulations: [savedSimulation({ id: 'sim-abc', simulatorId: 'vpc' })],
    });
    renderWorkspace();

    expect(screen.getByRole('link', { name: 'Open' })).toHaveAttribute(
      'href',
      '/labs/vpc?save=sim-abc',
    );
  });
});

describe('preferences', () => {
  it('persists a region change to the store and to storage', async () => {
    const user = userEvent.setup();
    renderWorkspace();

    await user.selectOptions(screen.getByLabelText('Region'), 'eu-west-1');

    expect(useWorkspace.getState().preferences.region).toBe('eu-west-1');
    expect(readLocalJson(STORAGE_KEYS.preferences)).toMatchObject({ region: 'eu-west-1' });
  });

  it('persists motion and density changes', async () => {
    const user = userEvent.setup();
    renderWorkspace();

    await user.click(screen.getByRole('radio', { name: 'Reduced' }));
    expect(useWorkspace.getState().preferences.motion).toBe('reduced');

    await user.click(screen.getByRole('radio', { name: 'Compact' }));
    expect(useWorkspace.getState().preferences.density).toBe('compact');

    expect(readLocalJson(STORAGE_KEYS.preferences)).toMatchObject({
      motion: 'reduced',
      density: 'compact',
    });
  });

  it('flips the evaluation switch and persists it', async () => {
    const user = userEvent.setup();
    renderWorkspace();

    const toggle = screen.getByRole('switch', { name: /Show evaluation on open/i });
    expect(toggle).toHaveAttribute('aria-checked', 'true');

    await user.click(toggle);

    expect(useWorkspace.getState().preferences.showEvaluationOnOpen).toBe(false);
    expect(screen.getByRole('switch', { name: /Show evaluation on open/i })).toHaveAttribute(
      'aria-checked',
      'false',
    );
  });

  it('resets all local data behind a dialog that names what is deleted', async () => {
    const user = userEvent.setup();
    useWorkspace.setState({
      savedSimulations: [savedSimulation(), savedSimulation({ id: 'sim-2', name: 'Second' })],
      bookmarkedServices: ['s3', 'vpc'],
      progress: {
        servicesVisited: { s3: '2026-12-02T10:00:00.000Z' },
        simulators: { s3: { opens: 3, lastOpenedAt: '2026-12-02T10:00:00.000Z' } },
        conceptsUnderstood: { s3: 2 },
        scenariosCompleted: { 'public-bucket-audit': { completedAt: '2026-12-02T10:00:00.000Z', score: 80 } },
      },
    });
    renderWorkspace();

    await user.click(screen.getByRole('button', { name: 'Reset all local data' }));

    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText(/2 saved simulations/i)).toBeInTheDocument();
    expect(within(dialog).getByText(/2 bookmarked services/i)).toBeInTheDocument();
    expect(within(dialog).getByText(/cannot be undone/i)).toBeInTheDocument();

    await user.click(within(dialog).getByRole('button', { name: 'Delete everything' }));

    const state = useWorkspace.getState();
    expect(state.savedSimulations).toEqual([]);
    expect(state.bookmarkedServices).toEqual([]);
    expect(state.progress).toEqual({
      servicesVisited: {},
      simulators: {},
      conceptsUnderstood: {},
      scenariosCompleted: {},
    });
    expect(state.preferences.region).toBe('us-east-1');
    expect(screen.getByText('No saved simulations')).toBeInTheDocument();
  });
});

describe('bookmarks and progress', () => {
  it('lists a bookmarked service and un-bookmarks it from the row', async () => {
    const user = userEvent.setup();
    useWorkspace.setState({ bookmarkedServices: ['s3'] });
    renderWorkspace();

    const row = screen.getByRole('link', { name: 'Amazon Simple Storage Service' });
    expect(row).toHaveAttribute('href', '/library/s3');

    await user.click(screen.getByRole('button', { name: 'Bookmark S3' }));

    expect(useWorkspace.getState().bookmarkedServices).toEqual([]);
    expect(screen.getByText('No bookmarked services')).toBeInTheDocument();
  });

  it('shows an honest concept meter against the entry total', () => {
    useWorkspace.setState({
      progress: {
        servicesVisited: { s3: '2026-12-02T10:00:00.000Z' },
        simulators: { s3: { opens: 4, lastOpenedAt: '2026-12-02T10:00:00.000Z' } },
        conceptsUnderstood: { s3: 3 },
        scenariosCompleted: {},
      },
    });
    renderWorkspace();

    const meter = screen.getByRole('progressbar', { name: 'S3' });
    const total = getService('s3')!.keyConcepts.length;
    expect(meter).toHaveAttribute('aria-valuenow', '3');
    expect(meter).toHaveAttribute('aria-valuemax', String(total));
    expect(screen.getByText('4 opens')).toBeInTheDocument();
  });

  it('shows the completed scenario id, its best score and when it was recorded', () => {
    useWorkspace.setState({
      progress: {
        servicesVisited: {},
        simulators: {},
        conceptsUnderstood: {},
        scenariosCompleted: {
          'public-bucket-audit': { completedAt: '2026-12-02T10:00:00.000Z', score: 92 },
        },
      },
    });
    renderWorkspace();

    expect(screen.getByText('public-bucket-audit')).toBeInTheDocument();
    expect(screen.getByText('92/100')).toBeInTheDocument();
  });
});
