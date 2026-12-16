# AWS Cloud Playground

An interactive AWS simulation studio. Build buckets, instances, VPCs, IAM policies, load
balancers and security groups in the browser, then read exactly why the result worked or was
denied — no AWS account, no credentials, no cost, no network calls.

![The Explore hero: a real-time cloud deck behind the headline](docs/screenshots/explore.jpg)

## 1. What this is

Six working AWS consoles that evaluate **what you build**, not what you click. Every subnet,
rule, policy and target group resolves to an answer you can read back: which rule matched, which
route won, which health check failed, whether an access request was allowed and which statement
decided it.

Nothing is provisioned. Nothing is billed. There is no backend, no account, no credential and no
API call anywhere in the product — the whole studio is a static site that runs in your browser.

## 2. Why it exists

Most AWS learning material shows you a diagram and asks you to believe it. The parts that
actually matter — deny-by-default, explicit-deny precedence, longest-prefix routing, stateful
security groups, health-check reachability — only become obvious when you build a wrong version
and read the consequence.

So this project treats the console as the curriculum. You start from a configuration that already
has a real problem in it, change one thing, and read the evaluation.

## 3. Main features

- **Six functional simulators** — S3, EC2, VPC, Security Groups, IAM and Elastic Load Balancing —
  each with its own state, validation, operations and evaluation logic. Configuration changes
  change the results; the evaluation is a pure function of the state.
- **Explained outcomes.** Failures are numbered traces that name the component which made the
  decision (`Network ACL → Security group → Delivered · subnet`), not generic errors.
- **Findings with evidence.** Every issue states what is true, why, which resource, and the
  concrete change that resolves it.
- **An 18-service reference library** with when-to-use, when-not-to, key concepts, cost drivers,
  common mistakes and interview questions.
- **Twelve authored scenarios** across seven areas — design, troubleshooting, security, storage,
  availability, load balancing, permissions — scored against real checks with guardrails.
- **A workspace that remembers** saved configurations, bookmarks, progress and preferences,
  entirely in your browser.
- **A dark, cloud-borne identity**: a live WebGL cloud deck, an instrument-style altitude rail,
  Newsreader/Plex typography, hairline surfaces, one accent. No template aesthetics.
- **Reduced-motion parity.** Every animation has a static equivalent; the hero renders a real
  SVG cloud poster instead of a grey gradient.
- **A loading surface, not a spinner.** Every route is a lazy chunk with its own page-shaped
  skeleton that reserves the layout, announces itself once, and removes its one animation under
  reduced motion. A cold deep link to `/labs/vpc` looks like the console, not like a blank page.
- **Share metadata and a real legal surface.** Per-route titles, descriptions, canonical and Open
  Graph tags written at runtime; a generated 1200×630 share image; a privacy policy and terms
  page whose claims are written against the code (no cookies, no analytics, no accounts).
- **Keyboard and screen-reader support** throughout, including the network topology diagram and
  the loading states.

## 4. Technology stack

| Concern | Choice |
| --- | --- |
| Framework | React 19 + TypeScript 6 (strict) + Vite 8 |
| Styling | Tailwind CSS v4 (CSS-first) over a token layer in `src/design-system/tokens.css` |
| Motion | GSAP 3.15 + ScrollTrigger, Lenis |
| 3D | three.js 0.187 (one hero scene, lazy-loaded) + SVG for the topology canvas |
| State | zustand; zod for every value read back from storage |
| Persistence | IndexedDB (`idb-keyval`) for saved simulations, `localStorage` for preferences |
| Unit/integration | Vitest 5 + React Testing Library |
| Browser | Playwright 1.65 (Chromium) |
| Quality | ESLint 9 (typed, boundaries enforced) + Prettier |

No other runtime dependencies: `clsx`, `lucide-react` icons, `zod`, `idb-keyval`. There is no
CSS-in-JS runtime, no component library dependency, and no analytics.

## 5. Architecture overview

Three rules hold the project together:

1. **One token layer.** Colour, space, type, motion and radii live in
   `src/design-system/tokens.css`. No component defines a raw colour or an off-grid size.
