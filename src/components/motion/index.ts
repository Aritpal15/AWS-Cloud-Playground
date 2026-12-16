/**
 * `src/components/motion` — the composed motion widgets.
 *
 * These are our versions of the React Bits / 21st.dev patterns, re-cut for this
 * product: one easing curve, four durations, `transform`/`opacity` only, and a
 * static fallback for every one of them under `prefers-reduced-motion: reduce`.
 *
 * ```ts
 * import { SplitHeading, MagneticAction, RevealSequence } from '@components/motion';
 * ```
 */
export { SplitHeading } from './SplitHeading';
export type { SplitHeadingProps } from './SplitHeading';

export { MagneticAction } from './MagneticAction';
export type { MagneticActionProps } from './MagneticAction';

export { SpotlightSurface } from './SpotlightSurface';
export type { SpotlightSurfaceProps } from './SpotlightSurface';

export { CountUp } from './CountUp';
export type { CountUpProps } from './CountUp';

export { CursorHalo } from './CursorHalo';
export type { CursorHaloProps } from './CursorHalo';

export { RevealSequence } from './RevealSequence';
export type { RevealSequenceProps } from './RevealSequence';
