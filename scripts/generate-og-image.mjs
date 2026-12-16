#!/usr/bin/env node
/**
 * Render the Open Graph share image.
 *
 *   node scripts/generate-og-image.mjs            # writes public/og-image.png
 *   node scripts/generate-og-image.mjs --out x.png
 *
 * The image is drawn from a single HTML string in the product's own identity —
 * deep slate ground, a layered storm deck built from blurred inline SVG paths,
 * one shaft of high light, the name in a serif, one proposition, and the
 * simulated-account readout in mono. Nothing is fetched: the typefaces are read
 * from the bundled @fontsource packages and inlined as data URIs, and the
 * composition uses no image files at all. Playwright drives the installed
 * system Chrome (`channel: 'chrome'`) rather than downloading a browser.
 *
 * Colours below are the token values copied out of src/design-system/tokens.css.
 * A Node script cannot read CSS custom properties, so the values are mirrored
 * here; if a ramp step changes there, change it here too.
 */
import { chromium } from '@playwright/test';
import { readFileSync, statSync } from 'node:fs';
import { resolve } from 'node:path';

const ROOT = resolve(import.meta.dirname, '..');

const args = process.argv.slice(2);
const outIndex = args.indexOf('--out');
const OUT = outIndex >= 0 && args[outIndex + 1] ? resolve(args[outIndex + 1]) : resolve(ROOT, 'public/og-image.png');

const WIDTH = 1200;
const HEIGHT = 630;

/** Mirrored from src/design-system/tokens.css (the neutral ink ramp + accent). */
const INK = {
  '0': '#f6f9fb',
  '25': '#eef3f7',
  '50': '#dbe3ea',
  '150': '#9dadba',
  '250': '#6d7d8b',
  '300': '#5b6a78',
  '500': '#2d3945',
  '650': '#1d2731',
  '700': '#182029',
  '750': '#131a22',
  '800': '#0f151c',
  '850': '#0c1117',
  '900': '#090d12',
  '950': '#070a0e',
  signal: '#6fbecd',
};

/** Values mirrored from src/lib/constants.ts (APP / SIMULATED_ACCOUNT). */
const COPY = {
  name: 'AWS Cloud Playground',
  proposition: 'Simulate the cloud before you ship it',
  accountId: '123456789012',
  accountAlias: 'playground-sandbox',
  region: 'us-east-1',
  altitude: 'alt 1,240 m',
  qnh: 'qnh 1013',
};

const FONTS = [
  {
    family: 'Newsreader',
    weight: '200 800',
    file: 'node_modules/@fontsource-variable/newsreader/files/newsreader-latin-wght-normal.woff2',
  },
  {
    family: 'Plex Sans',
    weight: '100 700',
    file: 'node_modules/@fontsource-variable/ibm-plex-sans/files/ibm-plex-sans-latin-wght-normal.woff2',
  },
  {
    family: 'Plex Mono',
    weight: '400',
    file: 'node_modules/@fontsource/ibm-plex-mono/files/ibm-plex-mono-latin-400-normal.woff2',
  },
];

/** Reads a bundled woff2 and returns an @font-face rule, or null when absent. */
function fontFace({ family, weight, file }) {
  try {
    const bytes = readFileSync(resolve(ROOT, file));
    const data = `data:font/woff2;base64,${bytes.toString('base64')}`;
    return `@font-face{font-family:'${family}';font-style:normal;font-weight:${weight};font-display:block;src:url(${data}) format('woff2');}`;
  } catch {
    process.stdout.write(`  ! font not found: ${file}\n`);
    return null;
  }
}

