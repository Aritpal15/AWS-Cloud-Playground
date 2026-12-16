import { beforeEach, describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { getService } from '@content/services';
import { useWorkspace } from '@modules/workspace/store';
import ServiceDetailPage from '@modules/services/ServiceDetailPage';

/** Fails loudly instead of using a non-null assertion in every expectation. */
function requireService(id: 's3' | 'ec2' | 'vpc') {
  const entry = getService(id);
  if (!entry) throw new Error(`expected a library entry for ${id}`);
  return entry;
}

function renderDetail(path: string): void {
  render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/library/:serviceId" element={<ServiceDetailPage />} />
        <Route path="/library" element={<p>library index</p>} />
        <Route path="/labs/:simulatorId" element={<p>console route</p>} />
      </Routes>
    </MemoryRouter>,
  );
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

describe('ServiceDetailPage', () => {
  it('renders a real not-found state for an unknown service id', () => {
    renderDetail('/library/no-such-service');

    expect(
      screen.getByRole('heading', { level: 1, name: /No library entry for/i }),
    ).toBeInTheDocument();
    expect(screen.getByText(/The library covers/i)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Browse the service library/i })).toHaveAttribute(
      'href',
      '/library',
    );
  });

  it('renders the entry header, console link and docs link for a known service', () => {
    const s3 = requireService('s3');

    renderDetail('/library/s3');

    expect(screen.getByRole('heading', { level: 1, name: s3.name })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Open the S3 console/i })).toHaveAttribute(
      'href',
      '/labs/s3',
    );

    const docsLinks = screen.getAllByRole('link', { name: /AWS documentation/i });
    expect(docsLinks.length).toBeGreaterThan(0);
    for (const link of docsLinks) {
      expect(link).toHaveAttribute('href', s3.docsUrl);
      expect(link).toHaveAttribute('target', '_blank');
      expect(link.getAttribute('rel')).toContain('noreferrer');
      expect(link.getAttribute('rel')).toContain('noopener');
    }
  });

  it('renders every authored section with its content', () => {
    const s3 = requireService('s3');
    renderDetail('/library/s3');

    for (const title of [
      'What it does',
      'When to use it',
      'When not to use it',
      'Key concepts',
      'Practical example',
      'Cost drivers',
      'Common mistakes',
      'Related services',
      'Interview questions',
    ]) {
      expect(screen.getByRole('heading', { level: 2, name: title })).toBeInTheDocument();
    }

    expect(screen.getByText(s3.whatItDoes)).toBeInTheDocument();
    expect(screen.getByText(s3.keyConcepts[0].term)).toBeInTheDocument();
    expect(screen.getByText(s3.commonMistakes[0].mistake)).toBeInTheDocument();
    expect(screen.getByText(s3.interviewQuestions[0].question)).toBeInTheDocument();
    expect(screen.getAllByRole('listitem').length).toBeGreaterThan(s3.whenToUse.length);
  });

  it('records the visit in the workspace on mount', () => {
    renderDetail('/library/s3');
    expect(useWorkspace.getState().progress.servicesVisited['s3']).toBeTypeOf('string');
  });

  it('marks a key concept understood and stores the count', async () => {
    const user = userEvent.setup();
    renderDetail('/library/s3');

    expect(useWorkspace.getState().progress.conceptsUnderstood['s3']).toBeUndefined();

    await user.click(screen.getAllByRole('button', { name: 'Mark understood' })[0]);

    expect(useWorkspace.getState().progress.conceptsUnderstood['s3']).toBe(1);
    expect(screen.getAllByText('Understood')).toHaveLength(1);

    await user.click(screen.getByRole('button', { name: 'Reset concept progress' }));
    expect(useWorkspace.getState().progress.conceptsUnderstood['s3']).toBe(0);
  });

  it('toggles the bookmark on the entry and persists it', async () => {
    const user = userEvent.setup();
    renderDetail('/library/ec2');

    const toggle = screen.getByRole('button', { name: 'Bookmark EC2' });
    expect(toggle).toHaveAttribute('aria-pressed', 'false');

    await user.click(toggle);

    expect(useWorkspace.getState().bookmarkedServices).toEqual(['ec2']);
    expect(screen.getByRole('button', { name: 'Bookmark EC2' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  });

  it('gives each section anchor that the sticky navigation points at', () => {
    renderDetail('/library/vpc');

    const nav = screen.getByRole('navigation', { name: /Sections of this entry/i });
    const anchors = nav.querySelectorAll('a');
    expect(anchors.length).toBe(9);

    for (const anchor of Array.from(anchors)) {
      const href = anchor.getAttribute('href') ?? '';
      expect(href.startsWith('#')).toBe(true);
      expect(document.getElementById(href.slice(1))).not.toBeNull();
    }

    expect(nav.querySelector('[aria-current]')).not.toBeNull();
  });
});