2. **One direction of dependency.** `app → modules → (simulation | components | design-system) →
   lib`. The simulation engine is framework-free TypeScript; `src/lib` imports nothing.
3. **The registry is the only global.** `src/modules/labs/simulators/registry.ts` is the single
   file that knows every simulator exists, so adding a seventh changes one line there.

The full contract — layer table, the `SimulatorDefinition` interface, the persistence boundary,
motion ownership and how to add a simulator — is in [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md).
The AWS behaviour each simulator
reproduces (with the doc pages it was verified against) is in
[`docs/AWS-ACCURACY.md`](docs/AWS-ACCURACY.md).

```
browser
  ├─ app shell (routes, providers, per-route skeletons, altitude rail navigation, SEO meta,
  │             route error boundary)
  ├─ modules
  │    ├─ explore      landing journey
  │    ├─ labs         lab index + the six simulators (each: state / evaluate / operations / UI)
  │    ├─ services     the AWS reference library
  │    ├─ scenarios    engine + twelve authored cases + runner
  │    ├─ workspace    saved simulations, bookmarks, progress, preferences
  │    └─ legal        privacy policy and terms, as data
  ├─ simulation        net (IPv4/CIDR/SG/routes) + iam (policy/conditions/evaluation) + scoring
  ├─ motion + three    GSAP/Lenis system, WebGL cloud deck, SVG topology canvas
  └─ lib               formatting, ids, validation, storage
```

A production build splits into 76 files, 2.5 MB total, with three.js (524 kB) and GSAP (120 kB)
in their own chunks that only load when a scene needs them. The first paint is the shell plus the
current route.

## 6. Project structure

```
├─ docs/                     architecture, AWS accuracy, components, deployment,
│                            security, testing, screenshots/
├─ infra/cloudformation.yaml S3 + OAC + CloudFront + ACM + CloudWatch
├─ public/                   favicon, og-image (1200×630), robots.txt, sitemap.xml
├─ scripts/                  deploy.mjs, audit.mjs, capture-screenshots.mjs,
│                            check-links.mjs, generate-og-image.mjs
├─ src/
│  ├─ app/                   App, routes, providers, layouts, navigation, 404,
│  │                         seo/ (titles and sharing), RouteSkeletons, RouteError
│  ├─ design-system/         tokens.css + 30 primitives + primitives.css
│  │                         + skeletons/ (the page-shaped loading surface)
│  ├─ components/            brand marks, atmosphere layers, motion widgets
│  ├─ motion/                GSAP registration, scoped contexts, Lenis, reveals, progress
│  ├─ three/                 CloudDeck + shader, SVG TopologyCanvas, poster fallback
│  ├─ simulation/            types, net/, iam/, evaluate.ts
│  ├─ content/               services (18), concepts (24), schemas
│  ├─ modules/               explore, labs (+ 6 simulators + shared kit), services,
│  │                         scenarios (+ engine + data), workspace, legal
│  └─ lib/                   format, ids, storage, validation, dom, media queries
├─ tests/
│  ├─ unit/                  78 files: engine, simulators, content, scenarios, UI, motion,
│  │                         app (route skeletons), legal
│  └─ e2e/                   Playwright: shell/responsive + functional labs suite
└─ index.html, vite.config.ts, playwright.config.ts, eslint.config.js
```

## 7. Installation

Requires **Node.js 20.19+** and npm.

```bash
git clone <this-repo> aws-cloud-playground
cd aws-cloud-playground
npm install
```

Fonts are self-hosted through `@fontsource` packages, so the app makes **zero** external requests
at runtime. Nothing is fetched from a CDN, and no API key or `.env` value is required.

## 8. Local development

```bash
npm run dev        # Vite dev server
npm run build      # typecheck + production build into dist/
npm run preview    # serve the production build (port 4321)
npm run typecheck  # tsc --noEmit on the app project
npm run lint       # ESLint (typed rules + module boundaries)
npm run format     # Prettier (configured; not run in bulk, see §18)
npm run test       # Vitest unit + integration
npm run e2e        # Playwright (desktop, tablet, mobile)
npm run og:image   # regenerate public/og-image.png from the design tokens
npm run check:links # crawl the preview build for broken routes, links and assets
npm run perf       # load timings and hero frame rate under CPU/network throttling
npm run a11y       # axe + accessibility-tree audit across all 15 routes
npm run audit:static  # secret/unsafe-API scan
npm run verify     # typecheck → lint → unit → audit → build → e2e
```

