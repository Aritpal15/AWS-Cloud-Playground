/**
 * React view of the motion preference, re-evaluated when the OS setting
 * changes. Built on `reducedMotion.ts` so there is still exactly one
 * `matchMedia` subscription in the app.
 */
import { useSyncExternalStore } from 'react';

import { isReducedMotion, subscribeReducedMotion } from './reducedMotion';

/**
 * Read the preference as an external store rather than mirroring it into state
 * from an effect: the store already notifies on change, so this needs no effect,
 * no second render on mount, and no risk of a stale first frame.
 */
export function useReducedMotionState(): boolean {
  return useSyncExternalStore(subscribeReducedMotion, isReducedMotion, () => false);
}
