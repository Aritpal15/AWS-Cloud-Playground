# Architecture

AWS Cloud Playground is a frontend-only, statically hosted application. Everything —
navigation, simulation, evaluation, persistence, the WebGL atmosphere — runs in the browser.
There is no backend, no AWS credentials and no runtime API key anywhere in the codebase.

This document explains the module boundaries, the contracts that cross them, and how to add a
new AWS simulator without touching unrelated code.

## 1. Layering

```
                    ┌──────────────────────────────────────────┐
                    │  src/app  (shell, routing, providers)     │
                    └───────────────┬──────────────────────────┘
                                    │ may import anything below
        ┌───────────────────────────┼─────────────────────────────┐
        │                           │                             │
┌───────▼────────┐        ┌─────────▼─────────┐        ┌──────────▼────────┐
│ src/modules/*  │        │ src/components/*  │        │ src/design-system │
│ features       │        │ composed widgets  │        │ primitives+tokens │
└───────┬────────┘        └─────────┬─────────┘        └──────────┬────────┘
        │                           │                             │
        │        ┌──────────────────▼──────────────┐              │
        ├───────▶│ src/simulation (engine + types) │◀─────────────┘
        │        └──────────────────┬──────────────┘
        │                           │
┌───────▼────────┐        ┌─────────▼─────────┐        ┌──────────▼────────┐
│ src/motion     │        │ src/three         │        │ src/lib           │
│ GSAP + Lenis   │        │ WebGL scenes      │        │ pure utilities    │
└────────────────┘        └───────────────────┘        └───────────────────┘
                                    │
                          ┌─────────▼─────────┐
                          │ src/content       │
                          │ authored AWS data │
                          └───────────────────┘
```

### Allowed dependency directions

| Layer | May import | Must never import |
| --- | --- | --- |
| `src/app` | everything | — |
| `src/modules/*` | `@design`, `@simulation`, `@lib`, `@content`, `@components`, `@motion`, `@three` | another module's private files |
| `src/modules/simulators/<id>` | `@modules/simulators/shared`, `@simulation`, `@design`, `@lib` | any **other** simulator's folder |
| `src/components` | `@design`, `@lib`, `@motion` | `@modules`, `@app` |
| `src/design-system` | `@lib` | `@modules`, `@app`, `@components` |
| `src/simulation` | `@lib` | React, the DOM, `@modules` |
| `src/motion` | `@lib` | `@modules`, `@app` |
| `src/three` | `@lib`, `@motion` | `@modules`, `@app` |
| `src/lib` | nothing but `zod` | everything else |

`src/simulation` and `src/lib` are framework-free: they are pure TypeScript so they can be
unit-tested without a DOM and reused by the scenario engine and the workspace.

ESLint enforces the most dangerous of these rules (`no-restricted-imports` for simulator
cross-imports and for React inside `src/simulation`).

## 2. Directory map

