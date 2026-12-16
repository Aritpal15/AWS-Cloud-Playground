import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Scroll-chaining contract.
 *
 * The S3 and EC2 consoles shipped with a bug where the wheel only worked over a
 * gap in the layout: the workbench panes were scroll containers with
 * `overscroll-behavior: contain` and no scroll range of their own, so the
 * browser refused to chain the wheel to the document. The behaviour itself is
 * covered by a browser test (`tests/e2e/labs.spec.ts`, "wheel scrolling is not
 * trapped by the console panes"); these checks keep the stylesheet from
 * reintroducing the trap in a place the browser test does not point at.
 */

const css = (path: string): string =>
  readFileSync(resolve(process.cwd(), 'src', path), 'utf8');

/** Everything inside the first rule whose selector list ends with `selector {`. */
function rule(cssText: string, selector: string): string {
  // Comments explain the contract and are allowed to name the property that was
  // removed, so they are stripped before the declarations are inspected.
  const declarationsOnly = cssText.replace(/\/\*[\s\S]*?\*\//g, '');
  const start = declarationsOnly.indexOf(`${selector} {`);
  expect(start, `no rule for ${selector}`).toBeGreaterThan(-1);
  const end = declarationsOnly.indexOf('}', start);
  return declarationsOnly.slice(start, end);
}

describe('scroll chaining', () => {
  const primitives = css('design-system/primitives/primitives.css');

  it('an in-flow scroll region never contains the wheel', () => {
    // `.acp-scroll` is the workbench pane and the inspector: in normal flow,
    // not a modal. Containing the wheel at its boundary is what broke scrolling.
    expect(rule(primitives, '.acp-scroll')).not.toContain('overscroll-behavior');
  });

  it('horizontal-only scrollers pin the vertical axis', () => {
    // `overflow-x: auto` alone makes the other axis `auto` too, which gives a
    // 1px-range vertical scroller that swallows wheel ticks (the tab strip).
    expect(rule(primitives, '.acp-tabs__list')).toContain('overflow-y: hidden');
    expect(rule(primitives, '.acp-table__scroll')).toContain('overflow-y: hidden');
  });

  it('the one place that may contain the wheel is the modal dialog', () => {
    // A modal is the only surface where stopping the page from moving under the
    // reader is correct, because the page behind it is inert.
    expect(rule(primitives, '.acp-dialog__body')).toContain('overscroll-behavior: contain');
  });
});
