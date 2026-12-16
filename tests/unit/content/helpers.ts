/**
 * Small traversal helpers shared by the content tests.
 *
 * The voice checks have to look at every authored string, including ones nested
 * inside arrays of objects, so they walk the value instead of naming each field.
 */

export interface StringOccurrence {
  readonly path: string;
  readonly value: string;
}

/**
 * Collects every string leaf of a JSON-shaped value together with a readable
 * path, so a failure message can point at the exact field.
 */
export function collectStrings(value: unknown, path = '$'): readonly StringOccurrence[] {
  if (typeof value === 'string') {
    return [{ path, value }];
  }
  if (Array.isArray(value)) {
    return (value as readonly unknown[]).flatMap((item, index) =>
      collectStrings(item, `${path}[${index}]`),
    );
  }
  if (typeof value === 'object' && value !== null) {
    return Object.entries(value as Readonly<Record<string, unknown>>).flatMap(([key, child]) =>
      collectStrings(child, `${path}.${key}`),
    );
  }
  return [];
}
