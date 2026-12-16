#!/usr/bin/env node
/**
 * Deploy the production build to S3 and invalidate CloudFront.
 *
 * Deliberately boring and dependency-free: it shells out to the AWS CLI, which
 * means the deployment works with whatever credentials the operator has already
 * configured (SSO, assumed role, profile) and never handles secrets itself.
 *
 * Usage
 *   node scripts/deploy.mjs --bucket <name> --distribution <id> [--profile <p>]
 *                           [--region us-east-1] [--skip-build] [--dry-run]
 *                           [--require-origin]
 *
 * Cache strategy
 *   /assets/*        immutable, one year, uploaded first
 *   everything else  no-cache, uploaded second (index.html must never be stale)
 *
 * Origin check
 *   `public/robots.txt` and `public/sitemap.xml` are read by crawlers that never
 *   run JavaScript, so they cannot be fixed at runtime the way the canonical link
 *   is. Until an operator replaces the placeholder origin, publishing is a warning;
 *   with `--require-origin` it is an error, which is what CI should pass.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { resolve, sep } from 'node:path';

const args = process.argv.slice(2);

function readFlag(name, fallback) {
  const index = args.indexOf(`--${name}`);
  if (index === -1) return fallback;
  const value = args[index + 1];
  if (!value || value.startsWith('--')) return true;
  return value;
}

const bucket = readFlag('bucket');
const distribution = readFlag('distribution');
const profile = readFlag('profile');
const region = readFlag('region', 'us-east-1');
const skipBuild = Boolean(readFlag('skip-build', false));
const dryRun = Boolean(readFlag('dry-run', false));
const requireOrigin = Boolean(readFlag('require-origin', false));

if (!bucket || bucket === true) {
  console.error('error: --bucket <bucket-name> is required');
  process.exit(1);
}

const root = resolve(import.meta.dirname, '..');
const dist = resolve(root, 'dist');

function aws(serviceArgs, options = {}) {
  const profileArgs = profile && profile !== true ? ['--profile', String(profile)] : [];
  const command = ['aws', ...serviceArgs, '--region', String(region), ...profileArgs];
  if (dryRun) {
    console.log(`[dry-run] ${command.join(' ')}`);
    return '';
  }
  return execFileSync(command[0], command.slice(1), {
    cwd: root,
    stdio: options.capture ? 'pipe' : 'inherit',
    encoding: 'utf8',
  });
}

if (!skipBuild) {
  console.log('› building production bundle');
  execFileSync('npm', ['run', 'build'], { cwd: root, stdio: 'inherit', shell: true });
}

if (!existsSync(dist)) {
  console.error('error: dist/ is missing. Run `npm run build` first.');
  process.exit(1);
}

/**
 * The crawler-readable files still name the placeholder origin until an operator
 * sets it. Check the build rather than trusting a checklist.
 */
const PLACEHOLDER_ORIGIN = 'aws-cloud-playground.example.com';
const placeholderFiles = ['robots.txt', 'sitemap.xml']
  .map((name) => resolve(dist, name))
  .filter((file) => existsSync(file) && readFileSync(file, 'utf8').includes(PLACEHOLDER_ORIGIN));

if (placeholderFiles.length > 0) {
  const names = placeholderFiles.map((file) => file.replace(`${dist}${sep}`, '')).join(' and ');
  const note =
    `${names} still name the placeholder origin ${PLACEHOLDER_ORIGIN}.\n` +
    '  Replace it in public/robots.txt and public/sitemap.xml, then rebuild. The canonical\n' +
    '  and og:url tags are written at runtime and are already correct.';
  if (requireOrigin) {
    console.error(`error: ${note}`);
    process.exit(1);
  }
  console.warn(`\nwarning: ${note}\n`);
}

const hasAssets = existsSync(resolve(dist, 'assets'));
console.log(`› uploading hashed assets to s3://${bucket}/assets`);

if (hasAssets) {
  aws([
    's3',
    'sync',
    resolve(dist, 'assets'),
    `s3://${bucket}/assets`,
    '--delete',
    '--cache-control',
    'public,max-age=31536000,immutable',
    '--exclude',
    '*.map',
  ]);
}

console.log(`› uploading shell and static files to s3://${bucket}/`);
aws([
  's3',
  'sync',
  resolve(dist),
  `s3://${bucket}/`,
  '--delete',
  '--exclude',
  'assets/*',
  '--exclude',
  '*.map',
  '--cache-control',
  'no-cache,must-revalidate',
]);

// Explicit content types the CLI cannot infer reliably for extension-less files.
const rootEntries = readdirSync(dist, { withFileTypes: true })
  .filter((entry) => entry.isFile())
  .map((entry) => entry.name);
if (rootEntries.includes('index.html')) {
  aws([
    's3',
    'cp',
    resolve(dist, 'index.html'),
    `s3://${bucket}/index.html`,
    '--cache-control',
    'no-cache,must-revalidate',
    '--content-type',
    'text/html; charset=utf-8',
    '--metadata-directive',
    'REPLACE',
  ]);
}

if (distribution && distribution !== true) {
  console.log(`› invalidating CloudFront ${distribution}`);
  const paths = JSON.stringify({ Paths: { Quantity: 2, Items: ['/index.html', '/'] } });
  aws([
    'cloudfront',
    'create-invalidation',
    '--distribution-id',
    String(distribution),
    '--invalidation-batch',
    paths,
  ]);
} else {
  console.log('! no --distribution given, skipping invalidation (index.html will be stale at the edge)');
}

console.log('✓ deployed');
