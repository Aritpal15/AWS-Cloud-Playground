import { describe, expect, it } from 'vitest';
import { APP, SAFETY_NOTICE, STORAGE_KEYS } from '@lib/constants';
import { scopedKey } from '@lib/storage';
import {
  LEGAL_LAST_UPDATED,
  LEGAL_RESERVED_KEYS,
  LEGAL_STORAGE_KEYS,
  PRIVACY_POLICY,
  TERMS_AND_CONDITIONS,
  type LegalDocument,
} from '@modules/legal/legal-content';

/**
 * Copy tests: the policies must describe this application, not a generic one.
 *
 * These assert the facts that are checkable from the codebase — the storage keys
 * the store actually writes, the absence of cookies, the licence, the trademark
 * position, and the operator placeholder — so a rewrite that drifts from the
 * implementation fails here instead of shipping a false claim.
 */

function plainText(document: LegalDocument): string {
  return [
    document.title,
    document.summary,
    ...document.sections.flatMap((section) => [
      section.title,
      ...section.paragraphs,
      ...(section.entries ?? []).flatMap((entry) => [entry.term, entry.detail]),
      ...(section.list ?? []),
      ...(section.links ?? []).map((link) => link.label),
    ]),
  ].join('\n');
}

const EVERY_DOCUMENT: [string, LegalDocument][] = [
  ['privacy policy', PRIVACY_POLICY],
  ['terms and conditions', TERMS_AND_CONDITIONS],
];

describe('the storage keys the policy prints', () => {
  it('are the keys the store builds, not retyped strings', () => {
    expect(LEGAL_STORAGE_KEYS.preferences).toBe(scopedKey(STORAGE_KEYS.preferences));
    expect(LEGAL_STORAGE_KEYS.bookmarks).toBe(scopedKey(STORAGE_KEYS.bookmarks));
    expect(LEGAL_STORAGE_KEYS.progress).toBe(scopedKey(STORAGE_KEYS.progress));
    expect(LEGAL_STORAGE_KEYS.savedSimulations).toBe(scopedKey(STORAGE_KEYS.savedSimulationIndex));
    expect(LEGAL_STORAGE_KEYS.savedSimulation).toBe(scopedKey('simulation:<id>'));
  });

  it('carry the acp:v1 namespace on every key the privacy policy names', () => {
    for (const key of Object.values(LEGAL_STORAGE_KEYS)) {
      expect(key.startsWith('acp:v1:')).toBe(true);
      expect(plainText(PRIVACY_POLICY)).toContain(key);
    }
  });

  it('names the reserved keys it says it does not write', () => {
    const text = plainText(PRIVACY_POLICY);
    expect(text).toContain(LEGAL_RESERVED_KEYS.scenarioAttempt);
    expect(text).toContain(LEGAL_RESERVED_KEYS.onboardingSeen);
    expect(text).toMatch(/does not write/i);
  });

  it('says where the values live and that they stay in the browser', () => {
    const text = plainText(PRIVACY_POLICY);
    expect(text).toMatch(/localStorage/);
    expect(text).toMatch(/IndexedDB/);
    expect(text).toMatch(/never leaves your browser|stays there/i);
    expect(text).toMatch(/transmits none of them|nothing is transmitted/i);
  });
});

describe('the no-tracking claims', () => {
  const privacy = plainText(PRIVACY_POLICY);

  it('says plainly that no cookies are used', () => {
    expect(privacy).toMatch(/No cookies/i);
    expect(privacy).toMatch(/document\.cookie/);
  });

  it('rules out analytics, third-party scripts and CDN assets by name', () => {
    expect(privacy).toMatch(/No analytics/i);
    expect(privacy).toMatch(/no-third-party-script|third-party script/i);
    expect(privacy).toMatch(/No fonts, icons, images or stylesheets from a CDN/i);
  });

  it('rules out accounts, IP logging and identifiers', () => {
    expect(privacy).toMatch(/No accounts/i);
    expect(privacy).toMatch(/No IP-address logging/i);
    expect(privacy).toMatch(/No fingerprinting/i);
  });

  it('attributes hosting access logs to the provider instead of denying them', () => {
    expect(privacy).toMatch(/hosting provider/i);
    expect(privacy).toMatch(/access logs/i);
    expect(privacy).toMatch(/cannot switch it off|below this code/i);
  });

  it('names the in-app way to delete everything', () => {
    expect(privacy).toMatch(/My Workspace/);
    expect(privacy).toMatch(/Reset all local data/);
    expect(privacy).toMatch(/clear site data/i);
  });
});

describe('the simulation and licence position', () => {
  const terms = plainText(TERMS_AND_CONDITIONS);

  it('repeats the app safety notice and denies creating real resources', () => {
    expect(terms).toContain(SAFETY_NOTICE);
    expect(terms).toMatch(/creates no resources/);
    expect(terms).toMatch(/calls no AWS API|no credentials/i);
  });

  it('describes the software licence from APP rather than inventing one', () => {
    expect(APP.license).toBe('MIT');
    expect(terms).toMatch(/MIT licence|MIT licensed/i);
    expect(terms).toMatch(/without warranty of any kind/i);
    expect(terms).toMatch(/no-warranty|No warranty/i);
  });

  it('states that the project is not affiliated with AWS and attributes the marks', () => {
    expect(terms).toMatch(/not affiliated with, endorsed by, sponsored by or approved by/i);
    expect(terms).toMatch(/trademarks of Amazon\.com, Inc\./);
  });

  it('leaves governing law as an explicit operator placeholder', () => {
    expect(terms).toMatch(/Governing law — operator to complete/);
    expect(terms).toMatch(/Placeholder for the operator:/);
    expect(terms).not.toMatch(/governed by the laws of (?!the operator)/i);
  });
});

describe('document structure', () => {
  it.each(EVERY_DOCUMENT)('%s has sections, one summary and a date', (_label, doc) => {
    expect(doc.sections.length).toBeGreaterThanOrEqual(10);
    expect(doc.summary.length).toBeGreaterThan(40);
    expect(doc.effective.iso).toBe(LEGAL_LAST_UPDATED.iso);
    for (const section of doc.sections) {
      expect(section.paragraphs.length + (section.list?.length ?? 0)).toBeGreaterThan(0);
    }
  });

  it('uses the app name and version rather than a stale hard-coded copy', () => {
    const privacy = plainText(PRIVACY_POLICY);
    expect(privacy).toContain(APP.name);
    expect(privacy).toContain(`version ${APP.version}`);
  });

  it('offers the repository as the contact route, not an invented email', () => {
    const text = plainText(PRIVACY_POLICY);
    const links = PRIVACY_POLICY.sections.flatMap((section) => section.links ?? []);
    expect(links.map((link) => link.href)).toContain(APP.repositoryUrl);
    expect(text).not.toMatch(/[\w.+-]+@[\w-]+\.[a-z]{2,}/i);
  });
});