The dev server needs no configuration. If you work in a sandbox that blocks the npm cache, point
it at a workspace directory first: `npm_config_cache="$PWD/.tmp/npm-cache" npm run dev`.

## 9. Using the product

**Explore** (`/`) is a continuous vertical journey — the cloud deck, the premise, an anatomy of
how a request resolves, the six consoles, incidents, and the way in. Scroll, or jump with the
altitude rail on the right edge.

**Cloud Labs** (`/labs`) is the instrument index of the six consoles. Each console is a three-zone
workspace: a resource rail, a canvas for the selected resource, and an inspector with the
evaluation trace, findings, properties and activity. `⌘/Ctrl+Z` undoes, `⇧Z` redoes, `S` opens
save. Every console starts from a working configuration with a real problem in it.

**Service Library** (`/library`) is the reference atlas: filter by category, search, bookmark.
**Scenarios** (`/scenarios`) opens a console in a broken state and scores your fix.
**My Workspace** (`/workspace`) holds everything the studio remembers.
**Privacy** (`/privacy`) and **Terms** (`/terms`) are reachable from the footer on every page and
are written from the code: the storage keys they name come from `src/lib/storage.ts`, and the
statement that nothing is collected is the same one the app makes by having no backend.

## 10. The six simulators

### Amazon S3 — durability, storage classes and exposure

![S3 console](docs/screenshots/lab-s3.png)

Create buckets (real naming rules, with the exact failing rule shown), add objects with a size and
storage class, and manage versioning, lifecycle rules, bucket policy and Block Public Access.
What the evaluation covers: public-exposure detection with the decisive policy statement named,
versioning off with deletes in play, missing lifecycle rules on a growing bucket, Glacier chosen
for hot data, Intelligent-Tiering minimum-duration waste, and a monthly cost estimate from bytes
per class with the price table stated in the code.

### Amazon EC2 — lifecycle, storage and exposure

![EC2 console](docs/screenshots/lab-ec2.png)

Launch instances with AMI, type, AZ, subnet, volumes, security groups, IAM instance profile and
monitoring; drive the real lifecycle (pending → running → stopping → stopped → terminated, and
reboot), where a terminated instance cannot start, a stop clears the public IP and keeps EBS.
The evaluation flags single-AZ spread, unencrypted volumes, missing instance profiles, `gp2` that
should be `gp3`, `deleteOnTermination` off on a temporary instance, and instance types that do not
fit the workload.

### Amazon VPC — subnets, routes and reachability

![VPC console with the live topology](docs/screenshots/lab-vpc.png)

Plan CIDR space with overlap detection, create public and private subnets, build route tables,
attach an internet gateway, and place NAT gateways — including the classic mistake of putting one
in a private subnet, which the console refuses with the reason. The connectivity test walks every
hop and numbers it: return-path lookup → network ACL → security groups → delivery. Public/private
is derived from the route table, never asserted by the user.

### Security Groups — rules, statefulness and exposure

![Security groups console](docs/screenshots/lab-security-groups.png)

Inbound and outbound rules by CIDR or by group reference, with real validation (duplicate rules,
protocol-specific port semantics, ICMP type/code). The connectivity test explains stateful return
traffic explicitly, and the exposure score reacts to `22`/`3389` open to the world.

### AWS IAM — policy evaluation and least privilege

![IAM console](docs/screenshots/lab-iam.png)

Users, groups, roles with trust policies, inline and attached policies, permissions boundaries.
The access tester resolves a request through every layer and reports `allowed`,
`explicitDeny` or `implicitDeny` with the decisive statement and a numbered trace. Wildcard
matching implements the real semantics (`*` = any sequence, `?` = exactly one character).
Findings cover `Action: "*"` on `Resource: "*"`, over-broad trust policies, unused policies and
missing boundaries.

### Elastic Load Balancing — health, listeners and distribution

![ELB console](docs/screenshots/lab-elb.png)

