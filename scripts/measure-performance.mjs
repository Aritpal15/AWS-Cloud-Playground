#!/usr/bin/env node
/**
 * Runtime performance and frame-rate measurement.
 *
 *   npm run build && npm run preview      # in one terminal
 *   node scripts/measure-performance.mjs  # in another
 *
 * What this measures, and why it is phrased this way
 * --------------------------------------------------
 * There was no low-end device available for this project, so "low end" is
 * emulated with the two controls Chrome exposes and a real device would differ
 * in: CPU throttling (4x is roughly a mid-range laptop running a video call, 6x
 * is roughly a four-year-old phone) and a constrained network (1.6 Mbps /
 * 150 ms RTT, the profile Lighthouse's mobile preset uses).
 *
 * That emulation is honest about CPU and network, and it is not honest about
 * GPU: headless Chrome renders WebGL through SwiftShader, a software rasteriser,
 * so the hero's frame rate here is a floor, not a typical figure. The report
 * says which profile produced which number rather than implying a device.
 *
 * Metrics come from the page itself (PerformanceObserver: FCP, LCP, CLS, long
 * tasks) so this file needs no Lighthouse dependency. Frame rate is sampled
 * with requestAnimationFrame for five seconds after the scene reports a first
 * frame; the reduced-motion pass is a control that proves the loop stops.
 */
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { chromium } from '@playwright/test';

const baseUrl = process.argv.includes('--base-url')
  ? process.argv[process.argv.indexOf('--base-url') + 1]
  : 'http://127.0.0.1:4321';
const jsonOut = process.argv.includes('--json')
  ? process.argv[process.argv.indexOf('--json') + 1]
  : null;

/** The routes worth measuring: one per screen shape, not all seventeen. */
const ROUTES = ['/', '/labs', '/labs/vpc', '/library', '/scenarios', '/workspace', '/privacy'];

/** Chrome DevTools Network.emulateNetworkConditions shape. */
const SLOW_4G = {
  offline: false,
  latency: 150,
  downloadThroughput: (1.6 * 1024 * 1024) / 8,
  uploadThroughput: (750 * 1024) / 8,
};

const PROFILES = [
  { id: 'desktop', label: 'Desktop, no throttle', cpu: 1, viewport: { width: 1440, height: 900 }, dpr: 1, network: null },
  { id: 'lowend', label: 'Low-end laptop, 4x CPU', cpu: 4, viewport: { width: 1366, height: 768 }, dpr: 1, network: null },
  { id: 'phone', label: 'Slow 4G phone, 6x CPU', cpu: 6, viewport: { width: 390, height: 844 }, dpr: 2, network: SLOW_4G },
];

const browser = await chromium.launch({ channel: 'chrome' });

/* -------------------------------------------------------------------------- */
/* Helpers                                                                     */
/* -------------------------------------------------------------------------- */

/** Collects FCP/LCP/CLS/long tasks from inside the page. */
const INIT_SCRIPT = () => {
  const perf = { lcp: 0, cls: 0, longTasks: [], fcp: 0 };
  window.__acpPerf = perf;
  new PerformanceObserver((list) => {
    for (const entry of list.getEntries()) perf.lcp = entry.startTime;
  }).observe({ type: 'largest-contentful-paint', buffered: true });
  new PerformanceObserver((list) => {
    for (const entry of list.getEntries()) {
      if (!entry.hadRecentInput) perf.cls += entry.value;
    }
  }).observe({ type: 'layout-shift', buffered: true });
  new PerformanceObserver((list) => {
    for (const entry of list.getEntries()) perf.longTasks.push(entry.duration);
  }).observe({ type: 'longtask', buffered: true });
  new PerformanceObserver((list) => {
    for (const entry of list.getEntries()) {
      if (entry.name === 'first-contentful-paint') perf.fcp = entry.startTime;
    }
  }).observe({ type: 'paint', buffered: true });
};

