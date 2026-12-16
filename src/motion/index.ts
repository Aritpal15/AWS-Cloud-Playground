/**
 * `src/motion` — the public surface.
 *
 * GSAP + Lenis live here and nowhere else. `src/modules`, `src/components` and
 * `src/app` import from `@motion` only; `src/three` may import `@motion` and
 * `@lib`; `src/motion` may import `@lib` and never a module or the app.
 */
export {
  DURATION,
  DURATION_MS,
  REVEAL,
  STAGGER,
  STORM_EASE_CSS,
  STORM_EASE_IN_CSS,
  STORM_EASE_POINTS,
  clamp,
  parseCubicBezier,
  readMotionTokens,
  toCustomEaseData,
} from './tokens';
export type { CubicBezierPoints, MotionTokens } from './tokens';

export {
  REDUCED_MOTION_QUERY,
  isReducedMotion,
  resetReducedMotionCache,
  subscribeReducedMotion,
  withMotionPreference,
} from './reducedMotion';
export type { ReducedMotionListener } from './reducedMotion';

export { useReducedMotionState } from './useReducedMotionState';

export {
  STORM_EASE_NAME,
  ScrollTrigger,
  createTimeline,
  ensureRegistered,
  getMotionTokens,
  getStormEase,
  getStormInEase,
  gsap,
} from './gsap';

export { useGsapContext } from './useGsapContext';
export type { GsapContextApi, GsapSetup, UseGsapContextOptions } from './useGsapContext';

export { useScrollAnimation } from './useScrollAnimation';
export type { ScrollAnimationOptions } from './useScrollAnimation';

export { collectElements, revealIn, revealOnEnter, revealVars } from './reveal';
export type {
  RevealDirection,
  RevealOnEnterOptions,
  RevealOptions,
  RevealTarget,
} from './reveal';

export {
  createLayeredSection,
  createSectionParallax,
  createSectionProgress,
  killSectionsByIdPrefix,
  refreshSections,
} from './sectionTransition';
export type {
  LayeredSectionOptions,
  MotionEffect,
  SectionParallaxOptions,
  SectionProgressOptions,
} from './sectionTransition';

export {
  getSmoothScroll,
  refreshSmoothScroll,
  scrollToTarget,
  useScrollRefresh,
  useSmoothScroll,
} from './useSmoothScroll';
export type { SmoothScrollHandle, SmoothScrollOptions } from './useSmoothScroll';

export { useScrollProgress } from './useScrollProgress';
export type { ScrollProgressOptions, ScrollProgressResult } from './useScrollProgress';

export { useInView } from './useInView';
export type { InViewOptions, InViewResult } from './useInView';
