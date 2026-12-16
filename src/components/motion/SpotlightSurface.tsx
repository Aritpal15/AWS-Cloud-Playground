/**
 * Spotlight surface — a pointer-tracking hairline, not a glow.
 *
 * The product's depth comes from surface steps and hairlines, so this is a
 * subtle line-level highlight that follows the pointer across a panel: a single
 * inset hairline whose brightest point sits under the cursor. No blur filter, no
 * box-shadow, no coloured halo — it is the `--line-strong` token, moved.
 *
 * The pointer position is written as a CSS custom property **on the overlay
 * itself**, not on the container: custom properties inherit, and writing one on
 * a parent forces a style recalculation for every descendant, every frame.
 */
import { forwardRef, useRef, type CSSProperties, type PointerEvent, type ReactNode } from 'react';

import { clamp } from '@motion/tokens';
import { useReducedMotionState } from '@motion/useReducedMotionState';

export interface SpotlightSurfaceProps {
  children: ReactNode;
  className?: string;
  /** Radius of the highlight in px. Keep it under 260. Default 200. */
  radius?: number;
  /** 0–1 opacity of the hairline highlight. Default 0.5. */
  intensity?: number;
  style?: CSSProperties;
  id?: string;
}

const OVERLAY_STYLE: CSSProperties = {
  position: 'absolute',
  inset: 0,
  pointerEvents: 'none',
  borderRadius: 'inherit',
  opacity: 0,
  transition: 'opacity 220ms cubic-bezier(0.22, 1, 0.36, 1)',
};

export const SpotlightSurface = forwardRef<HTMLDivElement, SpotlightSurfaceProps>(
  function SpotlightSurface(
    { children, className, radius = 200, intensity = 0.5, style, id },
    ref,
  ) {
    const rootRef = useRef<HTMLDivElement | null>(null);
    const overlayRef = useRef<HTMLDivElement | null>(null);
    const frameRef = useRef(0);
    const pendingRef = useRef<{ x: number; y: number } | null>(null);
    const reducedMotion = useReducedMotionState();
    const active = !reducedMotion;

    const flush = (): void => {
      frameRef.current = 0;
      const overlay = overlayRef.current;
      const pending = pendingRef.current;
      if (!overlay || !pending) return;
      overlay.style.setProperty('--spot-x', `${pending.x}px`);
      overlay.style.setProperty('--spot-y', `${pending.y}px`);
      overlay.style.opacity = String(clamp(intensity, 0, 1));
    };

    const handlePointerMove = (event: PointerEvent<HTMLDivElement>): void => {
      if (!active) return;
      const root = rootRef.current;
      if (!root) return;
      const rect = root.getBoundingClientRect();
      pendingRef.current = { x: event.clientX - rect.left, y: event.clientY - rect.top };
      // One write per frame, however many pointer events the browser delivers.
      if (frameRef.current === 0) frameRef.current = window.requestAnimationFrame(flush);
    };

    const handlePointerLeave = (): void => {
      if (frameRef.current) {
        window.cancelAnimationFrame(frameRef.current);
        frameRef.current = 0;
      }
      pendingRef.current = null;
      const overlay = overlayRef.current;
      if (overlay) overlay.style.opacity = '0';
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
        onPointerMove={handlePointerMove}
        onPointerLeave={handlePointerLeave}
        onPointerCancel={handlePointerLeave}
        data-spotlight={active ? 'on' : 'off'}
        style={{ position: 'relative', ...style }}
      >
        {children}
        <div
          ref={overlayRef}
          aria-hidden="true"
          style={{
            ...OVERLAY_STYLE,
            backgroundImage: `radial-gradient(${radius}px circle at var(--spot-x, 50%) var(--spot-y, 50%), var(--line-strong), transparent 72%)`,
          }}
        />
      </div>
    );
  },
);

export default SpotlightSurface;
