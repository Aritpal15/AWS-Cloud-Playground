# Security review

Review date: 2026-12-08. Scope: the whole repository as shipped (`src/`, `scripts/`, `infra/`,
build configuration), plus the runtime behaviour of the production build in a real browser.

This document records what was checked, what the checks actually returned, and what remains
unproven. Passing an automated check is not evidence that a system is secure.

## 1. Threat model

The product is a static site with no server, no accounts and no secrets. The realistic threats are:

| Threat | Exposure |
| --- | --- |
| Credential or secret leakage in the repo or bundle | None should exist — there is nothing to authenticate to. |
| Cross-site scripting through user-controlled data | User input is limited to simulator configuration (names, CIDRs, policy JSON, rule descriptions) rendered as text. |
| Malicious or corrupted persisted data | Everything in IndexedDB/localStorage can be edited by the user or by an extension. Read back through zod. |
| Third-party data exfiltration | The app must make no outbound request. |
| Supply-chain compromise | npm dependencies and the vendored agent skills. |
| Hosting misconfiguration | Public bucket, missing HTTPS, permissive error responses. |

Out of scope by construction: authentication, authorisation, session management, server-side
injection, payment data.

## 2. Results

### 2.1 Dependency audit

```
$ npm audit --omit=dev     → found 0 vulnerabilities
$ npm audit                → found 0 vulnerabilities
```

Production dependencies number eleven: `react`, `react-dom`, `react-router-dom`, `three`, `gsap`,
`lenis`, `lucide-react`, `clsx`, `zod`, `zustand`, `idb-keyval`, plus three `@fontsource` font
packages. No dependency has an active advisory at the review date.

### 2.2 Static scan (`npm run audit:static`) — 0 findings across 250 files

`scripts/audit.mjs` checks, and currently finds nothing for:

- AWS access key ids, secret access keys, private key blocks, generic API-key assignments,
  literal bearer tokens;
- `dangerouslySetInnerHTML`, `eval(`, `new Function`, `document.write`;
- `http://` asset references;
- `target="_blank"` without `rel="noreferrer|noopener"`;
- `console.log`/`debug`/`info`/`trace` in `src/` (only `console.error` in the error boundary and
  `console.warn` are permitted, and only there);
- `debugger` statements, `@ts-ignore`, and eslint-disables of security rules;
- credential-shaped keys in browser storage.

Two caveats about the tool itself, both honest:

- It cannot run `npm audit` as a child process in this sandbox (`spawn EPERM`), so the dependency
  numbers above come from running `npm audit` directly.
- Its first run flagged a *comment* in `src/simulation/iam/generator.ts` that documents the absence
  of `dangerouslySetInnerHTML`. The scanner now skips comment-only lines; that false positive was
  fixed rather than suppressed.

### 2.3 Injection and rendering

- Every dynamic value is rendered as a React text node. There is no HTML sink anywhere:
  `dangerouslySetInnerHTML` does not appear in `src/`.
- The IAM policy editor is a `<textarea>` plus a structured editor; malformed JSON surfaces a parse
  error with the statement index, and the JSON view is produced by `JSON.stringify` in
  `src/simulation/iam/generator.ts`.
- URLs come from typed constants; the only external links are `docs.aws.amazon.com` and the
  repository URL, opened with `rel="noreferrer noopener"`.
- Text from forms is bounded (`maxLength`, length-validated names) and control characters are
  stripped by `sanitiseText` before storage.

### 2.4 Persisted data (the real trust boundary)

Anything in IndexedDB or `localStorage` is attacker-controlled in the sense that a user (or an
extension, or a stale build) can put anything there. The boundary is:

1. `src/lib/storage.ts` never throws, never parses into state directly, and degrades to memory when
   storage is unavailable or full (with one visible warning, not silent failure).
2. `src/modules/workspace/store.ts` validates every read with zod (`preferencesSchema`,
   `bookmarksSchema`, `progressSchema`, `savedIndexSchema`) and falls back to defaults on failure.
3. Saved simulator state is additionally validated by the owning simulator's `migrate(raw, version)`,
   which is required to return `null` rather than throw; the lab shell then starts a fresh
   configuration and tells the user.
4. Keys are namespaced `acp:v1:*`; no credential-shaped key is ever written. No personal data is
   collected, and nothing leaves the browser.

Residual risk: a hostile payload that *satisfies* the schemas but contains extreme values (for
example a 100 000-rule security group) would be accepted. Sizes are bounded where the schemas allow
it; deep structural abuse is not defended against, and there is no server to protect.

### 2.5 Network surface

`grep` for `fetch(`, `XMLHttpRequest`, `WebSocket`, `sendBeacon`, `EventSource` in `src/`: none.
The audit script reports zero outbound calls, and a Playwright test
(`resilience › the app makes no outbound network requests`) fails if any request leaves
`127.0.0.1`. Fonts are self-hosted, icons are inlined SVG, the cloud scene is generated from a
shader, and no image is loaded from the network.

### 2.6 Browser security checks

Verified in Chrome against the production build:

