/**
 * Storage boundary.
 *
 * Two rules govern this file:
 *  1. Nothing the user authored leaves the browser. There is no network call.
 *  2. Untrusted data is validated by the caller before it reaches application
 *     state; this layer only guarantees the read/write mechanics are safe and
 *     never throw.
 *
 * localStorage is used for small preference blobs, IndexedDB for saved
 * simulations. Both degrade to an in-memory map when the browser refuses access
 * (private mode, disabled storage, exhausted quota) so the app keeps working.
 */
import { get as idbGet, set as idbSet, del as idbDel, keys as idbKeys } from 'idb-keyval';

const NAMESPACE = 'acp:v1';
const memoryFallback = new Map<string, string>();

let localStorageAvailable: boolean | null = null;
let quotaWarningShown = false;
const quotaListeners = new Set<() => void>();

export function onStorageQuotaExceeded(listener: () => void): () => void {
  quotaListeners.add(listener);
  return () => quotaListeners.delete(listener);
}

function notifyQuota(): void {
  if (quotaWarningShown) return;
  quotaWarningShown = true;
  quotaListeners.forEach((listener) => listener());
}

export function scopedKey(key: string): string {
  return `${NAMESPACE}:${key}`;
}

function getLocalStorage(): Storage | null {
  if (localStorageAvailable === false) return null;
  try {
    const probe = '__acp_probe__';
    window.localStorage.setItem(probe, '1');
    window.localStorage.removeItem(probe);
    localStorageAvailable = true;
    return window.localStorage;
  } catch {
    localStorageAvailable = false;
    return null;
  }
}

export function isStorageAvailable(): boolean {
  return getLocalStorage() !== null;
}

/** Read and parse a JSON value. Returns `undefined` for absent or corrupt data. */
export function readLocalJson(key: string): unknown {
  const store = getLocalStorage();
  const scoped = scopedKey(key);
  let raw: string | null = null;
  try {
    raw = store ? store.getItem(scoped) : (memoryFallback.get(scoped) ?? null);
  } catch {
    raw = memoryFallback.get(scoped) ?? null;
  }
  if (raw === null) return undefined;
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    // Corrupt payloads are dropped rather than surfaced as a crash.
    return undefined;
  }
}

export function writeLocalJson(key: string, value: unknown): boolean {
  const scoped = scopedKey(key);
  let serialised: string;
  try {
    serialised = JSON.stringify(value);
  } catch {
    return false;
  }
  const store = getLocalStorage();
  if (!store) {
    memoryFallback.set(scoped, serialised);
    return true;
  }
  try {
    store.setItem(scoped, serialised);
    return true;
  } catch {
    // Safari throws QuotaExceededError; keep the session usable in memory.
    memoryFallback.set(scoped, serialised);
    notifyQuota();
    return false;
  }
}

export function removeLocal(key: string): void {
  const scoped = scopedKey(key);
  memoryFallback.delete(scoped);
  try {
    getLocalStorage()?.removeItem(scoped);
  } catch {
    /* no-op: the in-memory mirror is already gone */
  }
}

/* -------------------------------------------------------------------------- */
/* IndexedDB-backed document store (saved simulations)                        */
/* -------------------------------------------------------------------------- */

export async function writeDocument(id: string, value: unknown): Promise<boolean> {
  try {
    await idbSet(scopedKey(id), value);
    return true;
  } catch {
    try {
      writeLocalJson(`doc:${id}`, value);
      notifyQuota();
      return true;
    } catch {
      return false;
    }
  }
}

export async function readDocument(id: string): Promise<unknown> {
  try {
    const value = await idbGet<unknown>(scopedKey(id));
    if (value !== undefined) return value;
  } catch {
    /* fall through to localStorage */
  }
  return readLocalJson(`doc:${id}`);
}

export async function deleteDocument(id: string): Promise<void> {
  try {
    await idbDel(scopedKey(id));
  } catch {
    /* ignore */
  }
  removeLocal(`doc:${id}`);
}

export async function listDocuments(): Promise<string[]> {
  try {
    const allKeys = await idbKeys();
    return allKeys
      .map(String)
      .filter((key) => key.startsWith(`${NAMESPACE}:`))
      .map((key) => key.slice(NAMESPACE.length + 1));
  } catch {
    return [];
  }
}

/** Test-only hook so storage-dependent suites start from a clean slate. */
export function __resetStorageForTests(): void {
  memoryFallback.clear();
  localStorageAvailable = null;
  quotaWarningShown = false;
  try {
    window.localStorage.clear();
  } catch {
    /* ignore */
  }
}