function buildHtml() {
  const faceRules = FONTS.map(fontFace).filter(Boolean).join('\n');
  const display = faceRules.length > 0 ? "'Newsreader', Georgia, serif" : 'Georgia, serif';
  const sans = faceRules.length > 0 ? "'Plex Sans', system-ui, sans-serif" : 'system-ui, sans-serif';
  const mono = faceRules.length > 0 ? "'Plex Mono', ui-monospace, monospace" : 'ui-monospace, monospace';

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<style>
${faceRules}

*, *::before, *::after { box-sizing: border-box; }

html, body {
  margin: 0;
  width: ${WIDTH}px;
  height: ${HEIGHT}px;
  overflow: hidden;
  background: ${INK['950']};
}

.sheet {
  position: relative;
  width: ${WIDTH}px;
  height: ${HEIGHT}px;
  padding: 64px 80px 56px;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  /* One neutral tone shift, the same move the app allows on a surface. */
  background-image: linear-gradient(168deg, ${INK['850']} 0%, ${INK['900']} 52%, ${INK['950']} 100%);
  color: ${INK['50']};
  font-family: ${sans};
  -webkit-font-smoothing: antialiased;
}

/* The storm deck: four strata of blurred SVG shapes, far to near. */
.strata {
  position: absolute;
  inset: 0;
  width: ${WIDTH}px;
  height: ${HEIGHT}px;
}

.above { position: relative; }

.row {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 24px;
  font-family: ${mono};
  font-size: 15px;
  line-height: 1.4;
  color: ${INK['250']};
  font-variant-numeric: tabular-nums;
}

.lead { max-width: 900px; }

h1 {
  margin: 0;
  font-family: ${display};
  font-weight: 400;
  font-size: 84px;
  line-height: 1;
  letter-spacing: -0.028em;
  color: ${INK['25']};
}

.proposition {
  margin: 20px 0 0;
  font-family: ${sans};
  font-weight: 400;
  font-size: 30px;
  line-height: 1.3;
  letter-spacing: -0.006em;
  color: ${INK['150']};
}

.rule {
  height: 1px;
  background: ${INK['500']};
  opacity: 0.7;
  margin-bottom: 16px;
}

.foot-left { color: ${INK['250']}; }
.foot-right { color: ${INK['300']}; }
.accent { color: ${INK.signal}; }
</style>
</head>
<body>
  <div class="sheet">
    <svg class="strata" viewBox="0 0 ${WIDTH} ${HEIGHT}" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      <defs>
        <filter id="far" x="-25%" y="-45%" width="150%" height="190%">
          <feGaussianBlur stdDeviation="58" />
        </filter>
        <filter id="mid" x="-25%" y="-45%" width="150%" height="190%">
          <feGaussianBlur stdDeviation="26" />
        </filter>
        <filter id="near" x="-25%" y="-30%" width="150%" height="160%">
          <feGaussianBlur stdDeviation="13" />
        </filter>
        <filter id="shaft" x="-40%" y="-40%" width="180%" height="180%">
          <feGaussianBlur stdDeviation="22" />
        </filter>
        <linearGradient id="light" x1="0" y1="0" x2="0" y2="1">
          <!-- Brightest where the beam breaks through the deck, fading to
               nothing above and below that band, so it never runs to the edge. -->
          <stop offset="0" stop-color="${INK['25']}" stop-opacity="0" />
          <stop offset="0.27" stop-color="${INK['25']}" stop-opacity="0.30" />
          <stop offset="1" stop-color="${INK['25']}" stop-opacity="0" />
        </linearGradient>
      </defs>

      <!-- Far deck: high altocumulus, barely lit. -->
      <g filter="url(#far)" opacity="0.62">
        <ellipse cx="140" cy="64" rx="380" ry="118" fill="${INK['750']}" />
        <ellipse cx="620" cy="18" rx="430" ry="104" fill="${INK['700']}" />
        <ellipse cx="1090" cy="96" rx="360" ry="132" fill="${INK['750']}" />
      </g>

      <!-- The one shaft of light breaking through, angled across the deck. -->
      <g filter="url(#shaft)" opacity="0.5">
        <path d="M742 -60 L986 -60 L606 520 L408 520 Z" fill="url(#light)" />
      </g>

      <!-- Mid strata: the shelf the whole composition sits under. -->
      <g filter="url(#mid)" opacity="0.95">
        <path d="M-40 404 C 170 362 268 436 448 408 C 628 380 726 440 906 414 C 1064 392 1160 428 1240 406 L 1240 560 L -40 560 Z" fill="${INK['800']}" />
      </g>
      <g filter="url(#mid)" opacity="0.8">
        <path d="M-40 470 C 210 442 330 500 540 474 C 750 448 900 500 1090 478 C 1160 470 1200 480 1240 474 L 1240 660 L -40 660 Z" fill="${INK['850']}" />
      </g>

      <!-- Near stratum: the sharpest edge, a hairline of high light on the crest. -->
      <g filter="url(#near)" opacity="0.65">
        <path d="M-40 512 C 200 486 420 534 640 512 C 860 490 1060 526 1240 508 L 1240 660 L -40 660 Z" fill="${INK['650']}" />
      </g>
      <path d="M-40 566 C 240 542 470 586 700 564 C 930 542 1100 574 1240 558 L 1240 660 L -40 660 Z" fill="${INK['900']}" />
    </svg>

    <div class="row above">
      <span>Educational simulation <span class="accent">·</span> no real AWS resources</span>
      <span>${COPY.region} <span class="accent">·</span> ${COPY.altitude} <span class="accent">·</span> ${COPY.qnh}</span>
    </div>

    <div class="lead above">
      <h1>${COPY.name}</h1>
      <p class="proposition">${COPY.proposition}</p>
    </div>

    <div class="above">
      <div class="rule"></div>
      <div class="row">
        <span class="foot-left">account ${COPY.accountId} <span class="accent">·</span> alias ${COPY.accountAlias}</span>
        <span class="foot-right">MIT licensed <span class="accent">·</span> not affiliated with AWS</span>
      </div>
    </div>
  </div>
</body>
</html>`;
}

const browser = await chromium.launch({ channel: 'chrome' });
try {
  const page = await browser.newPage({ viewport: { width: WIDTH, height: HEIGHT }, deviceScaleFactor: 1 });
  await page.setContent(buildHtml(), { waitUntil: 'load' });
  await page.evaluate(() => document.fonts.ready);
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => r(null))));
  await page.screenshot({ path: OUT, type: 'png' });
} finally {
  await browser.close();
}

/* Read the dimensions straight out of the PNG header rather than trusting the
   viewport: a silent change to the layout must fail here, not on a social card. */
const png = readFileSync(OUT);
const width = png.readUInt32BE(16);
const height = png.readUInt32BE(20);
const bytes = statSync(OUT).size;
const kb = (bytes / 1024).toFixed(1);

process.stdout.write(`✓ ${OUT}\n`);
process.stdout.write(`  ${width}×${height}px, ${kb} KB\n`);

if (width !== WIDTH || height !== HEIGHT) {
  process.stdout.write(`  ! expected ${WIDTH}×${HEIGHT}px — the image is the wrong size\n`);
  process.exitCode = 1;
}
