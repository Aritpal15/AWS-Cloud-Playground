import { beforeEach, describe, expect, it } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { SERVICE_LIBRARY } from '@content/services';
import { readLocalJson } from '@lib/storage';
import { STORAGE_KEYS } from '@lib/constants';
import { useWorkspace } from '@modules/workspace/store';
import { CATEGORY_LABEL, CATEGORY_ORDER, filterServices } from '@modules/services/catalog';
import LibraryPage from '@modules/services/LibraryPage';

function LocationProbe(): React.JSX.Element {
  const location = useLocation();
  return <p data-testid="location">{`${location.pathname}${location.search}`}</p>;
}

function renderLibrary(path = '/library'): void {
  render(
    <MemoryRouter initialEntries={[path]}>
      <LocationProbe />
      <Routes>
        <Route path="/library" element={<LibraryPage />} />
        <Route path="/library/:serviceId" element={<p>detail route</p>} />
      </Routes>
    </MemoryRouter>,
  );
}

function entryRows(): HTMLElement[] {
  const list = screen.getByRole('list', { name: 'Service entries' });
  return within(list).getAllByRole('listitem');
}

function resetWorkspace(): void {
  useWorkspace.setState({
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
  });
}

beforeEach(() => {
  resetWorkspace();
});

describe('LibraryPage', () => {
  it('lists every authored service entry on first paint', () => {
    renderLibrary();
    expect(entryRows()).toHaveLength(SERVICE_LIBRARY.length);
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(/field guide/i);
  });

  it('filters by search query across names, one-liners and key concepts', async () => {
    const user = userEvent.setup();
    renderLibrary();

    await user.type(screen.getByLabelText('Search'), 'versioning');

    const expected = filterServices(SERVICE_LIBRARY, { query: 'versioning' });
    expect(expected.length).toBeGreaterThan(0);
    expect(entryRows()).toHaveLength(expected.length);
    expect(
      within(screen.getByRole('list', { name: 'Service entries' })).getByText('Amazon Simple Storage Service'),
    ).toBeInTheDocument();
  });

  it('shows an empty state with a way out when nothing matches', async () => {
    const user = userEvent.setup();
    renderLibrary();

    await user.type(screen.getByLabelText('Search'), 'zzzz-no-such-service');

    expect(screen.queryByRole('list', { name: 'Service entries' })).not.toBeInTheDocument();
    expect(screen.getByText(/No service matches/i)).toBeInTheDocument();

    // The toolbar and the empty state both offer the same escape hatch.
    const clearButtons = screen.getAllByRole('button', { name: 'Clear filters' });
    expect(clearButtons.length).toBeGreaterThan(0);
    await user.click(clearButtons[0]);

    expect(entryRows()).toHaveLength(SERVICE_LIBRARY.length);
    expect(screen.getByLabelText('Search')).toHaveValue('');
  });

  it('filters by category and writes the filter into the address bar', async () => {
    const user = userEvent.setup();
    renderLibrary();

    await user.click(screen.getByRole('button', { name: /^Security/ }));

    expect(screen.getByTestId('location')).toHaveTextContent('/library?category=security');

    const expected = filterServices(SERVICE_LIBRARY, { category: 'security' });
    expect(expected.length).toBeGreaterThan(1);
    expect(entryRows()).toHaveLength(expected.length);

    const painted = screen.getByRole('button', { name: /^Security/ });
    expect(painted).toHaveAttribute('aria-pressed', 'true');
  });

  it('restores a filtered view from the URL, as a shared link would', () => {
    renderLibrary('/library?category=storage');

    const expected = filterServices(SERVICE_LIBRARY, { category: 'storage' });
    expect(entryRows()).toHaveLength(expected.length);
    expect(entryRows()[0]).toHaveTextContent(expected[0].name);
    expect(screen.getByRole('button', { name: /^Storage/ })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  });

  it('applies both the query and the category when both are in the URL', () => {
    renderLibrary('/library?category=security&q=identity');

    const expected = filterServices(SERVICE_LIBRARY, { category: 'security', query: 'identity' });
    expect(expected.length).toBeGreaterThan(0);
    expect(entryRows()).toHaveLength(expected.length);
  });

  it('toggles a bookmark and persists it to storage', async () => {
    const user = userEvent.setup();
    renderLibrary();

    const toggle = screen.getByRole('button', { name: 'Bookmark S3' });
    expect(toggle).toHaveAttribute('aria-pressed', 'false');

    await user.click(toggle);

    expect(useWorkspace.getState().bookmarkedServices).toEqual(['s3']);
    expect(readLocalJson(STORAGE_KEYS.bookmarks)).toEqual({ services: ['s3'] });
    expect(screen.getByRole('button', { name: 'Bookmark S3' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );

    await user.click(screen.getByRole('button', { name: 'Bookmark S3' }));
    expect(useWorkspace.getState().bookmarkedServices).toEqual([]);
  });

  it('announces the result count to the polite live region', async () => {
    const user = userEvent.setup();
    const live = document.createElement('div');
    live.id = 'acp-live-polite';
    document.body.appendChild(live);

    try {
      renderLibrary();
      await user.type(screen.getByLabelText('Search'), 'bucket');

      await waitFor(() => {
        expect(live.textContent).toMatch(/shown/i);
        expect(live.textContent).toMatch(/matching “bucket”/i);
      });
    } finally {
      live.remove();
    }
  });

  it('leaves out categories that have no entry instead of offering a dead filter', () => {
    renderLibrary();

    for (const category of CATEGORY_ORDER) {
      const label = CATEGORY_LABEL[category];
      const button = screen.queryByRole('button', { name: new RegExp(`^${label}`) });
      const count = SERVICE_LIBRARY.filter((entry) => entry.category === category).length;
      if (count === 0) expect(button).not.toBeInTheDocument();
      else expect(button).toBeInTheDocument();
    }
  });
});
