import { afterEach, describe, expect, it, vi } from 'vitest';

import { resetReducedMotionCache } from '@motion/reducedMotion';
import { collectElements, revealIn, revealVars } from '@motion/reveal';
import { REVEAL, STAGGER } from '@motion/tokens';

import { installReducedMotion } from './testMatchMedia';

afterEach(() => {
  resetReducedMotionCache();
  vi.restoreAllMocks();
});

function makeElement(): HTMLDivElement {
  const element = document.createElement('div');
  element.textContent = 'reveal me';
  document.body.appendChild(element);
  return element;
}

describe('reveal', () => {
  it('clamps the rise and the stagger to the review budget', () => {
    const wild = revealVars({ distance: 400, stagger: 2 });
    expect(wild.y).toBe(REVEAL.maxDistance);
    expect(wild.stagger).toBe(STAGGER.max);
  });

  it('defaults to the entrance duration and the storm ease', () => {
    const vars = revealVars();
    expect(vars.duration).toBe(0.22);
    expect(vars.y).toBe(REVEAL.distance);
    expect(vars.opacity).toBe(0);
    expect(vars.ease).toBeTruthy();
  });

  it('maps each direction to the matching axis', () => {
    expect(revealVars({ from: 'above' }).y).toBe(-REVEAL.distance);
    expect(revealVars({ from: 'left' }).x).toBe(-REVEAL.distance);
    expect(revealVars({ from: 'right' }).x).toBe(REVEAL.distance);
    const none = revealVars({ from: 'none' });
    expect(none.y).toBeUndefined();
    expect(none.x).toBeUndefined();
  });

  it('does nothing at all under reduced motion', () => {
    const { restore } = installReducedMotion(true);
    const element = makeElement();

    const cleanup = revealIn(element);

    // No inline style, no hidden state: the element is simply on the page.
    expect(element.getAttribute('style')).toBeNull();
    expect(() => cleanup()).not.toThrow();
    restore();
  });

  it('writes a start state when motion is allowed, and cleans it up', () => {
    const element = makeElement();

    const cleanup = revealIn(element, { duration: 0.3 });

    // `gsap.from` applies its start state immediately (immediateRender).
    expect(element.style.opacity).toBe('0');

    cleanup();

    // The disposer must not leave a faded element behind if it is called mid-flight.
    expect(element.style.opacity === '' || element.style.opacity === '1').toBe(true);
    expect(element.style.transform === '' || element.style.transform === 'none').toBe(true);
  });

  it('normalises every accepted target shape', () => {
    const first = makeElement();
    const second = makeElement();

    expect(collectElements(first)).toEqual([first]);
    expect(collectElements([first, second])).toHaveLength(2);
    expect(collectElements(first.parentElement?.children)).toHaveLength(
      first.parentElement?.children.length ?? 0,
    );
    expect(collectElements(null)).toEqual([]);
    expect(collectElements(undefined)).toEqual([]);
  });
});
