/**
 * Workspace persistence.
 *
 * Owns every read and write of user-authored data:
 *   - preferences (region, motion, density)
 *   - bookmarked AWS services
 *   - learning progress per service and per simulator
 *   - completed scenarios
 *   - saved simulator configurations
 *
 * Two invariants:
 *  1. Nothing leaves the browser.
 *  2. Every value read back from storage is validated with zod before it reaches
 *     React state. Corrupt or hostile data degrades to defaults, never throws.
 */
import { create } from 'zustand';
import { z } from 'zod';
import { STORAGE_KEYS, AWS_REGIONS, SIMULATED_ACCOUNT } from '@lib/constants';
import { parseOrDefault } from '@lib/validation';
import { readLocalJson, writeLocalJson, onStorageQuotaExceeded } from '@lib/storage';
import { createId } from '@lib/ids';
import type { AwsServiceId, SimulatorId } from '@simulation/types';

/* -------------------------------------------------------------------------- */
/* Schemas                                                                    */
/* -------------------------------------------------------------------------- */

export const preferencesSchema = z.object({
  region: z.enum(['us-east-1', 'us-west-2', 'eu-west-1', 'eu-central-1', 'ap-south-1', 'ap-southeast-2']),
  motion: z.enum(['system', 'reduced', 'full']),
  density: z.enum(['comfortable', 'compact']),
  /** How the simulator evaluation rail is shown on first load. */
  showEvaluationOnOpen: z.boolean(),
});
export type Preferences = z.infer<typeof preferencesSchema>;

const bookmarksSchema = z.object({
  services: z.array(z.string()).max(200),
});

const progressSchema = z.object({
  /** serviceId → last opened ISO timestamp */
  servicesVisited: z.record(z.string(), z.string()),
  /** simulatorId → { opens, lastOpenedAt } */
  simulators: z.record(
    z.string(),
    z.object({ opens: z.number().int().nonnegative(), lastOpenedAt: z.string() }),
  ),
  /** serviceId → number of key concepts marked as understood */
  conceptsUnderstood: z.record(z.string(), z.number().int().nonnegative()),
  scenariosCompleted: z.record(
    z.string(),
    z.object({ completedAt: z.string(), score: z.number().min(0).max(100) }),
  ),
});
export type Progress = z.infer<typeof progressSchema>;

const savedSimulationSchema = z.object({
  id: z.string().min(1),
  simulatorId: z.string().min(1),
  name: z.string().min(1).max(80),
  createdAt: z.string(),
  updatedAt: z.string(),
  /** Opaque simulator state; validated by the simulator's own schema on load. */
  state: z.unknown(),
  schemaVersion: z.number().int().positive(),
});
export type SavedSimulationMeta = Omit<z.infer<typeof savedSimulationSchema>, 'state'>;
export type SavedSimulation = z.infer<typeof savedSimulationSchema>;

const savedIndexSchema = z.array(savedSimulationSchema.omit({ state: true })).max(500);

/* -------------------------------------------------------------------------- */
/* Defaults                                                                   */
/* -------------------------------------------------------------------------- */

const DEFAULT_PREFERENCES: Preferences = {
  region: SIMULATED_ACCOUNT.defaultRegion,
  motion: 'system',
  density: 'comfortable',
  showEvaluationOnOpen: true,
};

const DEFAULT_PROGRESS: Progress = {
  servicesVisited: {},
  simulators: {},
  conceptsUnderstood: {},
  scenariosCompleted: {},
};

/* -------------------------------------------------------------------------- */
/* Store                                                                      */
/* -------------------------------------------------------------------------- */

interface WorkspaceState {
  readonly hydrated: boolean;
  readonly storageWarning: string | null;
  readonly preferences: Preferences;
  readonly bookmarkedServices: readonly string[];
  readonly progress: Progress;
  readonly savedSimulations: readonly SavedSimulationMeta[];