async function openPage(profile, reducedMotion = true) {
  const context = await browser.newContext({
    viewport: profile.viewport,
    deviceScaleFactor: profile.dpr,
    reducedMotion: reducedMotion ? 'reduce' : 'no-preference',
  });
  const page = await context.newPage();
  const cdp = await context.newCDPSession(page);
  await cdp.send('Performance.enable');
  if (profile.cpu > 1) await cdp.send('Emulation.setCPUThrottlingRate', { rate: profile.cpu });
  if (profile.network) await cdp.send('Network.emulateNetworkConditions', profile.network);
  await page.addInitScript(INIT_SCRIPT);
  return { context, page, cdp };
}

/* -------------------------------------------------------------------------- */
/* Per-route load metrics                                                      */
/* -------------------------------------------------------------------------- */

const results = [];

for (const profile of PROFILES) {
  for (const route of ROUTES) {
    const { context, page } = await openPage(profile);
    await page.goto(`${baseUrl}${route}`, { waitUntil: 'load' });
    // Long enough for LCP to settle and CLS to stop accumulating.
    await page.waitForTimeout(profile.id === 'phone' ? 4000 : 2500);

    const measured = await page.evaluate(() => {
      const perf = window.__acpPerf;
      const nav = performance.getEntriesByType('navigation')[0];
      const resources = performance.getEntriesByType('resource');
      const bytes = resources.reduce((sum, entry) => sum + (entry.transferSize || 0), 0);
      const throttleFree = perf.longTasks.filter((duration) => duration > 50);
      return {
        ttfb: nav ? nav.responseStart : 0,
        domContentLoaded: nav ? nav.domContentLoadedEventEnd : 0,
        load: nav ? nav.loadEventEnd : 0,
        fcp: perf.fcp,
        lcp: perf.lcp,
        cls: perf.cls,
        longTasks: throttleFree.length,
        tbt: throttleFree.reduce((sum, duration) => sum + (duration - 50), 0),
        bytes,
        domNodes: document.querySelectorAll('*').length,
        heading: document.querySelector('h1')?.textContent?.trim().slice(0, 40) ?? '(none)',
      };
    });

    results.push({ profile: profile.id, route, ...measured });
    await context.close();
    console.log(
      `${profile.id.padEnd(8)} ${route.padEnd(12)} FCP ${Math.round(measured.fcp)}ms  ` +
        `LCP ${Math.round(measured.lcp)}ms  CLS ${measured.cls.toFixed(3)}  ` +
        `TBT ${Math.round(measured.tbt)}ms  ${(measured.bytes / 1024).toFixed(0)}kB`,
    );
  }
}

/* -------------------------------------------------------------------------- */
/* Hero frame rate                                                             */
/* -------------------------------------------------------------------------- */

async function sampleFrames(page, durationMs = 5000) {
  return page.evaluate(
    (duration) =>
      new Promise((resolveSample) => {
        const deltas = [];
        let last = performance.now();
        const start = last;
        function tick(now) {
          deltas.push(now - last);
          last = now;
          if (now - start < duration) requestAnimationFrame(tick);
          else {
            deltas.shift();
            const sorted = [...deltas].sort((a, b) => a - b);
            const mean = deltas.reduce((a, b) => a + b, 0) / Math.max(1, deltas.length);
            resolveSample({
              frames: deltas.length,
              fps: 1000 / mean,
              p50: sorted[Math.floor(sorted.length * 0.5)],
              p95: sorted[Math.floor(sorted.length * 0.95)],
              worst: sorted[sorted.length - 1],
            });
          }
        }
        requestAnimationFrame(tick);
      }),
    durationMs,
  );
}

const frames = [];

