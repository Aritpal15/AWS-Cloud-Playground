import {
  CONTENT_SCHEMA_VERSION,
  PLACEHOLDER_PATTERNS,
  conceptEntrySchema,
  isAwsDocumentationUrl,
} from '@content/types';
import {
  CONCEPT_BY_ID,
  CONCEPT_COUNT,
  CONCEPT_GLOSSARY,
  CONCEPTS_FOR_SERVICE,
  getConcept,
} from '@content/concepts';
import { SERVICE_BY_ID } from '@content/services';
import { collectStrings } from './helpers';

describe('concepts glossary schema', () => {
  it.each(CONCEPT_GLOSSARY.map((entry) => ({ id: entry.id, entry })))(
    '$id matches the ConceptEntry schema',
    ({ entry }) => {
      const result = conceptEntrySchema.safeParse(entry);
      const issues = result.success
        ? []
        : result.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`);
      expect(issues).toEqual([]);
    },
  );

  it('holds between 15 and 25 entries', () => {
    expect(CONCEPT_COUNT).toBeGreaterThanOrEqual(15);
    expect(CONCEPT_COUNT).toBeLessThanOrEqual(25);
    expect(CONCEPT_COUNT).toBe(24);
  });

  it('stamps every entry with the current schemaVersion', () => {
    for (const entry of CONCEPT_GLOSSARY) {
      expect(entry.schemaVersion).toBe(CONTENT_SCHEMA_VERSION);
    }
  });

  it('has unique lower-case kebab-case ids', () => {
    const ids = CONCEPT_GLOSSARY.map((entry) => entry.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) {
      expect(id).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
    }
    expect(CONCEPT_BY_ID.size).toBe(CONCEPT_COUNT);
  });

  it('resolves every relatedServiceIds reference to a real service entry', () => {
    for (const entry of CONCEPT_GLOSSARY) {
      expect(entry.relatedServiceIds.length).toBeGreaterThan(0);
      for (const serviceId of entry.relatedServiceIds) {
        expect(SERVICE_BY_ID.get(serviceId), `${entry.id} -> ${serviceId}`).toBeDefined();
      }
      expect(
        new Set(entry.relatedServiceIds).size,
        `${entry.id} repeats a related service`,
      ).toBe(entry.relatedServiceIds.length);
    }
  });

  it('points every docsUrl at https on an AWS documentation host', () => {
    for (const entry of CONCEPT_GLOSSARY) {
      expect(isAwsDocumentationUrl(entry.docsUrl), `${entry.id}: ${entry.docsUrl}`).toBe(true);
    }
  });

  it('contains no placeholder text anywhere', () => {
    const offenders: string[] = [];
    for (const entry of CONCEPT_GLOSSARY) {
      for (const occurrence of collectStrings(entry)) {
        for (const pattern of PLACEHOLDER_PATTERNS) {
          if (pattern.test(occurrence.value)) {
            offenders.push(`${occurrence.path} matched ${pattern}: ${occurrence.value}`);
          }
        }
      }
    }
    expect(offenders).toEqual([]);
  });

  it('builds a reverse index that mentions every service and every concept', () => {
    expect(CONCEPTS_FOR_SERVICE.size).toBe(SERVICE_BY_ID.size);
    const seen = new Set<string>();
    for (const [serviceId, entries] of CONCEPTS_FOR_SERVICE) {
      expect(SERVICE_BY_ID.get(serviceId), serviceId).toBeDefined();
      for (const entry of entries) {
        expect(entry.relatedServiceIds).toContain(serviceId);
        seen.add(entry.id);
      }
    }
    expect(seen.size).toBe(CONCEPT_COUNT);
    expect(getConcept('security-group-vs-nacl')?.id).toBe('security-group-vs-nacl');
    expect(getConcept('does-not-exist')).toBeUndefined();
  });
});
