/**
 * Library catalogue adapter.
 *
 * The authored entries live in `src/content/services` and know nothing about the
 * browse UI. This module is the seam: it orders the categories, builds the
 * search haystack once per entry, and answers the two questions the pages ask
 * ("which entries match this query" and "how many are in each category").
 *
 * Everything here is pure, so the filtering rules are unit-tested without a DOM.
 */
import { SERVICE_LIBRARY, getService } from '@content/services';
import { AWS_SERVICE_IDS } from '@content/types';
import type { ContentServiceId, Difficulty, ServiceCategory, ServiceEntry } from '@content/types';

/** Reading order for the category index: data first, then traffic, then people. */
export const CATEGORY_ORDER: readonly ServiceCategory[] = [
  'storage',
  'compute',
  'network',
  'security',
  'database',
  'integration',
  'observability',
  'management',
];

export const CATEGORY_LABEL: Readonly<Record<ServiceCategory, string>> = {
  storage: 'Storage',
  compute: 'Compute',
  network: 'Network',
  security: 'Security',
  database: 'Database',
  integration: 'Integration',
  observability: 'Observability',
  management: 'Management',
};

export const CATEGORY_DESCRIPTION: Readonly<Record<ServiceCategory, string>> = {
  storage: 'Where objects, blocks and files live',
  compute: 'Machines and the containers that run on them',
  network: 'Addresses, routing and the edges that front them',
  security: 'Who is allowed to do what, and with which key',
  database: 'Managed engines and the tables inside them',
  integration: 'Queues, topics and functions that connect services',
  observability: 'The metrics, logs and traces you read at 03:00',
  management: 'Accounts, configuration and cost control',
};

export const DIFFICULTY_LABEL: Readonly<Record<Difficulty, string>> = {
  foundation: 'Foundation',
  intermediate: 'Intermediate',
  advanced: 'Advanced',
};

export interface CategoryCount {
  readonly id: ServiceCategory;
  readonly label: string;
  readonly description: string;
  readonly count: number;
}

export function isServiceCategory(value: string | null | undefined): value is ServiceCategory {
  return value != null && (CATEGORY_ORDER as readonly string[]).includes(value);
}

export function isContentServiceId(value: string | null | undefined): value is ContentServiceId {
  return value != null && (AWS_SERVICE_IDS as readonly string[]).includes(value);
}

/** Safe lookup: `getService` only accepts a known id, addresses are arbitrary strings. */
export function getServiceEntry(id: string | null | undefined): ServiceEntry | undefined {
  if (!isContentServiceId(id)) return undefined;
  return getService(id);
}

export const SERVICES: readonly ServiceEntry[] = SERVICE_LIBRARY;

/**
 * One lower-cased haystack per entry. Built once at module load: the library is
 * static, so re-deriving this on every keystroke would be wasted work.
 */
const HAYSTACKS: ReadonlyMap<string, string> = new Map(
  SERVICE_LIBRARY.map((entry) => [
    entry.id,
    [
      entry.name,
      entry.shortName,
      entry.category,
      CATEGORY_LABEL[entry.category],
      entry.oneLiner,
      ...entry.keyConcepts.map((concept) => concept.term),
      ...entry.keyConcepts.map((concept) => concept.definition),
    ]
      .join(' ')
      .toLowerCase(),
  ]),
);

/** Every token in the query must appear somewhere in the entry. */
export function matchesQuery(entry: ServiceEntry, query: string): boolean {
  const tokens = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return true;
  const haystack = HAYSTACKS.get(entry.id) ?? '';
  return tokens.every((token) => haystack.includes(token));
}

export interface LibraryQuery {
  readonly query?: string;
  readonly category?: ServiceCategory | null;
}

/** The filtered list, in catalogue order. Pure, so a `useMemo` around it is cheap. */
export function filterServices(
  services: readonly ServiceEntry[],
  { query = '', category = null }: LibraryQuery,
): readonly ServiceEntry[] {
  return services.filter(
    (entry) => (category === null || entry.category === category) && matchesQuery(entry, query),
  );
}

export function countByCategory(services: readonly ServiceEntry[]): readonly CategoryCount[] {
  return CATEGORY_ORDER.map((id) => ({
    id,
    label: CATEGORY_LABEL[id],
    description: CATEGORY_DESCRIPTION[id],
    count: services.filter((entry) => entry.category === id).length,
  }));
}

export function countWithSimulator(services: readonly ServiceEntry[]): number {
  return services.filter((entry) => entry.simulatorId !== undefined).length;
}

/** Letters and digits only, so `route53` finds `route-53` and `S3` finds `s-3`. */
function normaliseId(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]/g, '');
}

/** Entries that start with the query, for the not-found suggestion. */
export function nearestServiceIds(query: string, limit = 3): readonly ContentServiceId[] {
  const needle = query.trim().toLowerCase();
  const flatNeedle = normaliseId(needle);
  if (needle.length === 0) return [];

  const scored = SERVICE_LIBRARY.map((entry) => {
    const id = entry.id.toLowerCase();
    const short = entry.shortName.toLowerCase();
    const name = entry.name.toLowerCase();
    const flatId = normaliseId(id);
    const flatShort = normaliseId(short);
    let score = 0;
    if (id === needle || short === needle) score = 5;
    else if (flatId === flatNeedle || flatShort === flatNeedle) score = 4;
    else if (id.startsWith(needle) || short.startsWith(needle)) score = 3;
    else if (flatId.startsWith(flatNeedle) || flatShort.startsWith(flatNeedle)) score = 3;
    else if (name.includes(needle)) score = 2;
    else if (needle.includes(id) || needle.includes(short)) score = 1;
    else if (flatNeedle.includes(flatId) || flatNeedle.includes(flatShort)) score = 1;
    return { id: entry.id, score };
  })
    .filter((item) => item.score > 0)
    .sort((a, b) => b.score - a.score);

  return scored.slice(0, limit).map((item) => item.id);
}
