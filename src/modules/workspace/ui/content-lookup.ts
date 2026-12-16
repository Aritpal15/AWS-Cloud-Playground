/**
 * Content lookups for the workspace.
 *
 * Saved simulations, bookmarks and concept counters are persisted by id only, so
 * the workspace resolves the human name at render time from the library entries.
 * An id that no longer exists in the content is returned as `undefined` and the
 * caller decides whether to show the raw id or skip the row.
 */
import { SERVICE_LIBRARY, getService } from '@content/services';
import { AWS_SERVICE_IDS } from '@content/types';
import type { ContentServiceId, ServiceCategory, ServiceEntry } from '@content/types';

/** Interface labels for the eight categories. Kept here so this module owns no
 *  rendering knowledge of the library while still naming a category in a row. */
const CATEGORY_LABEL: Readonly<Record<ServiceCategory, string>> = {
  storage: 'Storage',
  compute: 'Compute',
  network: 'Network',
  security: 'Security',
  database: 'Database',
  integration: 'Integration',
  observability: 'Observability',
  management: 'Management',
};

export function categoryLabel(category: ServiceCategory): string {
  return CATEGORY_LABEL[category];
}

const BY_SIMULATOR: ReadonlyMap<string, ServiceEntry> = new Map(
  SERVICE_LIBRARY.filter((entry) => entry.simulatorId !== undefined).map((entry) => [
    entry.simulatorId as string,
    entry,
  ]),
);

export function isContentServiceId(value: string): value is ContentServiceId {
  return (AWS_SERVICE_IDS as readonly string[]).includes(value);
}

export function serviceEntry(serviceId: string): ServiceEntry | undefined {
  return isContentServiceId(serviceId) ? getService(serviceId) : undefined;
}

/** The library entry that a saved simulation belongs to, via its simulator id. */
export function serviceForSimulator(simulatorId: string): ServiceEntry | undefined {
  return BY_SIMULATOR.get(simulatorId);
}

/** `s3` → `S3`, and an unknown id stays as it was stored rather than vanishing. */
export function simulatorLabel(simulatorId: string): string {
  return serviceForSimulator(simulatorId)?.shortName ?? simulatorId;
}

export function conceptTotal(serviceId: string): number {
  return serviceEntry(serviceId)?.keyConcepts.length ?? 0;
}
