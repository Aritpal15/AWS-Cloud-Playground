#!/usr/bin/env node
/**
 * Accessibility audit: automated WCAG checks plus the structure a screen reader
 * actually consumes.
 *
 *   npm run build && npm run preview        # in one terminal
 *   node scripts/a11y-audit.mjs             # in another
 *   node scripts/a11y-audit.mjs --route /labs/vpc --verbose
 *
 * Two layers, because neither is sufficient alone:
 *
 *   1. axe-core (WCAG 2.0/2.1 A + AA, plus best-practice rules) over every route.
 *      It catches contrast, names, roles, ARIA misuse, duplicate ids and labels.
 *   2. A structural pass over Chrome's accessibility tree — the same tree a
 *      screen reader reads. axe cannot tell you that a page announces two `h1`s,
 *      skips a heading level, loses its `main` landmark, or has a focusable
 *      element with no name; this pass checks exactly that, route by route.
 *
 * A real screen reader (NVDA, JAWS, VoiceOver) was still not available in this
 * environment. This is the closest verifiable substitute: it audits the tree and
 * the names, and it says so rather than claiming an AT pass.
 *
 * axe-core is resolved from the installed dependency tree (it ships with
 * `eslint-plugin-jsx-a11y`), so no extra dependency is added to the project.
 */
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { chromium } from '@playwright/test';

const baseUrl = process.argv.includes('--base-url')
  ? process.argv[process.argv.indexOf('--base-url') + 1]
  : 'http://127.0.0.1:4321';
const onlyRoute = process.argv.includes('--route')
  ? process.argv[process.argv.indexOf('--route') + 1]
  : null;
const verbose = process.argv.includes('--verbose');

const AXE_PATH = resolve(import.meta.dirname, '..', 'node_modules', 'axe-core', 'axe.min.js');
if (!existsSync(AXE_PATH)) {
  console.error('error: node_modules/axe-core/axe.min.js is missing. Run `npm install` first.');
  process.exit(1);
}

const ROUTES = [
  '/',
  '/labs',
  '/labs/s3',
  '/labs/ec2',
  '/labs/vpc',
  '/labs/security-groups',
  '/labs/iam',
  '/labs/elb',
  '/library',
  '/library/s3',
  '/scenarios',
  '/scenarios/s3-public-media-exposure',
  '/workspace',
  '/privacy',
  '/terms',
];

const routes = onlyRoute ? [onlyRoute] : ROUTES;

/** Roles that must always expose an accessible name. */
const NAMED_ROLES = new Set([
  'button',
  'link',
  'textbox',
  'checkbox',
  'radio',
  'switch',
  'combobox',
  'listbox',
  'slider',
  'spinbutton',
  'tab',
  'menuitem',
  'searchbox',
  'dialog',
  'alertdialog',
]);

const browser = await chromium.launch({ channel: 'chrome' });
const report = [];

