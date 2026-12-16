/**
 * Magnetic action — the button leans towards the pointer, by six pixels.
 *
 * Six is the ceiling on purpose: this is a physical hint that the control is
 * aware of you, not a rubber-band toy. Motion is `transform` only, it is driven
 * by `gsap.quickTo` (one reused tween, not one per pointer event), and it is
 * disabled entirely for touch, pen and reduced motion — where the control is
 * simply a control.
 */
import { forwardRef, useRef, type CSSProperties, type PointerEvent, type ReactNode } from 'react';

import { useGsapContext } from '@motion/useGsapContext';
import { getStormEase, gsap } from '@motion/gsap';
import { isReducedMotion } from '@motion/reducedMotion';
import { useReducedMotionState } from '@motion/useReducedMotionState';

export interface MagneticActionProps {
  children: ReactNode;
  className?: string;
  /** Maximum travel in px. Clamped to 6 — the design rule. */
  strength?: number;
  /** Seconds of easing towards the pointer. Default 0.22 (the enter duration). */
  easeDuration?: number;
  style?: CSSProperties;
  id?: string;
  /** Set `false` to opt out (e.g. inside a dense toolbar). */
  enabled?: boolean;
}

const MAX_TRAVEL = 6;

export const MagneticAction = forwardRef<HTMLDivElement, MagneticActionProps>(
  function MagneticAction(
    { children, className, strength = 5, easeDuration = 0.22, style, id, enabled = true },
    ref,
  ) {
    const rootRef = useRef<HTMLDivElement | null>(null);
    // `gsap.quickTo` returns a tween factory whose result is a thenable `Tween`,
    // so these are typed `unknown` rather than `void`: narrowing them to `void`
    // makes the assignment look like an unhandled promise to the lint rules.
    const moveToRef = useRef<{ x: (value: number) => unknown; y: (value: number) => unknown } | null>(
      null,
    );
    const reducedMotion = useReducedMotionState();
    const travel = Math.min(Math.max(strength, 0), MAX_TRAVEL);

    useGsapContext(
      ({ root }) => {
        if (!root) return;
        const target = root.firstElementChild instanceof HTMLElement ? root.firstElementChild : root;
        // quickTo reuses a single tween per axis: no garbage per pointer event.
        const xTo = gsap.quickTo(target, 'x', { duration: easeDuration, ease: getStormEase() });
        const yTo = gsap.quickTo(target, 'y', { duration: easeDuration, ease: getStormEase() });
        moveToRef.current = { x: xTo, y: yTo };

        return () => {
          moveToRef.current = null;
          gsap.set(target, { clearProps: 'transform' });
        };
      },
      { scope: rootRef, dependencies: [easeDuration] },
    );

    const active = enabled && !reducedMotion && travel > 0;

    const handlePointerMove = (event: PointerEvent<HTMLDivElement>): void => {
      if (!active || event.pointerType !== 'mouse') return;
      const target = rootRef.current;
      const moves = moveToRef.current;
      if (!target || !moves) return;

      const rect = target.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) return;
      const dx = (event.clientX - (rect.left + rect.width / 2)) / (rect.width / 2);
      const dy = (event.clientY - (rect.top + rect.height / 2)) / (rect.height / 2);
      moves.x(Math.max(-1, Math.min(1, dx)) * travel);
      moves.y(Math.max(-1, Math.min(1, dy)) * travel);
    };

    const handlePointerLeave = (): void => {
      const moves = moveToRef.current;
      if (!moves) return;
      moves.x(0);
      moves.y(0);
    };

    const setRefs = (node: HTMLDivElement | null): void => {
      rootRef.current = node;
      if (typeof ref === 'function') ref(node);
      else if (ref) ref.current = node;
    };

    return (
      <div
        ref={setRefs}
        id={id}
        className={className}
        style={{ display: 'inline-block', ...style }}
        data-magnetic-action={active ? 'on' : 'off'}
        data-motion={isReducedMotion() ? 'static' : 'animated'}
        onPointerMove={handlePointerMove}
        onPointerLeave={handlePointerLeave}
        onPointerCancel={handlePointerLeave}
      >
        {children}
      </div>
    );
  },
);

export default MagneticAction;