Application and network load balancers across at least two AZs, listeners, and target groups with
health-check settings. A target is healthy only if the instance runs, the health-check port is
reachable from the load balancer (route **and** security group), the path returns a success code
and the protocol matches; each failing condition is reported separately with a trace. Listener
rules route a sample URL by path and host, and traffic distribution skips unhealthy targets.

## 11. Scenarios and challenges

![Scenario runner with live evaluation](docs/screenshots/scenario-run.png)

Twelve cases, two per service, across design, troubleshooting, security, storage, availability,
load balancing and permissions. Each opens a console in a specific broken state, states the
symptom as a colleague would describe it, lists objectives and guardrails, and re-scores as you
work. Guardrails hard-fail the run — closing a hole by deleting the resource is not a fix.

Scoring normalises check weights, applies a pass mark of 70 by default, and caps a guarded run.
Each check has an explanation naming the mechanism, so a low score still teaches. Hints are
revealed one at a time, and finishing records the score in your workspace.

## 12. The workspace and your data

Everything lives in this browser and nowhere else. Saved configurations go to IndexedDB, small
preferences to `localStorage`, all under an `acp:v1:*` namespace. Every read is validated with
zod — corrupt or hostile data degrades to a default instead of crashing — and when storage is
unavailable the app keeps working in memory and says so.

There is no account, no telemetry and no personal data collected. Clearing site data deletes
everything, which is the intended way to reset.

## 13. Screenshots

All images in [`docs/screenshots/`](docs/screenshots) are captured from the production build by
`scripts/capture-screenshots.mjs`. Regenerate them after any UI change:

```bash
npm run build && npm run preview      # terminal 1
node scripts/capture-screenshots.mjs  # terminal 2
```

| Screen | Image |
| --- | --- |
| Explore (live WebGL deck) | [`explore.jpg`](docs/screenshots/explore.jpg) |
| Explore (reduced motion poster) | [`explore-reduced-motion.png`](docs/screenshots/explore-reduced-motion.png) |
| Explore journey, full page | [`explore-journey.jpg`](docs/screenshots/explore-journey.jpg) |
| Cloud Labs index | [`cloud-labs.png`](docs/screenshots/cloud-labs.png) |
| S3 · EC2 · VPC · Security Groups · IAM · ELB | `lab-*.png` |
| Scenarios ledger and runner | [`scenarios.png`](docs/screenshots/scenarios.png), [`scenario-run.png`](docs/screenshots/scenario-run.png) |
| Service library and a service entry | [`service-library.png`](docs/screenshots/service-library.png), [`service-s3.png`](docs/screenshots/service-s3.png) |
| My workspace | [`workspace.png`](docs/screenshots/workspace.png) |
| Privacy policy and terms | [`privacy.png`](docs/screenshots/privacy.png), [`terms.png`](docs/screenshots/terms.png) |
| Mobile explore and mobile VPC console | [`mobile-explore.png`](docs/screenshots/mobile-explore.png), [`mobile-lab-vpc.png`](docs/screenshots/mobile-lab-vpc.png) |

The share image is generated separately, from the same tokens, by `npm run og:image`:
[`public/og-image.png`](public/og-image.png) at 1200×630.

## 14. Testing

```bash
npm run test         # 76 files, 1184 unit/integration tests
npm run e2e          # 78 browser tests across desktop, tablet and mobile frames
npm run check:links  # crawl the preview build for dead routes, links and assets
npm run lint         # 0 errors, 0 warnings
```

The unit suite covers the engine (CIDR containment and overlap, longest-prefix routing, `?`
wildcards, explicit-deny precedence, condition operators, stateful security groups), every
simulator's evaluation and migration, the twelve scenarios (including a solvable fixture per case),
the content schemas, the persistence boundary, the component primitives, the legal copy against
the code, the loading fallbacks of every route, and the landing page's console copy against the
registry it deliberately does not import. The browser suite covers navigation and responsive
layout, all six consoles, save/restore round-trips, scenario scoring, library filtering, the legal
pages and the announcement surface.

Three audits run against the production build rather than the source:

```bash
npm run a11y   # axe-core (WCAG 2.0/2.1 AA) + Chrome's accessibility tree, 15 routes
npm run perf   # load timings and hero frame rate at 1×/4×/6× CPU and slow 4G
npm run check:links
```

Current results: **15 routes, 0 axe violations, 0 structural problems, 24/24 tab stops with a
visible focus ring**; the hero holds 60 fps under a 6× CPU handicap and mounts no canvas under
reduced motion; Lighthouse reads 99 (desktop, poster path), 89 for a console route and 95 for a
service entry. The numbers, their conditions, and the two findings that are measurement artefacts

Full results, per-area counts and the accessibility checks are in
[`docs/TESTING.md`](docs/TESTING.md).

## 15. Security

- **No credentials and no network calls.** There is no backend, no API key and no request to any
  third party. A browser test asserts the absence of outbound requests.
- **Strict TypeScript** with typed ESLint; **no `dangerouslySetInnerHTML`, no `eval`**; text from
  storage is validated with zod before use; links use `rel="noreferrer noopener"`.
- **A Content Security Policy** ships in the CloudFront response-headers policy
  (`script-src 'self'`, `connect-src 'self'`, `frame-ancestors 'none'`), with the one documented
  exception: `style-src 'unsafe-inline'` for React's inline `style` attributes.
- **Dependency audit:** `npm audit` reports **0 vulnerabilities**.
- **No cookies, no analytics.** `scripts/audit.mjs` now fails on a `document.cookie` write or a
  known analytics SDK/telemetry call, and the browser suite asserts zero outbound requests — so
  the three flat statements on the privacy page are checked, not just written down.

Automated checks are not a proof of security. The audit output, the reasoning, and the known
limitations are documented in [`docs/SECURITY.md`](docs/SECURITY.md).

## 16. Deploying to AWS

The project ships the deployment, not a deployment. Nothing is provisioned automatically.

Before you publish, set your own origin in `public/robots.txt` and `public/sitemap.xml` (both
name `https://aws-cloud-playground.example.com` as a placeholder, and both are read by crawlers
that do not run JavaScript). Set `VITE_APP_URL` if you want the canonical and Open Graph URLs
pinned to the public origin rather than the one the page was served from. `node
scripts/deploy.mjs` warns when either file still holds the placeholder and fails with
`--require-origin`, which is what a CI job should pass.

```bash
npm run build
npm run check:links   # crawl the preview build: routes, links, assets
node scripts/deploy.mjs --bucket <BucketName> --distribution <DistributionId> --require-origin
```

`infra/cloudformation.yaml` creates a private S3 bucket (SSE, versioned, Block Public Access),
CloudFront with **Origin Access Control**, an SPA error-response rule (403/404 → `/index.html`
with 200), a response-headers policy (CSP, HSTS, `Permissions-Policy`, COOP/CORP), an optional ACM
certificate and optional CloudWatch alarms. No Amplify, no API Gateway, no Route 53.

Cache policy: hashed `/assets/*` for one year immutable; `index.html` no-cache; invalidate
`/index.html` and `/` on release. Full instructions, the exact IAM permission sets, monitoring and
rollback are in [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md).

## 17. Adding a module or a new simulator

1. Create `src/modules/labs/simulators/<id>/` with `state.ts`, `evaluate.ts`, `operations.ts`,
   `<Id>Workspace.tsx`, `index.ts` and `__tests__/`.
2. Add the id to `SimulatorId` (and its service to `AwsServiceId`) in `src/simulation/types.ts` —
   additive union members only.
3. Register it in `simulators/registry.ts`.
4. Add its `ServiceEntry` in `src/content/services/`.
5. Test `evaluate` and `migrate`, then confirm it appears in the lab index, the workspace and the
   scenario engine without touching any of them.