  hydrate(): void;
  setPreferences(patch: Partial<Preferences>): void;
  toggleBookmark(serviceId: AwsServiceId): void;
  isBookmarked(serviceId: AwsServiceId): boolean;
  recordSimulatorOpen(simulatorId: SimulatorId): void;
  recordServiceVisit(serviceId: AwsServiceId): void;
  setConceptsUnderstood(serviceId: AwsServiceId, count: number): void;
  recordScenarioResult(scenarioId: string, score: number): void;
  saveSimulation(input: {
    id?: string;
    simulatorId: SimulatorId;
    name: string;
    state: unknown;
    schemaVersion: number;
  }): SavedSimulationMeta | null;
  deleteSimulation(id: string): void;
  renameSimulation(id: string, name: string): void;
  readSimulation(id: string): SavedSimulation | null;
  resetAll(): void;
}

function nowIso(): string {
  return new Date().toISOString();
}

export function regionLabel(code: string): string {
  return AWS_REGIONS.find((region) => region.code === code)?.label ?? code;
}

export const useWorkspace = create<WorkspaceState>((set, get) => ({
  hydrated: false,
  storageWarning: null,
  preferences: DEFAULT_PREFERENCES,
  bookmarkedServices: [],
  progress: DEFAULT_PROGRESS,
  savedSimulations: [],

  hydrate() {
    if (get().hydrated) return;
    const preferences = parseOrDefault(
      preferencesSchema,
      readLocalJson(STORAGE_KEYS.preferences),
      DEFAULT_PREFERENCES,
    );
    const bookmarks = parseOrDefault(
      bookmarksSchema,
      readLocalJson(STORAGE_KEYS.bookmarks),
      { services: [] },
    );
    const progress = parseOrDefault(progressSchema, readLocalJson(STORAGE_KEYS.progress), DEFAULT_PROGRESS);
    const savedSimulations = parseOrDefault(
      savedIndexSchema,
      readLocalJson(STORAGE_KEYS.savedSimulationIndex),
      [],
    );
    set({
      hydrated: true,
      preferences,
      bookmarkedServices: bookmarks.services,
      progress,
      savedSimulations,
    });
  },

  setPreferences(patch) {
    const next = parseOrDefault(
      preferencesSchema,
      { ...get().preferences, ...patch },
      get().preferences,
    );
    set({ preferences: next });
    writeLocalJson(STORAGE_KEYS.preferences, next);
  },

  toggleBookmark(serviceId) {
    const current = get().bookmarkedServices;
    const nextServices = current.includes(serviceId)
      ? current.filter((id) => id !== serviceId)
      : [...current, serviceId];
    set({ bookmarkedServices: nextServices });
    writeLocalJson(STORAGE_KEYS.bookmarks, { services: nextServices });
  },

  isBookmarked(serviceId) {
    return get().bookmarkedServices.includes(serviceId);
  },

  recordSimulatorOpen(simulatorId) {
    const progress = get().progress;
    const existing = progress.simulators[simulatorId];
    const next: Progress = {
      ...progress,
      simulators: {
        ...progress.simulators,
        [simulatorId]: {
          opens: (existing?.opens ?? 0) + 1,
          lastOpenedAt: nowIso(),
        },
      },
    };
    set({ progress: next });
    writeLocalJson(STORAGE_KEYS.progress, next);
  },

  recordServiceVisit(serviceId) {
    const progress = get().progress;
    const next: Progress = {
      ...progress,
      servicesVisited: { ...progress.servicesVisited, [serviceId]: nowIso() },
    };
    set({ progress: next });
    writeLocalJson(STORAGE_KEYS.progress, next);
  },

  setConceptsUnderstood(serviceId, count) {
    const progress = get().progress;
    const next: Progress = {
      ...progress,
      conceptsUnderstood: {
        ...progress.conceptsUnderstood,
        [serviceId]: Math.max(0, Math.trunc(count)),
      },
    };
    set({ progress: next });
    writeLocalJson(STORAGE_KEYS.progress, next);
  },

  recordScenarioResult(scenarioId, score) {
    const progress = get().progress;
    const existing = progress.scenariosCompleted[scenarioId];
    const clamped = Math.min(100, Math.max(0, Math.round(score)));
    // Keep the best score so replaying a scenario never erases a pass.
    if (existing && existing.score >= clamped) return;
    const next: Progress = {
      ...progress,
      scenariosCompleted: {
        ...progress.scenariosCompleted,
        [scenarioId]: { completedAt: nowIso(), score: clamped },
      },
    };
    set({ progress: next });
    writeLocalJson(STORAGE_KEYS.progress, next);
  },

  saveSimulation({ id, simulatorId, name, state, schemaVersion }) {
    const timestamp = nowIso();
    const existing = id ? get().savedSimulations.find((item) => item.id === id) : undefined;
    const meta: SavedSimulationMeta = {
      id: existing?.id ?? id ?? createId('sim'),
      simulatorId,
      name: name.trim().slice(0, 80),
      createdAt: existing?.createdAt ?? timestamp,
      updatedAt: timestamp,
      schemaVersion,
    };

    const record: SavedSimulation = { ...meta, state };
    const serialised = writeLocalJson(STORAGE_KEYS.savedSimulation(meta.id), record);
    if (!serialised) {
      set({ storageWarning: 'Browser storage is full. Delete a saved simulation to free space.' });
      return null;
    }

    const nextIndex = existing
      ? get().savedSimulations.map((item) => (item.id === meta.id ? meta : item))
      : [meta, ...get().savedSimulations];
    const trimmed = nextIndex.slice(0, 200);
    set({ savedSimulations: trimmed, storageWarning: null });
    writeLocalJson(STORAGE_KEYS.savedSimulationIndex, trimmed);
    return meta;
  },

  deleteSimulation(id) {
    const nextIndex = get().savedSimulations.filter((item) => item.id !== id);
    set({ savedSimulations: nextIndex });
    writeLocalJson(STORAGE_KEYS.savedSimulationIndex, nextIndex);
    writeLocalJson(STORAGE_KEYS.savedSimulation(id), null);
  },

  renameSimulation(id, name) {
    const nextIndex = get().savedSimulations.map((item) =>
      item.id === id ? { ...item, name: name.trim().slice(0, 80), updatedAt: nowIso() } : item,
    );
    set({ savedSimulations: nextIndex });
    writeLocalJson(STORAGE_KEYS.savedSimulationIndex, nextIndex);
    const record = get().readSimulation(id);
    if (record) {
      writeLocalJson(STORAGE_KEYS.savedSimulation(id), { ...record, name: name.trim().slice(0, 80) });
    }
  },

  readSimulation(id) {
    const raw = readLocalJson(STORAGE_KEYS.savedSimulation(id));
    const parsed = savedSimulationSchema.safeParse(raw);
    return parsed.success ? parsed.data : null;
  },

  resetAll() {
    const keys = [
      STORAGE_KEYS.preferences,
      STORAGE_KEYS.bookmarks,
      STORAGE_KEYS.progress,
      STORAGE_KEYS.savedSimulationIndex,
    ];
    keys.forEach((key) => writeLocalJson(key, null));
    get().savedSimulations.forEach((item) =>
      writeLocalJson(STORAGE_KEYS.savedSimulation(item.id), null),
    );
    set({
      preferences: DEFAULT_PREFERENCES,
      bookmarkedServices: [],
      progress: DEFAULT_PROGRESS,
      savedSimulations: [],
      storageWarning: null,
    });
  },
}));

/** Surface a storage failure once, in the UI, instead of failing silently. */
onStorageQuotaExceeded(() => {
  useWorkspace.setState({
    storageWarning: 'Browser storage is full. Delete a saved simulation to free space.',
  });
});

export const toggleBookmark = (serviceId: AwsServiceId): void =>
  useWorkspace.getState().toggleBookmark(serviceId);