for (const profile of PROFILES) {
  // Motion enabled: this is the run the scene is judged on.
  const { context, page } = await openPage(profile, false);
  await page.goto(`${baseUrl}/`, { waitUntil: 'load' });
  // The deck mounts only when it intersects the viewport and WebGL is live.
  await page.waitForTimeout(profile.id === 'phone' ? 4000 : 2500);
  const canvas = await page.locator('canvas').count();
  const sample = canvas > 0 ? await sampleFrames(page) : null;
  frames.push({ profile: profile.id, motion: 'animated', canvas, ...sample });
  await context.close();

  // Control: reduced motion must not animate at all.
  const control = await openPage(profile, true);
  await control.page.goto(`${baseUrl}/`, { waitUntil: 'load' });
  await control.page.waitForTimeout(1500);
  const controlCanvas = await control.page.locator('canvas').count();
  frames.push({ profile: profile.id, motion: 'reduced', canvas: controlCanvas, frames: 0 });
  await control.context.close();
}

/* -------------------------------------------------------------------------- */
/* Report                                                                      */
/* -------------------------------------------------------------------------- */

function pad(value, width = 9) {
  return String(value).padEnd(width);
}

console.log('\n== load timings ==\n');
console.log(
  pad('profile') + pad('route') + pad('FCP', 8) + pad('LCP', 8) + pad('CLS', 7) + pad('TBT', 8) + pad('bytes', 9) + 'DOM',
);
for (const row of results) {
  console.log(
    pad(row.profile) +
      pad(row.route) +
      pad(Math.round(row.fcp), 8) +
      pad(Math.round(row.lcp), 8) +
      pad(row.cls.toFixed(3), 7) +
      pad(Math.round(row.tbt), 8) +
      pad(`${(row.bytes / 1024).toFixed(0)}kB`, 9) +
      row.domNodes,
  );
}

console.log('\n== hero frame rate (5 s sample, WebGL via software rasteriser) ==\n');
for (const item of frames) {
  if (item.motion === 'reduced') {
    console.log(`${pad(item.profile)} reduced-motion: canvas ${item.canvas} (expected 0 — poster path)`);
  } else if (!item.fps) {
    console.log(`${pad(item.profile)} animated: canvas ${item.canvas} — no frames sampled`);
  } else {
    console.log(
      `${pad(item.profile)} animated: canvas ${item.canvas}, ${item.fps.toFixed(1)} fps, ` +
        `p50 ${item.p50.toFixed(1)}ms, p95 ${item.p95.toFixed(1)}ms, worst ${item.worst.toFixed(1)}ms`,
    );
  }
}

if (jsonOut) {
  const target = resolve(process.cwd(), jsonOut);
  writeFileSync(target, JSON.stringify({ generatedAt: new Date().toISOString(), baseUrl, results, frames }, null, 2));
  console.log(`\nwrote ${target}`);
}

/* Thresholds: deliberately loose, because these are emulated profiles, not
   acceptance criteria. A regression past them is worth a look. */
const problems = [];
for (const row of results) {
  if (row.profile === 'phone' && row.lcp > 4000) problems.push(`LCP ${Math.round(row.lcp)}ms on ${row.route} (phone)`);
  if (row.cls > 0.1) problems.push(`CLS ${row.cls.toFixed(3)} on ${row.route} (${row.profile})`);
  if (row.profile !== 'phone' && row.tbt > 600) problems.push(`TBT ${Math.round(row.tbt)}ms on ${row.route} (${row.profile})`);
}
for (const item of frames) {
  if (item.motion === 'animated' && item.fps && item.fps < 30) {
    problems.push(`hero ${item.fps.toFixed(1)} fps under ${item.profile} — below the 30 fps floor`);
  }
  if (item.motion === 'reduced' && item.canvas !== 0) {
    problems.push(`a canvas mounted under reduced motion (${item.profile}) — the poster path should replace it`);
  }
}

console.log('');
if (problems.length === 0) {
  console.log('== no threshold exceeded ==');
} else {
  console.log(`== ${problems.length} threshold(s) exceeded ==`);
  for (const problem of problems) console.log(`  ! ${problem}`);
}
process.exitCode = problems.length > 0 ? 1 : 0;

await browser.close();