```
src/
├─ app/
│  ├─ App.tsx                  route table + providers
│  ├─ routes.tsx               typed route definitions consumed by navigation
│  ├─ providers/               motion, workspace, instrumentation, error boundary
│  └─ layouts/                 RootLayout, LabLayout, SectionLayout
├─ design-system/
│  ├─ tokens.css               the only source of colour, space, type, motion
│  ├─ primitives/              Button, Field, Select, Panel, Dialog, Tabs, Tooltip,
│  │                           StatusDot, Keycap, Readout, DataTable, EmptyState,
│  │                           SegmentedControl, Switch, ProgressMeter, Callout, Toast
│  └─ index.ts                 the public surface of the design system
├─ components/
│  ├─ brand/                   wordmark, locally drawn AWS service marks
│  ├─ atmosphere/              cloud backdrop, altitude strip, grain/scrim layers
│  ├─ motion/                  React Bits / 21st.dev derived, customised:
│  │                           SplitHeading, MagneticAction, SpotlightSurface,
│  │                           RevealSequence, CursorHalo, CountUp, MarqueeStrip
│  └─ pattern/                 SectionHeader, FindingList, MetricRow, TraceViewer,
│                              OperationLog, ResourcePill, ProbeResult
├─ motion/
│  ├─ gsap.ts                  single registration point for GSAP + plugins
│  ├─ useGsapContext.ts        scoped, self-cleaning animation hook
│  ├─ useSmoothScroll.ts       Lenis + ScrollTrigger wiring, reduced-motion aware
│  ├─ useScrollProgress.ts     section progress for the altitude strip
│  └─ reducedMotion.ts         the single media-query source of truth
├─ three/
│  ├─ CloudDeck.tsx            lazy hero scene (volumetric cloud shelf + light shaft)
│  ├─ cloud-material.ts        fbm shader material
│  ├─ TopologyCanvas.tsx       VPC / ELB live topology renderer
│  └─ fallback.ts              static poster frame for reduced motion / no WebGL
├─ simulation/
│  ├─ types.ts                 SimulatorDefinition, Finding, TraceResult, ...
│  ├─ evaluate.ts              shared scoring + report helpers
│  ├─ net/                     ipv4, cidr, protocol matching, connectivity solver
│  ├─ iam/                     policy parser + evaluation engine
│  └─ __tests__/               engine-level unit tests
├─ modules/
│  ├─ explore/                 landing journey sections and content
│  ├─ labs/                    lab index, lab shell, simulator registry
│  │  └─ simulators/
│  │     ├─ shared/            SimulatorWorkbench, ResourceList, InspectorShell, forms
│  │     ├─ registry.ts        the only file that knows every simulator exists
│  │     ├─ s3/  ec2/  vpc/  iam/  elb/  security-groups/
│  ├─ services/                AWS service library (data + browse + detail)
│  ├─ scenarios/               scenario engine, authored scenarios, evaluation
│  └─ workspace/               persistence, saved configs, progress, preferences
├─ content/                    authored AWS educational content (typed, validated)
└─ lib/
   ├─ format.ts  ids.ts  storage.ts  validation.ts  dom.ts  useMediaQuery.ts
```

## 3. The simulator contract

A simulator is one folder plus one line in `registry.ts`. It exports a
`SimulatorDefinition<TState>` (see `src/simulation/types.ts`):

```ts
export const s3Simulator: SimulatorDefinition<S3State> = {
  id: 's3',
  serviceId: 's3',
  schemaVersion: 1,
  createState,
  migrate,
  evaluate,
  Workspace: lazy(() => import('./S3Workspace')),
  // ...meta: title, tagline, difficulty, capabilities, libraryServiceId
};
```

Rules:

1. **`evaluate` is pure.** No clocks, no randomness, no I/O. Same state → same report. The
   timestamp is stamped by the engine, not inside `evaluate`.
2. **State is serialisable.** Plain JSON only: no class instances, no functions, no `Date`.
3. **`migrate` never throws.** Untrusted data returns `null`, and the workspace offers a
   reset. This is the security boundary for locally persisted data.
4. **Configuration drives outcomes.** Every meaningful control must change the report — a
   finding appears, disappears, or a metric moves. Visual-only switches are not allowed.
5. **Denials are explained.** Anything that fails returns a `TraceResult` with numbered
   steps naming the component that made the decision.
6. **No cross-simulator imports.** Shared behaviour lives in
   `src/modules/labs/simulators/shared` or `src/simulation`.

### Adding a new simulator

1. Create `src/modules/labs/simulators/<id>/` with `state.ts`, `evaluate.ts`,
   `<Id>Workspace.tsx`, `index.ts`, `__tests__/`.
2. Add its id to `SimulatorId` and its AWS service id to `AwsServiceId` in
   `src/simulation/types.ts` (additive union members only — nothing else changes).
3. Register it in `registry.ts`.
4. Add a service-library entry in `src/content/services/`.
5. Write the unit tests for `evaluate` and `migrate`. The lab shell, workspace persistence,
   navigation, workspace saving and the scenario engine pick it up automatically.

Nothing else in the application needs to change.

## 4. Simulation engine responsibilities

- `simulation/net/` — IPv4 parsing, CIDR containment and overlap, protocol/port matching,
  route-table longest-prefix resolution, and the connectivity solver shared by the VPC and
  Security Groups simulators (and ELB health checks).
- `simulation/iam/` — an IAM policy document parser plus an evaluation engine implementing
  explicit-deny precedence, `NotAction`/`NotResource`, `*`/`?` wildcards, condition operators
  used in the library (`StringEquals`, `StringLike`, `Bool`, `IpAddress`, `ArnLike`,
  `DateLessThan`), and service-action matching.
