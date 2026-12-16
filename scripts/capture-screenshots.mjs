#!/usr/bin/env node
/**
 * Capture the README screenshots from the real, running application.
 *
 * Every image in docs/screenshots is produced by this script against a
 * production preview build — no mockups, no placeholders, no generated art.
 *
 *   npm run build && npm run preview   # in one terminal
 *   node scripts/capture-screenshots.mjs [--base-url http://127.0.0.1:4321]
 *
 * Frames are captured with reduced motion for determinism, except the hero,
 * which is captured with motion enabled so the WebGL cloud deck is visible.
 */
import { chromium } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';

const args = process.argv.slice(2);
const baseIndex = args.indexOf('--base-url');
const baseUrl = baseIndex >= 0 ? args[baseIndex + 1] : 'http://127.0.0.1:4321';

const root = resolve(import.meta.dirname, '..');
const outDir = resolve(root, 'docs/screenshots');
mkdirSync(outDir, { recursive: true });

const DESKTOP = { width: 1440, height: 900 };
const PHONE = { width: 390, height: 844 };

const shots = [
  // `type`/`scale` are part of the asset optimisation: the flat UI screens are
  // captured at 1× and saved as optimised PNG (small and crisp for type), while
  // the two cloud-deck frames are photographic and are saved as high-quality
  // JPEG — a 3.4 MB PNG becomes a 118 KB JPEG with no visible loss.
  { file: 'explore.jpg', path: '/', settle: 4200, motion: 'no-preference', type: 'jpeg' },
  { file: 'explore-reduced-motion.png', path: '/', settle: 2000 },
  { file: 'explore-journey.jpg', path: '/', settle: 1800, fullPage: true, type: 'jpeg' },
  { file: 'cloud-labs.png', path: '/labs', settle: 1200 },
  { file: 'lab-s3.png', path: '/labs/s3', settle: 1800 },
  { file: 'lab-ec2.png', path: '/labs/ec2', settle: 1800 },
  { file: 'lab-vpc.png', path: '/labs/vpc', settle: 2200 },
  { file: 'lab-security-groups.png', path: '/labs/security-groups', settle: 1800 },
  { file: 'lab-iam.png', path: '/labs/iam', settle: 1800 },
  { file: 'lab-elb.png', path: '/labs/elb', settle: 1800 },
  { file: 'scenarios.png', path: '/scenarios', settle: 1400 },
  { file: 'scenario-run.png', path: '/scenarios/s3-public-media-exposure', settle: 2200 },
  { file: 'service-library.png', path: '/library', settle: 1200 },
  { file: 'service-s3.png', path: '/library/s3', settle: 1200 },
  { file: 'workspace.png', path: '/workspace', settle: 1200 },
  { file: 'privacy.png', path: '/privacy', settle: 1200 },
  { file: 'terms.png', path: '/terms', settle: 1200 },
  { file: 'mobile-explore.png', path: '/', settle: 2400, viewport: PHONE, scale: 2 },
  { file: 'mobile-lab-vpc.png', path: '/labs/vpc', settle: 2200, viewport: PHONE, scale: 2 },
];

const browser = await chromium.launch({ channel: 'chrome' });
let problems = 0;

for (const shot of shots) {
  const context = await browser.newContext({
    viewport: shot.viewport ?? DESKTOP,
    // Desktop frames are captured at 1× because the reference size is 1440 and a
    // 2× PNG of a flat UI is three times the bytes for no legibility gain.
    deviceScaleFactor: shot.scale ?? 1,
    reducedMotion: shot.motion ?? 'reduce',
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));

  const target = `${baseUrl}${shot.path}`;
  process.stdout.write(`› ${shot.file} ← ${target}\n`);

  await page.goto(target, { waitUntil: 'networkidle' });
  await page.waitForTimeout(shot.settle);
  await page.screenshot({
    path: resolve(outDir, shot.file),
    fullPage: shot.fullPage ?? false,
    ...(shot.type === 'jpeg' ? { type: 'jpeg', quality: 90 } : {}),
  });

  if (errors.length > 0) {
    problems += 1;
    process.stdout.write(`  ! page errors: ${errors.slice(0, 3).join(' | ')}\n`);
  }
  await context.close();
}

await browser.close();
process.stdout.write(
  `✓ wrote ${shots.length} screenshots to docs/screenshots${problems ? ` (${problems} with errors)` : ', no page errors'}\n`,
);
