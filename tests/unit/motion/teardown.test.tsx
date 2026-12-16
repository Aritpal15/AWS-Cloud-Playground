/**
 * Teardown: the leak test.
 *
 * "No `gsap.to()` outside a context" is only worth anything if the context
 * actually reverts. This mounts a probe that creates a tween *and* a
 * ScrollTrigger inside `useGsapContext`, then unmounts it and asserts that the
 * inline styles are gone and that `ScrollTrigger.getAll()` is empty again — the
 * failure mode being a trigger left measuring a detached node on every route
 * change.
 */
import { act, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useRef } from 'react';

import { ScrollTrigger, gsap } from '@motion/gsap';
import { resetReducedMotionCache } from '@motion/reducedMotion';
import { useGsapContext } from '@motion/useGsapContext';

import { installReducedMotion } from './testMatchMedia';

function Probe({ withTrigger }: { withTrigger: boolean }) {
  const ref = useRef<HTMLDivElement | null>(null);

  useGsapContext(
    ({ root }) => {
      if (!root) return;
      // `set` writes synchronously (a `to` only paints on its first tick), so the
      // assertion below is about the context reverting an inline style, not
      // about GSAP's clock.
      gsap.set(root, { x: 20 });
      gsap.to(root, { x: 120, duration: 2 });
      if (withTrigger) {
        ScrollTrigger.create({ trigger: root, start: 'top bottom', end: 'bottom top' });
      }
    },
    { scope: ref },
  );

  return <div ref={ref} data-testid="probe" />;
}

afterEach(() => {
  resetReducedMotionCache();
  for (const trigger of ScrollTrigger.getAll()) trigger.kill();
  gsap.globalTimeline.clear();
  vi.restoreAllMocks();
});

describe('useGsapContext cleanup', () => {
  it('kills every ScrollTrigger it created on unmount', () => {
    const { query, restore } = installReducedMotion(false);

    const before = ScrollTrigger.getAll().length;
    const view = render(<Probe withTrigger />);
    expect(ScrollTrigger.getAll().length).toBe(before + 1);

    view.unmount();
    expect(ScrollTrigger.getAll().length).toBe(before);

    restore();
    expect(query.matches).toBe(false);
  });

  it('reverts the inline styles the tween wrote', () => {
    const { restore } = installReducedMotion(false);

    const view = render(<Probe withTrigger={false} />);
    const element = view.getByTestId('probe');
    expect(element.style.transform).not.toBe('');

    view.unmount();
    expect(element.style.transform).toBe('');

    restore();
  });

  it('creates nothing at all when reduced motion is requested', () => {
    const { restore } = installReducedMotion(true);

    const before = ScrollTrigger.getAll().length;
    const view = render(<Probe withTrigger />);

    expect(ScrollTrigger.getAll().length).toBe(before);
    expect(view.getByTestId('probe').getAttribute('style')).toBeNull();

    view.unmount();
    restore();
  });

  it('re-runs and reverts when the preference flips mid-session', async () => {
    const { query, restore } = installReducedMotion(false);

    const before = ScrollTrigger.getAll().length;
    const view = render(<Probe withTrigger />);
    expect(ScrollTrigger.getAll().length).toBe(before + 1);

    // The user turns on "reduce motion" in the OS while the page is open.
    await act(async () => {
      query.set(true);
    });

    expect(ScrollTrigger.getAll().length).toBe(before);

    view.unmount();
    restore();
  });
});
