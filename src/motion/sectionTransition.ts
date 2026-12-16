/**
 * Section transitions for the Explore journey.
 *
 * Three primitives, all scroll-*linked* and never scroll-*hijacking*:
 *
 *  - `createSectionProgress` — a passive reader (altitude strip, readouts).
 *  - `createSectionParallax` — a layer drifts a little behind its section.
 *  - `createLayeredSection` — the strata cross-fade as the section travels.
 *
 * Hard rules baked in here:
 *  - no `snap`, anywhere, ever — the wheel keeps its own authority;
 *  - no `ease` other than `none` on a scrubbed tween, so scroll position and
 *    visual position stay 1:1;
 *  - pinning is opt-in, one per journey, and `pinSpacing` is always on so the
 *    document height never changes under the reader;
 *  - under `prefers-reduced-motion: reduce` every helper returns an inert
 *    handle and leaves the DOM in its final layout.
 *
 * Use these inside `useGsapContext()` so their ScrollTriggers are reverted on
 * unmount; each handle also exposes `kill()` for imperative teardown.
 */
import { ScrollTrigger, gsap } from './gsap';
import { isReducedMotion } from './reducedMotion';

export interface MotionEffect {
  /** `false` when reduced motion (or a missing element) cancelled the effect. */
  readonly active: boolean;
  /** Idempotent. Kills the trigger and reverts the inline styles it wrote. */
  kill: () => void;
}

const INERT: MotionEffect = { active: false, kill: () => undefined };

export interface SectionProgressOptions {
  trigger: Element | null;
  start?: string;
  end?: string;
  /** Progress 0→1, direction 1 = scrolling down. Called at most once a frame. */
  onProgress?: (progress: number, direction: 1 | -1) => void;
  id?: string;
}

/**
 * Passive section progress: no animation, no pinning, no layout effect.
 * Used by the altitude strip, which writes a CSS custom property from here
 * rather than re-rendering React on every frame.
 */
export function createSectionProgress(options: SectionProgressOptions): MotionEffect {
  const { trigger, start = 'top bottom', end = 'bottom top', onProgress, id } = options;
  if (!trigger || isReducedMotion()) return INERT;

  const triggerInstance = ScrollTrigger.create({
    trigger,
    start,
    end,
    ...(id ? { id } : {}),
    onUpdate: (self) => onProgress?.(self.progress, self.direction === -1 ? -1 : 1),
  });

  return {
    active: true,
    kill: () => triggerInstance.kill(),
  };
}

export interface SectionParallaxOptions {
  /** The section that owns the scroll range. */
  trigger: Element | null;
  /** The decorative layer that drifts. Must not contain interactive content. */
  layer: Element | null;
  /** Total travel in px across the whole section. Keep it under ~96. */
  distance?: number;
  start?: string;
  end?: string;
  /** Seconds of catch-up; keeps the parallax from shaking on trackpads. */
  scrub?: number;
  id?: string;
}

/**
 * Parallax: the layer starts `distance / 2` below its resting place and drifts
 * to `-distance / 2`. `transform` only — the section's layout never moves.
 */
export function createSectionParallax(options: SectionParallaxOptions): MotionEffect {
  const {
    trigger,
    layer,
    distance = 64,
    start = 'top bottom',
    end = 'bottom top',
    scrub = 0.8,
    id,
  } = options;

  if (!trigger || !layer || isReducedMotion()) {
    // Leave nothing behind: a previous run may have left a transform inline.
    if (layer) gsap.set(layer, { clearProps: 'transform' });
    return INERT;
  }

  const half = Math.min(Math.abs(distance), 96) / 2;
  const tween = gsap.fromTo(
    layer,
    { y: half },
    {
      y: -half,
      ease: 'none',
      scrollTrigger: {
        trigger,
        start,
        end,
        scrub,
        ...(id ? { id } : {}),
        invalidateOnRefresh: true,
      },
    },
  );

  return {
    active: true,
    kill: () => {
      tween.scrollTrigger?.kill();
      tween.kill();
      gsap.set(layer, { clearProps: 'transform' });
    },
  };
}

export interface LayeredSectionOptions {
  trigger: Element | null;
  /** The strata, in reading order. Later layers start as earlier ones settle. */
  layers: readonly Element[];
  start?: string;
  end?: string;
  scrub?: number;
  /**
   * Pin the stage while the layers cross-fade. Opt-in, at most once per
   * journey. Never combined with snapping.
   */
  pin?: boolean;
  /** Element to pin; defaults to the trigger. */
  stage?: Element | null;
  /** Seconds of catch-up. */
  id?: string;
}

/**
 * Layered cross-fade across a section's scroll range.
 *
 * Each layer fades and rises ≤ 16px into place while the previous one dims —
 * one continuous gesture scrubbed by the reader, not a sequence of timed
 * animations. Nothing is hidden from assistive technology by this helper: it
 * only writes opacity and transform.
 */
export function createLayeredSection(options: LayeredSectionOptions): MotionEffect {
  const {
    trigger,
    layers,
    start = 'top 75%',
    end = 'bottom 60%',
    scrub = 0.9,
    pin = false,
    stage,
    id,
  } = options;

  const visibleLayers = layers.filter((layer): layer is Element => Boolean(layer));
  if (!trigger || visibleLayers.length === 0 || isReducedMotion()) {
    for (const layer of visibleLayers) gsap.set(layer, { clearProps: 'transform,opacity' });
    return INERT;
  }

  const timeline = gsap.timeline({
    defaults: { ease: 'none' }, // scrubbed: scroll position is the only clock
    scrollTrigger: {
      trigger,
      start,
      end,
      scrub,
      pin: pin ? (stage ?? trigger) : false,
      pinSpacing: true,
      ...(id ? { id } : {}),
      invalidateOnRefresh: true,
    },
  });

  const step = 1;
  const overlap = 0.35;

  visibleLayers.forEach((layer, index) => {
    timeline.fromTo(
      layer,
      { opacity: index === 0 ? 1 : 0, y: index === 0 ? 0 : 16 },
      {
        opacity: 1,
        y: 0,
        duration: step,
        immediateRender: false,
      },
      index === 0 ? 0 : index * (step - overlap),
    );
  });

  return {
    active: true,
    kill: () => {
      timeline.scrollTrigger?.kill();
      timeline.kill();
      for (const layer of visibleLayers) gsap.set(layer, { clearProps: 'transform,opacity' });
    },
  };
}

let refreshHandle = 0;

/**
 * Recompute every trigger after a route change, a font swap or an image load.
 * Coalesced to one refresh per frame so a burst of layout changes costs one
 * measurement pass rather than one per change.
 */
export function refreshSections(): void {
  if (typeof window === 'undefined') return;
  if (refreshHandle) cancelAnimationFrame(refreshHandle);
  refreshHandle = window.requestAnimationFrame(() => {
    refreshHandle = 0;
    ScrollTrigger.refresh();
  });
}

/** Kill triggers whose id starts with `prefix`. Used on route teardown. */
export function killSectionsByIdPrefix(prefix: string): void {
  for (const trigger of ScrollTrigger.getAll()) {
    const triggerId = trigger.vars.id;
    if (typeof triggerId === 'string' && triggerId.startsWith(prefix)) trigger.kill();
  }
}
