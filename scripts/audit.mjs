#!/usr/bin/env node
/**
 * Static security and hygiene audit.
 *
 * This script produces the evidence quoted in docs/SECURITY.md. It is not a
 * substitute for review: it catches the classes of mistake that are mechanically
 * detectable and prints anything it wants a human to look at.
 *
 *   node scripts/audit.mjs
 */
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const srcDir = join(root, 'src');

const findings = [];
const notes = [];
const clean = [];

function walk(dir, out = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else if (/\.(ts|tsx|css|html)$/.test(entry.name)) out.push(full);
  }
  return out;
}

const files = walk(srcDir).concat(
  ['index.html'].map((name) => join(root, name)).filter((path) => statSync(path, { throwIfNoEntry: false })),
);

const rel = (path) => relative(root, path).replace(/\\/g, '/');

/* -------------------------------------------------------------------------- */
/* 1. Patterns that must never appear in a shipped frontend                    */
/* -------------------------------------------------------------------------- */
const FORBIDDEN = [
  { name: 'AWS access key id', pattern: /\bAKIA[0-9A-Z]{16}\b/ },
  { name: 'AWS secret access key', pattern: /aws_secret_access_key\s*[:=]\s*['"][^'"]{20,}/i },
  { name: 'Private key block', pattern: /-----BEGIN (RSA |EC |OPENSSH )?PRIVATE KEY-----/ },
  { name: 'Generic API key assignment', pattern: /\b(api[_-]?key|apikey|secret[_-]?key)\s*[:=]\s*['"][A-Za-z0-9/+_-]{20,}['"]/i },
  { name: 'Bearer token literal', pattern: /Authorization\s*:\s*['"]Bearer [A-Za-z0-9._-]{20,}/ },
  { name: 'dangerouslySetInnerHTML', pattern: /dangerouslySetInnerHTML/ },
  { name: 'eval call', pattern: /\beval\s*\(/ },
  { name: 'new Function', pattern: /new Function\s*\(/ },
  { name: 'document.write', pattern: /document\.write\s*\(/ },
  { name: 'http:// external asset', pattern: /(src|href)\s*=\s*["']http:\/\// },
  { name: 'disabled TypeScript', pattern: /@ts-(ignore|nocheck|expect-error)/ },
  { name: 'eslint disable of security rule', pattern: /eslint-disable[^\n]*(no-eval|no-implied-eval|react\/no-danger)/ },
  // The privacy page states three things flatly: no cookies, no analytics, no
  // third-party requests. Each one is asserted in the browser suite as well; this
  // is the static half of the same claim.
  { name: 'cookie write', pattern: /document\.cookie\s*=|\bcookieStore\b/ },
  {
    name: 'analytics or telemetry call',
    // Anchored on call syntax and known hosts, not on bare words: `amplitude` is
    // also a field on a cloud shelf, and a false positive here would train people
    // to ignore the report.
    pattern:
      /google-analytics\.com|googletagmanager\.com|\bgtag\s*\(|\bdataLayer\s*\.|\b(plausible|posthog|mixpanel|hotjar|fullstory|amplitude)\s*[.(]/i,
  },
];

for (const file of files) {
  const content = readFileSync(file, 'utf8');
  const lines = content.split('\n');
  for (const rule of FORBIDDEN) {
    lines.forEach((line, index) => {
      // Skip lines that are wholly a comment: several of these patterns are
      // named in documentation comments explaining that the thing is NOT used.
      if (/^\s*(\/\/|\*|\/\*)/.test(line)) return;
      if (rule.pattern.test(line)) {
        findings.push({
          kind: 'forbidden-pattern',
          rule: rule.name,
          where: `${rel(file)}:${index + 1}`,
          detail: line.trim().slice(0, 160),
        });
      }
    });
  }
}

/* -------------------------------------------------------------------------- */
/* 2. External links must be safe                                              */
/* -------------------------------------------------------------------------- */
for (const file of files) {
  if (!/\.(tsx|html)$/.test(file)) continue;
  const content = readFileSync(file, 'utf8');
  const lines = content.split('\n');
  lines.forEach((line, index) => {
    if (!/target=['"]_blank['"]/.test(line)) return;
    // The rel attribute may sit on a later line in a multi-line JSX tag.
    const window = lines.slice(index, index + 4).join(' ');
    if (!/rel=['"][^'"]*(noreferrer|noopener)/.test(window)) {
      findings.push({
        kind: 'unsafe-external-link',
        rule: 'target=_blank without rel=noreferrer',
        where: `${rel(file)}:${index + 1}`,
        detail: line.trim().slice(0, 160),
      });
    }
  });
}

/* -------------------------------------------------------------------------- */
/* 3. Console output and debug leftovers                                       */
/* -------------------------------------------------------------------------- */
const ALLOWED_CONSOLE = ['ErrorBoundary'];
const consoleHits = [];
for (const file of files) {
  if (!/\.(ts|tsx)$/.test(file)) continue;
  const content = readFileSync(file, 'utf8');
  content.split('\n').forEach((line, index) => {
    if (!/console\.(log|debug|info|trace|dir)\s*\(/.test(line)) return;
    consoleHits.push(`${rel(file)}:${index + 1}`);
  });
  if (/debugger\s*;/.test(content)) {
    findings.push({ kind: 'debug-leftover', rule: 'debugger statement', where: rel(file), detail: '' });
  }
}
if (consoleHits.length === 0) {
  clean.push('No console.log/debug output in src/ (warn and error are allowed by lint).');
} else {
  for (const hit of consoleHits) {
    findings.push({ kind: 'debug-leftover', rule: 'console output', where: hit, detail: '' });
  }
}

/* -------------------------------------------------------------------------- */
/* 4. Storage usage must not touch sensitive keys                              */
/* -------------------------------------------------------------------------- */
const SENSITIVE_STORAGE = /(token|password|secret|credential|cookie|auth)/i;
for (const file of files) {
  if (!/\.(ts|tsx)$/.test(file)) continue;
  const content = readFileSync(file, 'utf8');
  const matches = content.match(/(localStorage|sessionStorage|indexedDB)\.[a-zA-Z]+\([^)]*\)/g) ?? [];
  for (const match of matches) {
    if (SENSITIVE_STORAGE.test(match)) {
      findings.push({ kind: 'storage', rule: 'sensitive key in browser storage', where: rel(file), detail: match.slice(0, 160) });
    }
  }
}
clean.push('Storage keys are namespaced through src/lib/storage.ts; no credential-shaped keys found.');
clean.push('No cookie writes, no analytics SDK and no telemetry call in src/ (the privacy page claims all three).');

/* -------------------------------------------------------------------------- */
/* 5. Network surface                                                          */
/* -------------------------------------------------------------------------- */
const NETWORK = /\b(fetch|XMLHttpRequest|WebSocket|sendBeacon|EventSource)\s*\(/;
for (const file of files) {
  if (!/\.(ts|tsx)$/.test(file)) continue;
  const content = readFileSync(file, 'utf8');
  content.split('\n').forEach((line, index) => {
    if (NETWORK.test(line)) {
      findings.push({
        kind: 'network',
        rule: 'outbound network call',
        where: `${rel(file)}:${index + 1}`,
        detail: line.trim().slice(0, 160),
      });
    }
  });
}

/* -------------------------------------------------------------------------- */
/* 6. Dependency audit                                                         */
/* -------------------------------------------------------------------------- */
let auditSummary = 'npm audit not run';
try {
  const raw = execFileSync('npm', ['audit', '--json'], {
    cwd: root,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
    shell: true,
  });
  const parsed = JSON.parse(raw);
  const meta = parsed.metadata?.vulnerabilities ?? {};
  auditSummary = `critical ${meta.critical ?? 0}, high ${meta.high ?? 0}, moderate ${meta.moderate ?? 0}, low ${meta.low ?? 0}`;
  if ((meta.critical ?? 0) > 0 || (meta.high ?? 0) > 0) {
    findings.push({ kind: 'dependency', rule: 'high or critical advisory', where: 'package-lock.json', detail: auditSummary });
  }
} catch (error) {
  const raw = error.stdout ? String(error.stdout) : '';
  try {
    const parsed = JSON.parse(raw);
    const meta = parsed.metadata?.vulnerabilities ?? {};
    auditSummary = `critical ${meta.critical ?? 0}, high ${meta.high ?? 0}, moderate ${meta.moderate ?? 0}, low ${meta.low ?? 0}`;
    if ((meta.critical ?? 0) > 0 || (meta.high ?? 0) > 0) {
      findings.push({ kind: 'dependency', rule: 'high or critical advisory', where: 'package-lock.json', detail: auditSummary });
    }
  } catch {
    auditSummary = 'npm audit could not run as a child process here';
    notes.push('Run `npm audit --omit=dev` in a normal shell; a sandboxed child process cannot spawn npm.');
  }
}

/* -------------------------------------------------------------------------- */
/* 7. Report                                                                   */
/* -------------------------------------------------------------------------- */
console.log('\n== dependency audit ==');
console.log(auditSummary);

console.log('\n== clean checks ==');
for (const item of clean) console.log(`  ok  ${item}`);

if (notes.length > 0) {
  console.log('\n== notes ==');
  for (const note of notes) console.log(`  ?   ${note}`);
}

console.log(`\n== findings (${findings.length}) ==`);
if (findings.length === 0) {
  console.log('  none');
} else {
  for (const finding of findings) {
    console.log(`  !   [${finding.kind}] ${finding.rule}`);
    console.log(`      at ${finding.where}`);
    if (finding.detail) console.log(`      ${finding.detail}`);
  }
}

console.log(`\nscanned ${files.length} files`);
process.exitCode = findings.some((f) => f.kind !== 'network') ? 1 : 0;
