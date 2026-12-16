import type { ConceptEntry, ContentServiceId } from '../types';
import { AWS_SERVICE_IDS } from '../types';
import { networkConcepts } from './network';
import { securityConcepts } from './security';
import { storageConcepts } from './storage';
import { platformConcepts } from './platform';

/**
 * The glossary, in reading order: network foundations, access control, object
 * storage, then the platform behaviours that show up in the simulators.
 */
export const CONCEPT_GLOSSARY: readonly ConceptEntry[] = [
  ...networkConcepts,
  ...securityConcepts,
  ...storageConcepts,
  ...platformConcepts,
];

/** Number of glossary entries, for the library header count. */
export const CONCEPT_COUNT = CONCEPT_GLOSSARY.length;

/** Lookup by id. Concept ids are lower-case kebab-case strings. */
export const CONCEPT_BY_ID: ReadonlyMap<string, ConceptEntry> = new Map(
  CONCEPT_GLOSSARY.map((entry) => [entry.id, entry] as const),
);

/** Returns the glossary entry for an id, or `undefined` when it does not exist. */
export function getConcept(id: string): ConceptEntry | undefined {
  return CONCEPT_BY_ID.get(id);
}

/**
 * Reverse index: which glossary entries a service page should surface. Built from
 * `relatedServiceIds`, so a concept only mentions services that exist.
 */
export const CONCEPTS_FOR_SERVICE: ReadonlyMap<ContentServiceId, readonly ConceptEntry[]> = new Map(
  AWS_SERVICE_IDS.map(
    (serviceId) =>
      [
        serviceId,
        CONCEPT_GLOSSARY.filter((entry) => entry.relatedServiceIds.includes(serviceId)),
      ] as const,
  ),
);
