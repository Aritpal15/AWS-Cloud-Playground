import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, vi } from 'vitest';
import { cleanup } from '@testing-library/react';
import { __resetStorageForTests } from '../src/lib/storage';

/**
 * Shared Vitest setup, referenced by `test.setupFiles` in vite.config.ts.
 *
 * Two responsibilities:
 *  1. jsdom shims. The app touches `matchMedia`, `ResizeObserver`,
 *     `IntersectionObserver` and canvas contexts at mount time. Stubbing them
 *     once here keeps guards out of production code.
 *  2. Isolation. The design-system primitives portal into `document.body` and
 *     register document-level key handlers, so a stale tree would leak a focus
 *     trap into the next test; storage-backed stores must also start empty.
 */

if (!window.matchMedia) {
  window.matchMedia = ((query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia;
}

if (!globalThis.ResizeObserver) {
  globalThis.ResizeObserver = class {
    observe(): void {}
    unobserve(): void {}
    disconnect(): void {}
  } as unknown as typeof ResizeObserver;
}

if (!globalThis.IntersectionObserver) {
  globalThis.IntersectionObserver = class {
    readonly root = null;
    readonly rootMargin = '';
    readonly thresholds: readonly number[] = [];
    observe(): void {}
    unobserve(): void {}
    disconnect(): void {}
    takeRecords(): IntersectionObserverEntry[] {
      return [];
    }
  } as unknown as typeof IntersectionObserver;
}

if (!Element.prototype.scrollIntoView) {
  Element.prototype.scrollIntoView = () => {};
}

// jsdom reports a zero-size canvas; anything asking for a 2D context gets null,
// which is exactly what the WebGL capability guard already handles.
if (!HTMLCanvasElement.prototype.getContext) {
  HTMLCanvasElement.prototype.getContext = (() => null) as never;
}

beforeEach(() => {
  __resetStorageForTests();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});