- `simulation/evaluate.ts` — severity ordering, deduplication, scoring and the helpers that
  build `SimulationResult` objects consistently.
- Scenario engine (`modules/scenarios/engine`) — runs a scenario's checks against simulator
  state and produces step-level feedback. It composes simulator exports; it never duplicates
  their logic.

## 5. Persistence

`modules/workspace` owns all writes to storage. Keys are namespaced `acp:v1:*`. Every read
passes through a zod schema; a failed parse degrades to defaults instead of crashing. Data
stored is limited to what the user authored: saved simulations, bookmarks, progress and
preferences. No personal data is collected, and nothing is sent anywhere.

Storage order of preference: IndexedDB (`idb-keyval`) for saved simulations, `localStorage`
for small preference blobs. Both are wrapped by `src/lib/storage.ts` so the app still works
when storage is unavailable (private mode, quota exceeded) — it degrades to in-memory and
tells the user once.

## 6. Motion and 3D

- `motion/gsap.ts` is the only place GSAP plugins are registered.
- `motion/useGsapContext.ts` wraps `gsap.context()` so every animation is reverted on unmount.
  No `gsap.to()` call may be made outside a context or a `useGSAP` scope.
- Lenis is created once in `app/providers`, drives `ScrollTrigger.update` through
  `gsap.ticker`, and is destroyed on teardown. It is never enabled when
  `prefers-reduced-motion: reduce` matches.
- Three.js scenes are `React.lazy` chunks mounted with `IntersectionObserver`, capped at
  `dpr ≤ 1.75`, paused when the document is hidden or the canvas leaves the viewport, and
  replaced by `three/fallback.ts` when WebGL is unavailable or reduced motion is requested.

## 7. The loading surface

Every route is a lazy chunk, so the shell paints before the page's code exists. The loading
state is owned in two places and nowhere else:

| Layer | File | Owns |
| --- | --- | --- |
| Route boundary | `app/App.tsx` + `app/RouteSkeletons.tsx` | One `Suspense` per route, whose fallback is a page-shaped skeleton |
| Shapes | `design-system/skeletons/*` | Measured placeholders (`SkeletonShade`, `SkeletonRegion`, the page and workbench skeletons, `SkeletonSwap`) |

Three rules keep the surface honest:

1. **A placeholder is a shape, never content.** No headings, links, buttons or text inside a
   skeleton; the shapes are `aria-hidden`. Focus targets and landmarks must not exist for the
   length of a load, or the real page replaces something a screen reader has already read.
2. **One live region per swap.** `SkeletonRegion` is the only thing announced ("Loading the
   scenario ledger"), exactly once, and it unmounts with the skeleton.
3. **Reserve the height.** Each skeleton records the measurement it came from in its doc
   comment, so the real page does not move the viewport when it arrives. A skeleton that is the
   wrong size is worse than none.

`SkeletonSwap` is the ready-gated variant (skeleton → 220ms cross-fade → content, with a 320ms
floor so a fast load never flashes). It is the primitive to reach for when a page gains an
asynchronous data source; today the only asynchrony in the product is chunk loading, which
`Suspense` already owns, so route fallbacks are what is mounted.

## 8. Testing

| Layer | Tool | What it proves |
| --- | --- | --- |
| Simulation engine, simulators, scenario engine, storage | Vitest | Behavioural correctness of every rule |
| Primitives and simulator forms | Vitest + React Testing Library | Interaction, keyboard, ARIA, validation |
| Routes, navigation, simulator flows, persistence | Playwright | The real application in a real browser |
| Accessibility | `eslint-plugin-jsx-a11y`, RTL checks, Playwright keyboard walks | Keyboard reachability, names, focus, contrast |
| Visual | Playwright screenshots at 390/768/1440 | Layout integrity and the README screenshots |

`npm run verify` runs typecheck → lint → unit → static audit → build → e2e in that order.
`npm run check:links` crawls the built site and is run against the preview server as part of the
release checklist (it needs a browser, so it is not part of `verify`).

## 9. Deployment shape

`vite build` emits a fully static `dist/` with hashed assets. `infra/` contains the
CloudFormation template for S3 + CloudFront + OAC + ACM + optional CloudWatch, the cache and
security-header policy documents, and the invalidation script. The SPA relies on a
CloudFront custom error response (403/404 → `/index.html`, 200) instead of server routing.
See `docs/DEPLOYMENT.md`.
