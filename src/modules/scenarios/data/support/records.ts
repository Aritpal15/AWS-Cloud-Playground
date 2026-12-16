/**
 * Tolerant readers and patches for simulator state.
 *
 * The scenario engine is deliberately simulator-agnostic: a check receives
 * `unknown`. These helpers are the one place that turns that `unknown` into
 * readable records, and the one place that writes a scenario's starting state
 * without dropping fields the simulator owns.
 *
 * Two rules keep this honest:
 *  - A reader never throws and never guesses: a missing or wrongly typed value
 *    reads as `null`, an empty list or `false`, so a scenario fails a check
 *    instead of crashing the runner.
 *  - A patch always spreads the original record, so a field added to a
 *    simulator tomorrow survives every scenario written today.
 */

export type JsonRecord = Readonly<Record<string, unknown>>;

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function readString(source: unknown, key: string): string | null {
  if (!isRecord(source)) return null;
  const value = source[key];
  return typeof value === 'string' ? value : null;
}

export function readNumber(source: unknown, key: string): number | null {
  if (!isRecord(source)) return null;
  const value = source[key];
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

export function readBoolean(source: unknown, key: string): boolean | null {
  if (!isRecord(source)) return null;
  const value = source[key];
  return typeof value === 'boolean' ? value : null;
}

export function readRecord(source: unknown, key: string): Record<string, unknown> | null {
  if (!isRecord(source)) return null;
  const value = source[key];
  return isRecord(value) ? value : null;
}

/** A list of plain records; anything that is not an object is dropped. */
export function readRecords(source: unknown, key: string): readonly Record<string, unknown>[] {
  if (!isRecord(source)) return [];
  const value = source[key];
  if (!Array.isArray(value)) return [];
  return value.filter(isRecord);
}

/** IDs of the records in a list field, for scenarios that talk about resources. */
export function idsOf(source: unknown, key: string): readonly string[] {
  return readRecords(source, key)
    .map((record) => readString(record, 'id'))
    .filter((id): id is string => id !== null);
}

/**
 * Copy one record with some fields replaced. Everything else is preserved,
 * including fields this module has never heard of.
 */
export function patch(source: JsonRecord, changes: JsonRecord): Record<string, unknown> {
  return { ...source, ...changes };
}

/** Copy a state with one list field mapped item by item. */
export function mapList(
  state: unknown,
  key: string,
  mapper: (item: Record<string, unknown>, index: number) => Record<string, unknown>,
): Record<string, unknown> {
  const base = isRecord(state) ? { ...state } : {};
  const value = base[key];
  // `Array.isArray` narrows an `unknown` to `any[]`, so the list is re-typed
  // before use: the mapper's contract is unknown in, record out.
  const items: readonly unknown[] = Array.isArray(value) ? [...(value as readonly unknown[])] : [];
  return {
    ...base,
    [key]: items.map((item, index) => (isRecord(item) ? mapper(item, index) : item)),
  };
}

/** Copy a state with one list field replaced wholesale. */
export function replaceList(
  state: unknown,
  key: string,
  items: readonly unknown[],
): Record<string, unknown> {
  const base = isRecord(state) ? { ...state } : {};
  return { ...base, [key]: items };
}

/** The record in a list field whose `id` matches, or `null`. */
export function findById(
  source: unknown,
  key: string,
  id: string,
): Record<string, unknown> | null {
  return readRecords(source, key).find((record) => readString(record, 'id') === id) ?? null;
}

/** Every record in a list field with a matching string field value. */
export function filterBy(
  source: unknown,
  key: string,
  field: string,
  value: string,
): readonly Record<string, unknown>[] {
  return readRecords(source, key).filter((record) => readString(record, field) === value);
}
