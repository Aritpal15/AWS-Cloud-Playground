/**
 * Cursor halo — a small, contextual affordance for pointer users.
 *
 * A 1px hairline ring that trails the cursor and disappears over anything the
 * user might want to *read* or *select*. It is `pointer-events: none`, it never
 * sets `cursor`, it never blocks selection, and it is not created at all for
 * touch, pen or reduced motion.
 *
 * Opt out anywhere with `data-cursor-halo="off"`, or globally by passing
 * `enabled={false}` (which is what a text-heavy page should do).
 */
import { useEffect, useRef, type CSSProperties, type ReactElement } from 'react';

import { useGsapContext } from '@motion/useGsapContext';
import { getStormEase, gsap } from '@motion/gsap';
import { useReducedMotionState } from '@motion/useReducedMotionState';

export interface CursorHaloProps {
  /** Default `true`. Off under reduced motion regardless. */
  enabled?: boolean;
  /** Diameter in px. Default 22. */
  size?: number;
  className?: string;
  style?: CSSProperties;
}

/** Elements the halo must vanish over: reading and typing surfaces. */
const QUIET_SELECTOR = [
  'a',
  'button',
  'input',
  'textarea',
  'select',
  'code',
  'pre',
  'kbd',
  'samp',
  '[contenteditable="true"]',
  '[data-cursor-halo="off"]',
].join(',');

// `gsap.quickTo` returns a tween factory whose result is a thenable `Tween`, so
// these are typed `unknown` rather than `void`: narrowing them to `void` makes
// the assignment look like an unhandled promise to the type-aware lint rules.
type QuickMover = { x: (value: number) => unknown; y: (value: number) => unknown };

export function CursorHalo({
  enabled = true,
  size = 22,
  className,
  style,
}: CursorHaloProps): ReactElement | null {
  const haloRef = useRef<HTMLDivElement | null>(null);
  const moveRef = useRef<QuickMover | null>(null);
  const reducedMotion = useReducedMotionState();
  const active = enabled && !reducedMotion;

  useGsapContext(
    ({ root }) => {
      if (!root) return;
      // One reused tween per axis; the ring trails the pointer by ~300ms.
      const moveX = gsap.quickTo(root, 'x', { duration: 0.34, ease: getStormEase() });
      const moveY = gsap.quickTo(root, 'y', { duration: 0.34, ease: getStormEase() });
      moveRef.current = { x: moveX, y: moveY };
      return () => {
        moveRef.current = null;
        gsap.set(root, { clearProps: 'transform' });
      };
    },
    { scope: haloRef, enabled: active },
  );

  useEffect(() => {
    if (!active || typeof window === 'undefined') return;
    if (!window.matchMedia('(hover: hover) and (pointer: fine)').matches) return;

    const halo = haloRef.current;
    if (!halo) return;

    const show = (visible: boolean): void => {
      halo.style.opacity = visible ? '0.55' : '0';
    };

    const onPointerMove = (event: PointerEvent): void => {
      if (event.pointerType !== 'mouse') return;
      moveRef.current?.x(event.clientX);
      moveRef.current?.y(event.clientY);
    };

    const onPointerOver = (event: PointerEvent): void => {
      if (event.pointerType !== 'mouse') return;
      const target = event.target;
      const quiet = target instanceof Element && target.closest(QUIET_SELECTOR) !== null;
      show(!quiet);
    };

    // `pointerout` bubbles for every element transition: only a null related
    // target means the pointer actually left the window.
    const onPointerOut = (event: PointerEvent): void => {
      if (event.relatedTarget === null) show(false);
    };

    const onBlur = (): void => show(false);

    window.addEventListener('pointermove', onPointerMove, { passive: true });
    window.addEventListener('pointerover', onPointerOver, { passive: true });
    window.addEventListener('pointerout', onPointerOut, { passive: true });
    window.addEventListener('blur', onBlur);

    return () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerover', onPointerOver);
      window.removeEventListener('pointerout', onPointerOut);
      window.removeEventListener('blur', onBlur);
    };
  }, [active]);

  if (!active) return null;

  return (
    <div
      ref={haloRef}
      aria-hidden="true"
      className={className}
      data-cursor-halo="ring"
      style={{
        position: 'fixed',
        top: 0,
        left: 0,
        width: size,
        height: size,
        marginLeft: -size / 2,
        marginTop: -size / 2,
        borderRadius: '50%',
        border: '1px solid var(--line-strong)',
        // Invisible until the first pointer event positions it.
        opacity: 0,
        transition: 'opacity 120ms cubic-bezier(0.22, 1, 0.36, 1)',
        pointerEvents: 'none',
        zIndex: 60,
        willChange: 'transform',
        ...style,
      }}
    />
  );
}

export default CursorHalo;
