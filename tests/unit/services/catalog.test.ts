import { describe, expect, it } from 'vitest';
import { SERVICE_LIBRARY } from '@content/services';
import {
  CATEGORY_LABEL,
  CATEGORY_ORDER,
  SERVICES,
  countByCategory,
  countWithSimulator,
  filterServices,
  getServiceEntry,
  isServiceCategory,
  matchesQuery,
  nearestServiceIds,
} from '@modules/services/catalog';

/** Fails loudly instead of sprinkling non-null assertions through the assertions. */
function requireEntry(id: string) {
  const entry = getServiceEntry(id);
  if (!entry) throw new Error(`expected a library entry for ${id}`);
  return entry;
}

describe('library catalogue', () => {
  it('counts every entry exactly once across the eight categories', () => {
    const counts = countByCategory(SERVICES);
    expect(counts.map((category) => category.id)).toEqual([...CATEGORY_ORDER]);
    const sum = counts.reduce((total, category) => total + category.count, 0);
    expect(sum).toBe(SERVICES.length);
  });

  it('counts the entries that have a console', () => {
    const simulated = SERVICES.filter((entry) => entry.simulatorId !== undefined);
    expect(countWithSimulator(SERVICES)).toBe(simulated.length);
    expect(simulated.length).toBeGreaterThan(0);
  });

  it('matches every token of a query, not the whole phrase only', () => {
    const s3 = requireEntry('s3');
    expect(matchesQuery(s3, 'bucket')).toBe(true);
    expect(matchesQuery(s3, 'SIMPLE storage')).toBe(true);
    expect(matchesQuery(s3, 'bucket quota-that-does-not-exist')).toBe(false);
    expect(matchesQuery(s3, '   ')).toBe(true);
  });

  it('searches key concept terms as well as the one-liner', () => {
    const s3 = requireEntry('s3');
    const conceptTerm = s3.keyConcepts[0].term;
    expect(matchesQuery(s3, conceptTerm)).toBe(true);
  });

  it('filters by category and keeps catalogue order', () => {
    const security = filterServices(SERVICES, { category: 'security' });
    expect(security.length).toBeGreaterThan(1);
    expect(security.every((entry) => entry.category === 'security')).toBe(true);
    const expectedOrder = SERVICE_LIBRARY.filter((entry) => entry.category === 'security');
    expect(security.map((entry) => entry.id)).toEqual(expectedOrder.map((entry) => entry.id));
  });

  it('returns everything for an empty query and nothing for a nonsense one', () => {
    expect(filterServices(SERVICES, { query: '' })).toHaveLength(SERVICES.length);
    expect(filterServices(SERVICES, { query: 'zzzz-not-a-service' })).toHaveLength(0);
  });

  it('rejects category values that are not one of the eight', () => {
    expect(isServiceCategory('security')).toBe(true);
    expect(isServiceCategory('Security')).toBe(false);
    expect(isServiceCategory(null)).toBe(false);
    expect(isServiceCategory('kubernetes')).toBe(false);
  });

  it('looks up entries by id and returns undefined for an unknown id', () => {
    expect(getServiceEntry('s3')?.id).toBe('s3');
    expect(getServiceEntry('not-a-service')).toBeUndefined();
    expect(getServiceEntry(null)).toBeUndefined();
  });

  it('suggests the nearest entries for a misspelled or stale id', () => {
    expect(nearestServiceIds('s')).toContain('s3');
    expect(nearestServiceIds('route53')).toContain('route-53');
    expect(nearestServiceIds('')).toHaveLength(0);
    expect(nearestServiceIds('zzzz-nothing')).toHaveLength(0);
  });

  it('names every category in sentence case', () => {
    for (const category of CATEGORY_ORDER) {
      expect(CATEGORY_LABEL[category]).toMatch(/^[A-Z][a-z]+$/);
    }
  });
});
