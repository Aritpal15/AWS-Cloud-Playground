/**
 * The single GSAP registration point.
 *
 * Nothing else in the codebase may call `gsap.registerPlugin`. Every plugin
 * registered here is a free plugin shipped in the public `gsap` package — no
 * Club-only, token-gated or trial plugin is allowed in this project.
 *
 * Registered:
 *  - `ScrollTrigger` — scroll-linked reveals, the altitude strip, hero parallax.
 *  - `CustomEase`    — so the GSAP timeline uses the *same* curve as CSS
 *                      (`--ease-storm`). GSAP cannot parse `cubic-bezier()`.
 *
 * Deliberately *not* registered: SplitText (500KB+, and the heading splitter is
 * ours), DrawSVG, MotionPath, ScrambleText, ScrollSmoother (Lenis owns scroll).
 */
import { gsap } from 'gsap';
import { CustomEase } from 'gsap/CustomEase';
import { ScrollTrigger } from 'gsap/ScrollTrigger';

import {
  DURATION,
  STORM_EASE_CSS,
  readMotionTokens,
  toCustomEaseData,
  type MotionTokens,
} from './tokens';

export { gsap, ScrollTrigger };
export type { MotionTokens };

/** Name of the shared ease once CustomEase has registered it. */
export const STORM_EASE_NAME = 'storm';

/** Fallback ease used if CustomEase is unavailable for any reason. */
const FALLBACK_EASE = 'power3.out';

type EaseLike = string | ((progress: number) => number);

let easeRegistered = false;
let scrollTriggerRegistered = false;
let tokens: MotionTokens | null = null;
let stormEase: EaseLike = FALLBACK_EASE;

/**
 * Live motion tokens. Read once per session from the cascade; `tokens.css` is
 * still the authority, this just avoids re-reading computed style on each call.
 */
export function getMotionTokens(): MotionTokens {
  if (!tokens) tokens = readMotionTokens();
  return tokens;
}

/** The project's single easing curve, as a value GSAP accepts. */
export function getStormEase(): EaseLike {
  ensureRegistered();
  return stormEase;
}

/** The exit curve (`--ease-storm-in`) — only for an element leaving. */
export function getStormInEase(): string {
  return `${STORM_EASE_NAME}-in`;
}

/**
 * Create a project-default timeline whose children inherit the storm ease and
 * never snap, and which is always created inside the caller's `gsap.context()`.
 */
export function createTimeline(vars: gsap.TimelineVars = {}): gsap.core.Timeline {
  ensureRegistered();
  return gsap.timeline({
    defaults: { ease: getStormEase(), duration: DURATION.scene },
    ...vars,
  });
}

/**
 * Register plugins exactly once.
 *
 * Called at module import so the first component that animates does not pay a
 * registration cost mid-frame, and re-entrant so tests may import this file
 * before a DOM exists. The two registrations are separated because ScrollTrigger
 * cannot start without `window.matchMedia`: in a DOM-less environment (jsdom, a
 * worker) the storm ease still registers and ScrollTrigger is retried on the
 * next call.
 */
export function ensureRegistered(): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;

  if (!easeRegistered) {
    easeRegistered = true;

    try {
      gsap.registerPlugin(CustomEase);
    } catch {
      /* the numeric fallback ease below is enough to keep the app moving */
    }

    const liveTokens = getMotionTokens();

    try {
      stormEase = CustomEase.create(STORM_EASE_NAME, toCustomEaseData(liveTokens.ease));
    } catch {
      // A malformed token must never break the app: fall back to a curve of the
      // same character (decisive exit, calm settle) rather than throwing.
      stormEase = FALLBACK_EASE;
    }

    try {
      CustomEase.create(getStormInEase(), toCustomEaseData(liveTokens.easeIn));
    } catch {
      /* the exit curve is a nicety; the entrance curve is not */
    }

    // One curve for the whole product. Call sites may override; they should not.
    gsap.defaults({ ease: stormEase, duration: DURATION.enter });
  }

  if (!scrollTriggerRegistered && typeof window.matchMedia === 'function') {
    try {
      gsap.registerPlugin(ScrollTrigger);
      scrollTriggerRegistered = true;
      // ScrollTrigger measures on resize; on mobile the URL bar resize would
      // otherwise re-run every refresh mid-scroll.
      ScrollTrigger.config({ ignoreMobileResize: true });
    } catch {
      // No matchMedia: not a browser we can scroll-animate. Retried next call.
    }
  }
}

/** Whether ScrollTrigger is usable in this environment. */
export function isScrollTriggerAvailable(): boolean {
  ensureRegistered();
  return scrollTriggerRegistered;
}

/** Only exported for tests and for the preview harness in `src/three/preview`. */
export const __motionInternals = {
  get isRegistered(): boolean {
    return easeRegistered;
  },
  get isScrollTriggerRegistered(): boolean {
    return scrollTriggerRegistered;
  },
  get easeSource(): string {
    return tokens?.ease ?? STORM_EASE_CSS;
  },
};

ensureRegistered();
