import { useId } from 'react';

/**
 * Shared id plumbing for form controls.
 *
 * Every control that shows a label, a hint and an error must wire
 * `aria-describedby` to the hint and the error, and `aria-invalid` to the error
 * state. Doing this in one place is what keeps `Field`, `TextInput`, `Select`
 * and `NumberInput` announcing the same thing to assistive technology.
 */
export interface FieldIdSet {
  readonly controlId: string;
  readonly hintId: string;
  readonly errorId: string;
  /** Space-separated id list for `aria-describedby`, or `undefined` when empty. */
  readonly describedBy: string | undefined;
  readonly invalid: boolean;
}

export function useFieldIds(
  explicitId: string | undefined,
  hint: string | undefined,
  error: string | undefined,
): FieldIdSet {
  const generated = useId();
  const controlId = explicitId ?? `acp-field-${generated}`;
  const hintId = `${controlId}-hint`;
  const errorId = `${controlId}-error`;
  const describedBy =
    [hint ? hintId : undefined, error ? errorId : undefined].filter(Boolean).join(' ') || undefined;

  return {
    controlId,
    hintId,
    errorId,
    describedBy,
    invalid: Boolean(error),
  };
}
