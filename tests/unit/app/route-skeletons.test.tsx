import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import {
  ExploreRouteSkeleton,
  LabRouteSkeleton,
  LabsIndexRouteSkeleton,
  LegalRouteSkeleton,
  LibraryRouteSkeleton,
  ScenarioRunRouteSkeleton,
  ScenariosRouteSkeleton,
  ServiceDetailRouteSkeleton,
  WorkspaceRouteSkeleton,
} from '@app/RouteSkeletons';

/**
 * The route loading surface.
 *
 * A fallback is what a visitor sees on a cold deep link, before the chunk for
 * that page arrives. It has to reserve the page's shape, announce itself exactly
 * once, and contain no content — a placeholder that renders headings or links
 * would put landmarks, focus targets and duplicate `h1`s in front of the real
 * page for the length of a slow load.
 */

const FALLBACKS: [string, () => React.JSX.Element, string][] = [
  ['explore', ExploreRouteSkeleton, 'Loading the Explore journey'],
  ['cloud labs index', LabsIndexRouteSkeleton, 'Loading Cloud Labs'],
  ['lab console', LabRouteSkeleton, 'Loading the simulator console'],
  ['service library', LibraryRouteSkeleton, 'Loading the service library'],
  ['service entry', ServiceDetailRouteSkeleton, 'Loading the service entry'],
  ['scenario ledger', ScenariosRouteSkeleton, 'Loading the scenario ledger'],
  ['scenario run', ScenarioRunRouteSkeleton, 'Loading the scenario'],
  ['workspace', WorkspaceRouteSkeleton, 'Loading your workspace'],
  ['legal document', LegalRouteSkeleton, 'Loading the policy'],
];

describe.each(FALLBACKS)('%s fallback', (_label, Fallback, statusLabel) => {
  it('announces one loading status with a page-specific label', () => {
    render(<Fallback />);

    const statuses = screen.getAllByRole('status');
    expect(statuses).toHaveLength(1);
    expect(statuses[0]).toHaveAttribute('aria-busy', 'true');
    expect(statuses[0]).toHaveTextContent(statusLabel);
  });

  it('renders no headings, links, buttons or form fields', () => {
    render(<Fallback />);

    expect(screen.queryAllByRole('heading')).toHaveLength(0);
    expect(screen.queryAllByRole('link')).toHaveLength(0);
    expect(screen.queryAllByRole('button')).toHaveLength(0);
    expect(screen.queryAllByRole('textbox')).toHaveLength(0);
  });

  it('reserves some height with at least one placeholder shape', () => {
    const { container } = render(<Fallback />);

    expect(container.querySelectorAll('.acp-shade').length).toBeGreaterThan(0);
  });
});

describe('placeholder shapes', () => {
  it('are hidden from assistive technology', () => {
    const { container } = render(<WorkspaceRouteSkeleton />);

    const shades = container.querySelectorAll('.acp-shade');
    expect(shades.length).toBeGreaterThan(0);
    for (const shade of shades) {
      expect(shade.getAttribute('aria-hidden')).toBe('true');
    }
  });

  it('never carry a density of their own that implies meaning', () => {
    const { container } = render(<LibraryRouteSkeleton />);

    const densities = new Set(
      [...container.querySelectorAll('.acp-shade')].map((shade) =>
        shade.getAttribute('data-density'),
      ),
    );
    expect([...densities].every((density) => density === 'base' || density === 'quiet')).toBe(true);
  });
});
