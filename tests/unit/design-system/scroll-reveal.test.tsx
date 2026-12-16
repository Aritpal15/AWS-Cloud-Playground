import { render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { useScrollReveal } from '@components/atmosphere/useScrollReveal';
import { resetReducedMotionCache } from '@motion/reducedMotion';
import { installReducedMotion, type InstallResult } from '../motion/testMatchMedia';

/**
 * The scroll entrance has to be safe before it is pretty: it may only hide
 * content after it has confirmed that motion is allowed and that the platform can
 * tell it when the content arrives. These tests cover exactly those guarantees —
 * arming, revealing, disarming on a preference change, and doing nothing at all
 * when the platform is missing the observer.
 */

class FakeObserver {
  static instances: FakeObserver[] = [];
  readonly observed = new Set<Element>();
  readonly disconnected = { value: false };

  constructor(
    readonly callback: IntersectionObserverCallback,
    readonly options?: IntersectionObserverInit,
  ) {
    FakeObserver.instances.push(this);
  }

  observe(element: Element): void {
    this.observed.add(element);
  }

  unobserve(element: Element): void {
    this.observed.delete(element);
  }

  disconnect(): void {
    this.observed.clear();
    this.disconnected.value = true;
  }

  takeRecords(): IntersectionObserverEntry[] {
    return [];
  }

  arrive(element: Element): void {
    this.callback(
      [
        {
          target: element,
          isIntersecting: true,
          intersectionRatio: 1,
        } as IntersectionObserverEntry,
      ],
      this as unknown as IntersectionObserver,
    );
  }
}

function Demo({ enabled = true, routeKey = '/' }: { enabled?: boolean; routeKey?: string }) {
  const ref = useScrollReveal<HTMLDivElement>({ routeKey, enabled });
  return (
    <div ref={ref} data-testid="root">
      <p data-reveal-item>first</p>
      <p data-reveal-item>second</p>
    </div>
  );
}

describe('useScrollReveal', () => {
  const original = globalThis.IntersectionObserver;
  let motion: InstallResult | null = null;

  beforeEach(() => {
    FakeObserver.instances = [];
    globalThis.IntersectionObserver = FakeObserver as unknown as typeof IntersectionObserver;
    resetReducedMotionCache();
  });

  afterEach(() => {
    globalThis.IntersectionObserver = original;
    motion?.restore();
    motion = null;
    resetReducedMotionCache();
  });

  it('arms only after mount and observes every item', () => {
    motion = installReducedMotion(false);
    const { getByTestId } = render(<Demo />);
    const root = getByTestId('root');

    expect(root.getAttribute('data-reveal-mode')).toBe('armed');
    const observer = FakeObserver.instances[0];
    expect(observer).toBeDefined();
    expect(observer?.observed.size).toBe(2);
    // Siblings are staggered so a list enters in sequence.
    expect((root.children[0] as HTMLElement).style.getPropertyValue('--reveal-step')).toBe('0');
    expect((root.children[1] as HTMLElement).style.getPropertyValue('--reveal-step')).toBe('1');
  });

  it('reveals an item once and stops observing it', () => {
    motion = installReducedMotion(false);
    const { getByTestId } = render(<Demo />);
    const root = getByTestId('root');
    const observer = FakeObserver.instances[0];

    const first = root.children[0] as HTMLElement;
    expect(first.hasAttribute('data-revealed')).toBe(false);

    observer?.arrive(first);
    expect(first.hasAttribute('data-revealed')).toBe(true);
    expect(observer?.observed.has(first)).toBe(false);
    expect(observer?.observed.size).toBe(1);
  });

  it('never hides anything under reduced motion', () => {
    motion = installReducedMotion(true);
    const { getByTestId } = render(<Demo />);
    const root = getByTestId('root');

    expect(root.getAttribute('data-reveal-mode')).toBeNull();
    expect(FakeObserver.instances).toHaveLength(0);
  });

  it('does nothing when the platform has no IntersectionObserver', () => {
    motion = installReducedMotion(false);
    // @ts-expect-error — simulating a browser without the API.
    delete globalThis.IntersectionObserver;
    const { getByTestId } = render(<Demo />);
    expect(getByTestId('root').getAttribute('data-reveal-mode')).toBeNull();
  });

  it('reveals everything when the preference flips to reduced mid-session', () => {
    motion = installReducedMotion(false);
    const { getByTestId } = render(<Demo />);
    const root = getByTestId('root');
    expect(root.getAttribute('data-reveal-mode')).toBe('armed');

    motion.query.set(true);

    expect(root.getAttribute('data-reveal-mode')).toBeNull();
    for (const item of Array.from(root.querySelectorAll('[data-reveal-item]'))) {
      expect(item.hasAttribute('data-revealed')).toBe(true);
    }
  });

  it('stays inert when disabled, as the reduced-motion preference asks', () => {
    motion = installReducedMotion(false);
    const { getByTestId } = render(<Demo enabled={false} />);
    expect(getByTestId('root').getAttribute('data-reveal-mode')).toBeNull();
    expect(FakeObserver.instances).toHaveLength(0);
  });
});