The contract — pure `evaluate`, serialisable state, non-throwing `migrate`, explained denials, and
no cross-simulator imports — is written down in
[`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md#3-the-simulator-contract).

## 18. Known limitations

- **Educational fidelity, not emulation.** No AWS API is called and no error string is reproduced;
  every message is authored copy describing the mechanism.
- **One account, one region at a time,** with a fixed seeded inventory; there is no multi-account
  or policy-simulation (`iam:SimulatePrincipalPolicy`) equivalent.
- **Pricing is approximate.** The cost metrics use a published us-east-1 price table stated in the
  code; they are for comparison, never for billing.
- **Deliberate simplifications** are listed per service in
  [`docs/AWS-ACCURACY.md`](docs/AWS-ACCURACY.md) §11 (for example: no VPC peering transit, no
  propagated VPN routes, no session policies produced by the UI).
- **The hero deck is GPU work.** It is capped at 1.75 dpr and a 4.2M pixel budget, and is replaced
  by the SVG poster where WebGL is unavailable or reduced motion is requested. Frame rate was
  measured on the development machine only.
- **Bundle size.** three.js is 524 kB raw (129 kB gzip) in its own lazy chunk; the first paint does
  not include it, but the hero does load it on capable devices.
- **Two placeholders belong to whoever deploys this.** `public/robots.txt` and
  `public/sitemap.xml` name `https://aws-cloud-playground.example.com`, and
  `APP.repositoryUrl` names `https://github.com/your-org/aws-cloud-playground` (the footer's
  source link and the legal pages' contact route). Both are documented in
  [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md#before-the-first-deploy-set-the-origin), and the deploy
  script refuses to publish the crawler files with `--require-origin`. The canonical link and
  `og:url` are *not* placeholders: they are written at runtime from `VITE_APP_URL` or the serving
  origin.
- **Prettier is configured but has never been run over the tree.** `npm run format` works; a
  repository-wide reformat would touch ~400 files, so the check is deliberately not part of
  `verify` (see [`docs/TESTING.md`](docs/TESTING.md) §3a).
- **Accessibility was verified by keyboard, by axe-core and through Chrome's accessibility tree.** It was not tested with a real screen reader; NVDA/JAWS/VoiceOver output has not been listened to.
- **Lighthouse reads 96 for accessibility on the landing page and 100 under reduced motion.** The
  four failing nodes are the Explore trace section caught mid-reveal by a scroll animation (text at
  ~0.3 opacity before it is scrolled into view). It is a measurement of an intentional animation,
  not a colour that is wrong when the content is on screen.
- **Nothing was deployed.** The CloudFormation stack was never created, so the CloudFront cache
  policy, response-headers policy and alarms are verified by inspection and by `--dry-run`, not
  against a live distribution.

## 19. Future extensions

- More simulators behind the same contract: Route 53 record sets and alias rules, CloudFront
  behaviours and cache policies, RDS multi-AZ failover, Lambda concurrency and event sources.
- A **timeline** for the engine: replay an operation log to show how a design degraded.
- **Import/export** of a workspace as a single JSON file, so a class or a team can share a broken
  environment.
- **Scenario authoring** in the UI, validated by the same zod schema the engine uses.
- **Optional** AWS-side comparison guide: what the same change would look like in the real console.

## 20. License and acknowledgements

Released under the **MIT License** — see [`LICENSE`](LICENSE).

Built as a study in two things that are easy to fake and hard to do: cloud behaviour that actually
evaluates, and an interface that does not look generated.

- Design direction, anti-slop review and component rules follow the **unslop** skill by Damir
  Sokolovsky ([@heydamir](https://github.com/heydamir/unslop), CC BY 4.0) and **Hallmark** by
  Nutlope (MIT), with additional guidance from Anthropic's `frontend-design`, Vercel's
  `web-design-guidelines` and `design-taste-frontend`.
- Motion follows the official **GSAP skills** (greensock/gsap-skills) and three.js skills by
  MengTo/Skills; the advisory agent skills live in `.agents/skills/` with their licences intact.
- Typefaces: **Newsreader** and **IBM Plex Sans / Mono**, both SIL Open Font License, self-hosted.
- React Bits and 21st.dev were studied for interaction patterns; **no source was copied** — see
  [`docs/COMPONENTS.md`](docs/COMPONENTS.md) for the attribution and licence notes.
- Everything the simulators teach was checked against the official AWS documentation; the pages
  used are cited in [`docs/AWS-ACCURACY.md`](docs/AWS-ACCURACY.md).

AWS and the names of its services are trademarks of Amazon.com, Inc. This project is an
independent educational simulation and is not affiliated with or endorsed by AWS.