- no page errors and no failed requests on any route (`/`, `/labs`, all six consoles,
  `/library`, `/library/:id`, `/scenarios`, `/scenarios/:id`, `/workspace`, unknown routes);
- keyboard walk through the shell: skip link is the first tab stop, focus stays visible, the mobile
  sheet traps focus and returns it on close;
- the DOM never contains a `<script>` injected from data.

### 2.7 Hosting configuration

`infra/cloudformation.yaml` provisions, and `docs/DEPLOYMENT.md` explains:

- S3 bucket private, SSE-S3, versioned, Block Public Access all four flags on, ownership enforced;
- access only through CloudFront **Origin Access Control** (SigV4), with a bucket policy scoped to
  the distribution ARN — no public policy, no legacy OAI;
- HTTPS only (`redirect-to-https`), TLS 1.2_2021 minimum, HTTP/2 + HTTP/3;
- response headers: CSP, HSTS (2 years, includeSubdomains, preload), `X-Content-Type-Options`,
  `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`, a restrictive
  `Permissions-Policy`, `Cross-Origin-Opener-Policy` and `Cross-Origin-Resource-Policy`;
- SPA fallback returns `index.html` with **200** for 403/404, cached for only 10 seconds.

The deployment identity is scoped to `s3:PutObject`/`DeleteObject`/`ListBucket` on one bucket and
`cloudfront:CreateInvalidation` on one distribution. `AdministratorAccess` is not used anywhere.

## 3. Content Security Policy

Shipped (CloudFront response-headers policy, mirrored in the deployment doc):

```
default-src 'self'; base-uri 'self'; object-src 'none'; frame-ancestors 'none';
img-src 'self' data: blob:; font-src 'self' data:;
style-src 'self' 'unsafe-inline'; script-src 'self';
connect-src 'self'; media-src 'self'; worker-src 'self' blob:;
manifest-src 'self'; form-action 'none'; upgrade-insecure-requests
```

**Known limitation:** `style-src` allows inline styles. React sets element `style` attributes (for
example the altitude rail's needle transform and the one-time boot fade in `index.html`), and a
nonce-based policy would require a server to inject it, which a static host cannot do. The
consequence is limited to style injection: `script-src 'self'` means a style injection cannot
execute JavaScript. Removing `'unsafe-inline'` would require dropping every inline style, which
this codebase does not do.

## 4. Unresolved and accepted risks

1. **Style-src inline** as described above.
2. **Schema-valid but extreme persisted values** are not defended against (§2.4).
3. **No Subresource Integrity** for the bundle: it is self-hosted and hashed, and SRI has no
   meaning for same-origin script tags in a static SPA.
4. **Vendored agent skills** in `.agents/skills/` are third-party content with their own licences.
   They are *not* bundled into `dist/` and do not execute in the browser. A licensing review was
   completed on 2026-12-11: ten of the twelve skill sets are MIT (notice required, licence text not
   vendored), `unslop` is CC BY 4.0 (attribution, licence link and modification notice required),
   and **`impeccable` states no licence at all** — default copyright, so redistributing it in a
   public repository is not covered by any grant. The findings, the evidence for each skill and the
   four options are in [`docs/RELEASE-READINESS.md`](RELEASE-READINESS.md) §6. No change has been
   made; the decision is the owner's.
5. **`style-src` and CSP enforcement are only as good as the header delivery.** Verified in the
   template and documented; not verified against a live distribution, because nothing was
   deployed.
6. **No penetration test or manual security review by a second party** has been performed. The
   review above is a code-level audit by the authoring agent.

## 5. How to re-run this review

```bash
npm audit --omit=dev      # dependency advisories
node scripts/audit.mjs    # secret and unsafe-API scan
npm run lint              # typed rules, including module boundaries
npm run test              # 1180 unit/integration tests
npm run e2e               # browser tests, including the no-outbound-request assertion
npm run check:links       # crawled build: no dead routes, links or assets
grep -riE "AKIA|aws_secret|api[_-]?key" dist/   # post-build secret sweep
```

## 6. What the privacy page claims, and where it is enforced

`/privacy` and `/terms` are part of the attack surface in one way only: they are public claims,
so they must stay true. The mechanism is that each claim is either derived from a constant
(the storage keys come from `src/lib/storage.ts` via `scopedKey`, the licence and version from
`src/lib/constants.ts`) or enforced by something the test suite asserts:

| Claim on the privacy page | Enforced by |
| --- | --- |
| No cookies are set | No code path writes `document.cookie`; `scripts/audit.mjs` scans for it |
| No analytics or third-party requests | `tests/e2e/shell.spec.ts` asserts zero outbound requests; CSP `connect-src 'self'` |
| Data lives only in this browser | `modules/workspace` is the only writer, through `src/lib/storage.ts` |
| Every stored value is validated | Every read passes a zod schema and degrades to a default |
| Deletion is immediate and permanent | `deleteSimulation` / `resetAll` write `null` to each key; no server-side copy exists |

The copy also states the one thing it cannot know — what the hosting provider's access logs
record — and attributes it to the operator rather than claiming it away.