for (const route of routes) {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    reducedMotion: 'reduce',
  });
  const page = await context.newPage();
  const cdp = await context.newCDPSession(page);
  await cdp.send('Accessibility.enable');

  await page.goto(`${baseUrl}${route}`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(600);

  // ---- 1. axe ------------------------------------------------------------
  await page.addScriptTag({ path: AXE_PATH });
  const axe = await page.evaluate(async () => {
    const results = await window.axe.run(document, {
      runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'best-practice'] },
      resultTypes: ['violations'],
    });
    return results.violations.map((violation) => ({
      id: violation.id,
      impact: violation.impact,
      help: violation.help,
      nodes: violation.nodes.slice(0, 3).map((node) => ({
        target: node.target.join(' '),
        summary: (node.failureSummary ?? '').split('\n').slice(0, 3).join(' | '),
      })),
      count: violation.nodes.length,
    }));
  });

  // ---- 2. Structure from the real accessibility tree ---------------------
  const { nodes } = await cdp.send('Accessibility.getFullAXTree');
  const live = nodes.filter((node) => !node.ignored);

  // Heading order comes from the DOM, not from the AX tree: `getFullAXTree`
  // returns a flat node map whose order is not document order (on the lab
  // screens it listed the resource rail's heading before the page's `h1`), which
  // produced heading-skip failures for pages that were perfectly well ordered.
  const headings = await page.evaluate(() =>
    [...document.querySelectorAll('h1, h2, h3, h4, h5, h6')]
      .filter((heading) => heading.closest('[aria-hidden="true"]') === null)
      .map((heading) => ({
        level: Number(heading.tagName.slice(1)),
        text: (heading.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 60),
      })),
  );

  const landmarks = live
    .filter((node) => ['banner', 'main', 'contentinfo', 'navigation', 'complementary', 'search', 'form'].includes(node.role?.value))
    .map((node) => node.role.value);

  const unnamed = live
    .filter((node) => NAMED_ROLES.has(node.role?.value))
    .filter((node) => !String(node.name?.value ?? '').trim())
    .map((node) => node.role.value);

  const levels = headings.map((heading) => heading.level).filter((level) => level > 0);
  const skippedLevels = [];
  for (let index = 1; index < levels.length; index += 1) {
    if (levels[index] - levels[index - 1] > 1) skippedLevels.push(`h${levels[index - 1]} → h${levels[index]}`);
  }

  const dom = await page.evaluate(() => {
    const ids = [...document.querySelectorAll('[id]')].map((element) => element.id);
    const duplicates = ids.filter((id, index) => ids.indexOf(id) !== index);
    return {
      duplicateIds: [...new Set(duplicates)],
      htmlLang: document.documentElement.lang,
      title: document.title,
      imagesWithoutAlt: [...document.querySelectorAll('img')].filter((image) => !image.hasAttribute('alt')).length,
    };
  });

  // ---- 3. Keyboard walk: is focus visible and in document order? ---------
  const focusWalk = [];
  await page.keyboard.press('Tab');
  for (let index = 0; index < 24; index += 1) {
    const focused = await page.evaluate(() => {
      const element = document.activeElement;
      if (!element || element === document.body) return null;
      const style = getComputedStyle(element);
      const hasOutline = style.outlineStyle !== 'none' && parseFloat(style.outlineWidth) > 0;
      const hasShadow = style.boxShadow !== 'none';
      return {
        tag: element.tagName.toLowerCase(),
        name: (
          element.getAttribute('aria-label') ??
          element.textContent ??
          element.getAttribute('title') ??
          ''
        )
          .replace(/\s+/g, ' ')
          .trim()
          .slice(0, 40),
        visible: hasOutline || hasShadow,
      };
    });
    if (!focused) break;
    focusWalk.push(focused);
    await page.keyboard.press('Tab');
  }

  report.push({ route, axe, structure: { headings, landmarks, unnamed, skippedLevels, ...dom }, focusWalk });
  await context.close();

  const axeCount = axe.reduce((sum, violation) => sum + violation.count, 0);
  const structural = [
    headings.filter((heading) => heading.level === 1).length !== 1 ? 'h1 count' : null,
    skippedLevels.length > 0 ? 'heading skip' : null,
    !landmarks.includes('main') ? 'no main' : null,
    !landmarks.includes('banner') ? 'no banner' : null,
    unnamed.length > 0 ? `${unnamed.length} unnamed control(s)` : null,
    dom.duplicateIds.length > 0 ? 'duplicate id' : null,
    !dom.htmlLang ? 'no lang' : null,
  ].filter(Boolean);

  console.log(
    `${route.padEnd(34)} axe ${String(axeCount).padStart(2)} · ` +
      `h1 ${headings.filter((h) => h.level === 1).length} · ` +
      `landmarks ${landmarks.length} · focus-visible ${focusWalk.filter((entry) => entry.visible).length}/${focusWalk.length}` +
      (structural.length > 0 ? ` · !! ${structural.join(', ')}` : ''),
  );

  if (verbose) {
    for (const violation of axe) {
      console.log(`   [${violation.impact}] ${violation.id}: ${violation.help} (${violation.count})`);
      for (const node of violation.nodes) console.log(`      ${node.target} — ${node.summary}`);
    }
    for (const entry of focusWalk) {
      console.log(`   tab → ${entry.tag} "${entry.name}" ${entry.visible ? '' : '(NO VISIBLE FOCUS)'}`);
    }
  }
}

await browser.close();

/* -------------------------------------------------------------------------- */
/* Summary                                                                     */
/* -------------------------------------------------------------------------- */

const violationsById = new Map();
for (const entry of report) {
  for (const violation of entry.axe) {
    const current = violationsById.get(violation.id) ?? { impact: violation.impact, routes: [], nodes: 0 };
    current.routes.push(entry.route);
    current.nodes += violation.count;
    violationsById.set(violation.id, current);
  }
}

const failing = [...violationsById.entries()];
const structuralFailures = [];
for (const entry of report) {
  const { headings, landmarks, unnamed, skippedLevels, duplicateIds, htmlLang } = entry.structure;
  if (headings.filter((heading) => heading.level === 1).length !== 1) {
    structuralFailures.push(`${entry.route}: expected exactly one h1, found ${headings.filter((h) => h.level === 1).length}`);
  }
  if (skippedLevels.length > 0) structuralFailures.push(`${entry.route}: heading level skipped (${skippedLevels.join(', ')})`);
  if (!landmarks.includes('main')) structuralFailures.push(`${entry.route}: no main landmark`);
  if (!landmarks.includes('banner')) structuralFailures.push(`${entry.route}: no banner landmark`);
  if (unnamed.length > 0) structuralFailures.push(`${entry.route}: ${unnamed.length} interactive element(s) with no name: ${[...new Set(unnamed)].join(', ')}`);
  if (duplicateIds.length > 0) structuralFailures.push(`${entry.route}: duplicate ids ${duplicateIds.join(', ')}`);
  if (!htmlLang) structuralFailures.push(`${entry.route}: <html> has no lang`);
  const invisible = entry.focusWalk.filter((item) => !item.visible);
  if (invisible.length > 0) {
    structuralFailures.push(
      `${entry.route}: ${invisible.length}/${entry.focusWalk.length} tab stops have no visible focus ring (${invisible.map((item) => item.tag).join(', ')})`,
    );
  }
}

console.log(`\n== routes audited: ${report.length} ==`);
console.log(`== axe violations: ${failing.length} rule(s) ==`);
for (const [id, info] of failing) {
  console.log(`  ! [${info.impact}] ${id}: ${info.nodes} node(s) on ${info.routes.length} route(s)`);
  if (!onlyRoute) console.log(`    ${info.routes.slice(0, 4).join(', ')}${info.routes.length > 4 ? ' …' : ''}`);
}

console.log(`\n== structural problems: ${structuralFailures.length} ==`);
if (structuralFailures.length === 0) console.log('  none');
for (const failure of structuralFailures) console.log(`  ! ${failure}`);

process.exitCode = failing.length + structuralFailures.length > 0 ? 1 : 0;
