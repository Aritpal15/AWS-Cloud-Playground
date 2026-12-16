import { describe, expect, it } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { APP } from '@lib/constants';
import PrivacyPage from '@modules/legal/PrivacyPage';
import TermsPage from '@modules/legal/TermsPage';
import { PRIVACY_POLICY, TERMS_AND_CONDITIONS, type LegalDocument } from '@modules/legal/legal-content';

/**
 * The two legal routes.
 *
 * These render the real pages against the real copy, so a section that never
 * reaches the DOM, an index link pointing at an id that does not exist, or a
 * second `h1` fails here rather than in a browser.
 */

const DOCUMENTS: [string, LegalDocument, () => React.JSX.Element][] = [
  ['privacy policy', PRIVACY_POLICY, PrivacyPage],
  ['terms and conditions', TERMS_AND_CONDITIONS, TermsPage],
];

describe.each(DOCUMENTS)('%s page', (_label, doc, Page) => {
  it('renders exactly one h1 carrying the document title', () => {
    render(<Page />);

    const headings = screen.getAllByRole('heading', { level: 1 });
    expect(headings).toHaveLength(1);
    expect(headings[0]).toHaveTextContent(doc.title);
  });

  it('renders every section as a heading in the document order', () => {
    render(<Page />);

    const level2 = screen.getAllByRole('heading', { level: 2 });
    expect(level2).toHaveLength(doc.sections.length);
    expect(level2.map((heading) => heading.textContent)).toEqual(
      doc.sections.map((section) => section.title),
    );
  });

  it('gives every section a real anchor id and a label that resolves', () => {
    const { container } = render(<Page />);

    for (const section of doc.sections) {
      const element = container.querySelector(`#${section.id}`);
      expect(element, `missing #${section.id}`).not.toBeNull();
      expect(element?.tagName).toBe('SECTION');
      expect(element?.getAttribute('aria-labelledby')).toBe(`${section.id}-title`);
      expect(container.querySelector(`#${section.id}-title`)?.tagName).toBe('H2');
    }
  });

  it('builds the on-page index from the section list, with no dead links', () => {
    const { container } = render(<Page />);

    const navs = screen.getAllByRole('navigation', { name: 'On this page' });
    expect(navs.length).toBeGreaterThan(0);

    for (const nav of navs) {
      const links = within(nav).getAllByRole('link');
      expect(links).toHaveLength(doc.sections.length);

      for (const [index, link] of links.entries()) {
        const section = doc.sections[index];
        expect(section).toBeDefined();
        expect(link).toHaveAttribute('href', `#${section?.id}`);
        // The target must exist in the same document, or the link is a dead end.
        expect(container.querySelector(`#${section?.id ?? ''}`)).not.toBeNull();
      }
    }
  });

  it('marks exactly one index item as the current location', () => {
    render(<Page />);

    for (const nav of screen.getAllByRole('navigation', { name: 'On this page' })) {
      const current = nav.querySelectorAll('[aria-current]');
      expect(current).toHaveLength(1);
      expect(current[0]).toHaveAttribute('aria-current', 'location');
    }
  });

  it('states the effective date in a machine-readable time element', () => {
    const { container } = render(<Page />);

    const time = container.querySelector('time');
    expect(time).not.toBeNull();
    expect(time).toHaveAttribute('datetime', doc.effective.iso);
    expect(time).toHaveTextContent(doc.effective.label);
  });

  it('offers one way back to the studio', () => {
    render(<Page />);

    const back = screen.getByRole('link', { name: /Back to the studio/ });
    expect(back).toHaveAttribute('href', '/');
  });

  it('renders the summary, the version and the section count in the header', () => {
    render(<Page />);

    expect(screen.getByText(doc.summary)).toBeInTheDocument();
    expect(screen.getByText(`v${APP.version}`)).toBeInTheDocument();
    expect(screen.getByText(`${doc.sections.length} sections`)).toBeInTheDocument();
  });

  it('keeps every section id unique and url-safe', () => {
    const ids = doc.sections.map((section) => section.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) {
      expect(id).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
    }
  });
});
