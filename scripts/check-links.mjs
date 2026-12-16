#!/usr/bin/env node
/**
 * Link and route integrity check.
 *
 * Crawls the built site through the preview server: every internal link found in
 * the rendered DOM must resolve to a route that renders, and every asset the page
 * requests must return 200. External links are listed for manual review (the
 * checker never makes a request to a third party — the application makes none,
 * and neither should its tooling).
 *
 *   npm run build && npm run preview     # in one terminal
 *   node scripts/check-links.mjs
 */
import { chromium } from '@playwright/test';

const baseUrl = process.argv.includes('--base-url')
  ? process.argv[process.argv.indexOf('--base-url') + 1]
  : 'http://127.0.0.1:4321';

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
  '/library/vpc',
  '/scenarios',
  '/scenarios/s3-public-media-exposure',
  '/workspace',
  '/privacy',
  '/terms',
  '/this-route-does-not-exist',
];

const browser = await chromium.launch({ channel: 'chrome' });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });

const failures = [];
const external = new Set();
const internal = new Set();
const seenAssets = new Map();

page.on('response', (response) => {
  const url = response.url();
  if (!url.startsWith(baseUrl)) return;
  const status = response.status();
  if (status >= 400) failures.push(`HTTP ${status} ${url.replace(baseUrl, '')}`);
  seenAssets.set(url.replace(baseUrl, '').split('?')[0], status);
});

for (const route of ROUTES) {
  const response = await page.goto(`${baseUrl}${route}`, { waitUntil: 'networkidle' });
  const status = response?.status() ?? 0;
  // The SPA answers unknown paths with the shell + a 404 page, so a 200 here is
  // correct; what matters is that the page rendered and reported itself.
  if (status >= 400) failures.push(`HTTP ${status} on route ${route}`);

  const h1 = await page.locator('h1').first().innerText().catch(() => '');
  if (!h1.trim()) failures.push(`No h1 rendered at ${route}`);

  const title = await page.title();
  if (!title.trim()) failures.push(`Empty document title at ${route}`);

  const hrefs = await page.$$eval('a[href]', (anchors) => anchors.map((a) => a.getAttribute('href') ?? ''));
  for (const href of hrefs) {
    if (!href || href.startsWith('#')) continue;
    if (href.startsWith('http://') || href.startsWith('https://')) {
      external.add(href);
      continue;
    }
    if (href.startsWith('mailto:') || href.startsWith('tel:')) continue;
    internal.add(href.split('?')[0].split('#')[0]);
  }
}

// Every distinct internal link must render.
const routesToCheck = [...internal].filter((href) => href.startsWith('/') && !ROUTES.includes(href));
for (const href of routesToCheck) {
  const response = await page.goto(`${baseUrl}${href}`, { waitUntil: 'networkidle' });
  const status = response?.status() ?? 0;
  const h1 = await page.locator('h1').first().innerText().catch(() => '');
  if (status >= 400 || !h1.trim()) failures.push(`Broken internal link ${href} (status ${status})`);
}

await browser.close();

console.log(`\n== crawled ${ROUTES.length} routes, followed ${routesToCheck.length} extra internal links ==`);
console.log(`== assets requested: ${seenAssets.size}, all < 400 unless listed below ==`);

if (external.size > 0) {
  console.log('\n== external links (not fetched; review manually) ==');
  for (const link of [...external].sort()) console.log(`  ↗ ${link}`);
}

if (failures.length > 0) {
  console.log(`\n== FAILURES (${failures.length}) ==`);
  for (const failure of failures) console.log(`  ✗ ${failure}`);
  process.exitCode = 1;
} else {
  console.log('\n== no broken routes, assets or internal links ==');
}
