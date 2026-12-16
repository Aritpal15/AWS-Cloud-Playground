import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { CONSOLE_ROWS } from '@modules/explore/content';
import { SIMULATOR_ORDER, getSimulator } from '@modules/labs/simulators/registry';

/**
 * The landing page lists the six consoles from its own copy rather than from the
 * simulator registry.
 *
 * That is a deliberate size decision: the registry imports every simulator's
 * state, evaluation and UI, which put 66 kB of compressed JavaScript on the
 * landing page's critical path to render six lines of text. The duplication is
 * only safe while it is checked, so these tests fail the moment the registry and
 * the landing page disagree — and the third one fails if someone imports the
 * registry back in.
 */

describe('landing console rows', () => {
  it('lists the same six consoles, in the registry order', () => {
    expect(CONSOLE_ROWS.map((row) => row.id)).toEqual([...SIMULATOR_ORDER]);
  });

  it('matches every field of the registry metadata', () => {
    for (const row of CONSOLE_ROWS) {
      const definition = getSimulator(row.id);
      expect(definition, `${row.id} is not registered`).not.toBeNull();
      if (!definition) continue;

      expect(row.title).toBe(definition.title);
      expect(row.shortTitle).toBe(definition.shortTitle);
      expect(row.tagline).toBe(definition.tagline);
      expect(row.difficulty).toBe(definition.difficulty);
      expect(row.minutes).toBe(definition.estimatedMinutes);
    }
  });

  it('keeps the registry out of the landing page bundle', () => {
    // `import.meta.url` is not a file: URL under jsdom, so resolve from the
    // project root instead.
    const section = readFileSync(
      resolve(process.cwd(), 'src/modules/explore/sections/ConsolesSection.tsx'),
      'utf8',
    );
    expect(section).not.toMatch(/simulators\/registry/);
  });

  it('carries no empty copy', () => {
    for (const row of CONSOLE_ROWS) {
      expect(row.title.trim().length).toBeGreaterThan(3);
      expect(row.shortTitle.trim().length).toBeGreaterThan(1);
      expect(row.tagline.trim().length).toBeGreaterThan(20);
      expect(row.minutes).toBeGreaterThan(0);
    }
  });
});

