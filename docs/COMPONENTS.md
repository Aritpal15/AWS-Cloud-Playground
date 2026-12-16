# Component inventory

The design system is the only source of interface components in AWS Cloud
Playground. `docs/DESIGN.md` owns the visual rules, `src/design-system/tokens.css`
owns every colour, space, type and motion value, and `src/design-system/index.ts`
is the single public surface. Nothing in the application imports a primitive from
its file path; everything comes from `@design`.

This document covers what exists, what it guarantees, where the ideas came from,
and what it deliberately does not do.

---

## 1. How the layer is built

```
src/design-system/
├─ tokens.css                  the Lead's file: colour, space, type, motion. Not edited here.
├─ primitives/
│  ├─ primitives.css           the component layer. Every value resolves from tokens.css.
│  ├─ primitives.css.d.ts      ambient declaration so the barrel can import the stylesheet.
│  ├─ internal.ts              useFieldIds — the one place aria-describedby is computed.
│  └─ <Component>.tsx          one file per primitive, explicit prop types
└─ index.ts                    imports primitives.css, then `export * from './primitives'`

src/components/brand/          Wordmark, ServiceMark, service labels and ids
src/components/atmosphere/     GrainLayer, StrataLayer, Scrim, AltitudeStrip, Vignette
```

Three rules hold across every file:

- **Class names are namespaced `acp-`** and live in `@layer components`, so a
  consumer's Tailwind utility (`className="p-6"`) still wins over the component's
  own padding. No component ships an inline style for anything a token covers.
- **State is expressed in data attributes**, not in class soup:
  `data-variant`, `data-size`, `data-tone`, `data-density`, `aria-selected`,
  `aria-checked`, `aria-invalid`. Reading the DOM tells you the state.
- **The barrel imports the stylesheet.** `import { Button } from '@design'`
  cannot produce an unstyled button.

### The public class contract

Some class names are part of the public surface because other layers legitimately
compose around them, chiefly anchors produced by the router that must look like a
primary action:

| Class / attribute | Guarantee |
| --- | --- |
| `.acp-btn` | the button box: height, padding, radius, type, transitions |
| `.acp-btn__label` | the flex row holding icon + label, so an anchor can build its own |
| `data-variant` | `primary` \| `secondary` \| `ghost` \| `danger` |
| `data-size` | `sm` (32px) \| `md` (40px) |
| `data-full` | full width |
| `data-disabled` | disabled appearance for a non-`<button>` element |

Prefer `<Button as="a" href="…">` over rebuilding this by hand.

---

## 2. Component inventory

Thirty primitives, plus six brand and atmosphere components.

### Actions

| Component | Notes |
| --- | --- |
| `Button` | `variant` primary/secondary/ghost/danger, `size` sm/md, `loading` (keeps the label, sets `aria-busy`, announces `loadingLabel`), `iconLeft`/`iconRight`, `fullWidth`, and `as="a"` for navigation. Primary is the off-white surface with dark text; it is the only filled neutral CTA. |
| `IconButton` | `label` is required and becomes `aria-label`; `icon`; optional `tooltip` that repeats the label and never replaces it. |
| `SegmentedControl` | Two to four exclusive view modes. Native radios underneath, so Left/Right arrows and one tab stop for the group come free. `role="radiogroup"`. |

### Forms

| Component | Notes |
| --- | --- |
| `Field` | Label above, control, hint, error below. Renders `role="alert"` on the error. |
| `useFieldIds` | The hook every control uses to build `controlId` / `hintId` / `errorId` / `describedBy` / `invalid`. Exported so a bespoke control wires ARIA the same way. |
| `TextInput` | Native input, `inputSize` sm/md, optional leading/trailing icon adornments. |
| `TextArea` | Native textarea, vertical resize, 96px minimum. |
| `NumberInput` | Native `type="number"` (so screen readers hear a spin button) plus explicit − / + step buttons marked `tabindex="-1"` — keyboard users use the arrow keys. `unit` renders a mono suffix. Controlled as a string; empty never silently becomes zero. |
| `Select` | Native `<select>`, restyled. Deliberately not a custom listbox: the platform picker, type-ahead and OS accessibility tree are worth more than the styling. |
| `Checkbox` | Native input, drawn box, `indeterminate` support through the DOM property. |
| `Radio`, `RadioGroup` | Real `fieldset`/`legend` group; native arrow-key navigation. |
| `Switch` | `button[role="switch"]` with `aria-checked`. The description renders *below* the button and is wired with `aria-describedby`, so the accessible name is the setting alone. Space and Enter both flip it. |

### Structure and typography

| Component | Notes |
| --- | --- |
| `Panel` | The one container. `tone` panel/raised/sunken/flat/plain, `padding` none→xl (0/12/16/20/24), `radius` md→2xl (8/10/12/16), `floating` for the single permitted shadow. Nested radii add up: outer radius minus the padding between them, never below 4px. |
| `SectionHeader` | `title`, `description`, `meta` (mono, right aligned), `actions`, `level` 1–4, `rule` hairline. Display face at 1–2, interface face at 3–4. |
| `Readout` | `label`, formatted `value`, optional `unit`, `delta` (`{ text, tone }`), `hint`, `size`. The figure is mono and tabular so a column lines up digit for digit. |
| `Keycap` / `KeycapGroup` | `<kbd>`, 20px tall, mono. |
| `AltitudeStrip` | Section 4 below. |

### Status and feedback

| Component | Notes |
| --- | --- |
| `Badge` | `severity` or `tone`, `variant` subtle/outline. Tone is `neutral` \| `info` \| `good` \| `allow` \| `warn` \| `deny`; `allow` and `good` render identically, and both exist because the network and IAM simulators speak in allow/deny rather than severity. Severity maps `critical`/`high` → deny, `medium` → warn, `low` → neutral, `info` → info, `good` → good. `severityTone()` is exported for consumers that need the mapping directly. |
| `StatusDot` | 8px mark for a live, allowed, degraded or denied state. Same `severity`/`tone` inputs as `Badge`. With `label` it is decorative and the text is read; with `srLabel` it is `role="img"`; with neither it is `aria-hidden`. Never colour alone. |
| `Callout` | `info` / `warning` / `deny` / `good`, optional `title` and one `action`. |
| `Toast` / `ToastRegion` | Presentational only; the app owns the queue. The region's `<ol aria-live="polite">` *is* the live region. Entrances use `@starting-style` transitions, not keyframes. |
| `ProgressMeter` | `label`, `value`, `max`, `valueLabel`, `hint`, `tone`, `size`. `role="progressbar"` with `aria-valuenow/min/max/valuetext`. Determinate only. |
| `Skeleton` / `SkeletonText` | The small static placeholder pair for inline use. No movement. The page-shaped loading system below is what every route uses. |
| `EmptyState` | `title`, `body` (the next step, always), `icon`, `actions`. |

### Loading surfaces

`src/design-system/skeletons/` — the route-level loading system. Every shape is token-driven,
measured from the screen it stands in for (the measurement is in each component's doc comment),
and composed by `src/app/RouteSkeletons.tsx` into one fallback per route.

| Component | Notes |
| --- | --- |
| `SkeletonShade` | The primitive. `variant` structural/line, `density` base/quiet, `width`, `height`, `radius`, `aspect`. Geometry reaches `skeletons.css` as custom properties; the shape is `aria-hidden` and carries no meaning. Its one movement is a low-opacity band of cloud-light drifting diagonally (2600ms, `transform` + `opacity` on a pseudo-element, removed — not shortened — under reduced motion). |
| `SkeletonRegion` | The only live region in the loading surface: `role="status"`, `aria-busy="true"`, one visually hidden label. Nested once per swap, so a screen reader hears one "Loading …" rather than one per shape group. |
| `SkeletonSwap` | Ready-gated cross-fade for content that arrives after mount: skeleton → 220ms fade → content, a 320ms floor counted from mount so a fast load never flashes, veiled content `inert`, and a plain wrapper under reduced motion. |
| `PageHeaderSkeleton` | Eyebrow, display heading and lede at the measured heights of the library, scenario and workspace headers (264px, against 265px measured). |
| `ServiceListSkeleton`, `ServiceRowSkeleton`, `ServiceDetailSkeleton` | The library: search row, category index and entries at 88px/72px per row; and one entry's breadcrumb, identity block, sticky sub-nav and reading column. |
| `ScenarioLedgerSkeleton` | The ledger: area/difficulty selects, column rule, five cases reserved at 160px each. |
| `WorkspaceSkeleton` | My Workspace: header, counts row, and the five persisted sections in their `1.55fr / 1fr` split. |
| `LabWorkspaceSkeleton`, `ConsoleHeaderSkeleton`, `ResourceRailSkeleton`, `InspectorSkeleton`, `TopologySkeleton`, `MetricStripSkeleton` | A console: the same three-zone grid `SimulatorWorkbench` uses, named with the same landmarks (`Resources`, `Canvas`, `Evaluation`), in both the split and the sub-768px stacked layout. |
| `ExploreJourneySkeleton` | The hero band (eyebrow, two display lines, lede, actions, standing note, foot) and the editorial premise. |
| `NavigationSkeleton` | The top bar's own shape — wordmark, account readout, five sections, action — for a shell-level loading state. The shell's top bar is eager, so it is not mounted today. |

### Data

| Component | Notes |
| --- | --- |
| `DataTable` | Generic over the row. Dense by default, zebra-free, sticky header, hairline rows, `caption` required and used as the accessible name. A column is sortable only when it supplies `sortValue`; the header is then a button and the `<th>` carries `aria-sort`. Empty state keeps the header so the shape of the list stays legible. `rowActions`, `selectedKey`, `numeric` columns in tabular mono. |
| `CopyableValue` | Mono value plus a copy button using `copyText` from `@lib/dom`. Success is confirmed twice: an inline tick and a polite announcement. |
| `ScrollArea` | Focusable, named `region` so a pane with no focusable children can still be scrolled by keyboard. |
| `SplitPane` | Two panes and a real window splitter: `role="separator"`, `aria-orientation`, `aria-valuenow/min/max/valuetext`, Arrow keys, Home/End, pointer drag with capture. Used by the lab shell. |

### Overlays and disclosure

| Component | Notes |
| --- | --- |
| `Tooltip` | Portal-free, opens after a delay on hover and immediately on focus, Escape dismisses it from a document listener, and it opens instantly while its group is "warm" (700ms after the last dismissal). |
| `Dialog` | Portalled, custom (not `<dialog>`), `aria-modal`, `aria-labelledby`/`aria-describedby`, `trapFocus` from `@lib/dom`, Escape and click-away (both through document listeners, not a handler on the scrim), body scroll lock, focus restored to the opener. Focuses the panel itself on open so the title is read before the close button. `dismissible={false}` holds it open during a destructive request. |
| `Tabs` | Controlled. `role="tablist"`/`tab`/`tabpanel`, roving tabindex, selection follows focus on Arrow/Home/End, panel labelled by its tab. |
| `Accordion` | `aria-expanded` + `aria-controls` + labelled region. Height is never animated. |

---

## 3. Brand

`src/components/brand/`

| Export | Notes |
| --- | --- |
| `Wordmark` | The product name in Newsreader, one colour, size sm/md/lg, optional `href`, optional `short`. No gradient, no sparkle tile, no icon lock-up: a wordmark that is only type. |
| `ServiceMark` | `{ serviceId, size }` → a flat, single-colour, original geometric glyph on a 16px grid, 1.5px stroke, inherits `currentColor`. All 18 members of the `AwsServiceId` union are drawn. `title` promotes it to `role="img"`; without a title it is decorative, which is correct when a visible label already names the service. |
| `SERVICE_MARK_LABELS`, `SERVICE_MARK_IDS` | Display names, and the list of ids that actually have a drawing. |

The marks are **original**, not AWS's icons and not derived from them. Each is an
abstract idea for the service, chosen so it is legible at 16px and unmistakably
not a trademark:

| Service | Glyph |
| --- | --- |
| S3 | bucket rim, two tapering sides, one stratum |
| EC2 | a block with a block inside it |
| VPC | three nodes joined in a mesh |
| IAM | key ring, stem, two teeth |
| ELB | one source fanning to three targets |
| Security groups | shield with two mortar courses |
| CloudFront | edge rhombus with a cache dot |
| Route 53 | a curved route between two endpoints |
| Lambda | the up stroke and the leg |
| RDS | database cylinder |
| DynamoDB | a table grid |
| CloudWatch | a dial with a needle |
| ACM | certificate badge with a check |
| KMS | padlock |
| SQS | messages waiting in line |
| SNS | a source with two outgoing waves |
| ECS | four scheduled tasks |
| EKS | a control ring with nodes on it |

Because these are hand-drawn SVG paths, they are the single documented exception
to the "icons come from an icon library" rule: an AWS service identity cannot be
expressed with `lucide-react` and the brief requires custom marks. Every other
icon in the system is a `lucide-react` glyph at one size (16px) and one stroke
(1.5).

---

## 4. Atmosphere

`src/components/atmosphere/` — imported through their own barrel, which also
imports `atmosphere.css`.

| Export | Notes |
| --- | --- |
| `AltitudeStrip` | The signature detail. A hairline instrument rule carrying region, altitude and pressure in tabular mono — `us-east-1 · alt 1,240 m · qnh 1013` — with an optional right-aligned `tail` reading and an optional scroll-progress needle. Numbers go through `formatAltitude`/`formatCount`, never inline. |
| `StrataLayer` | Layered CSS cloud strata: six hand-placed neutral bands, each one neutral tone fading to transparent. No hue gradient, no randomness (a random deck re-rolls on mount and stops being a place). `intensity` or a caller-supplied `bands` array. |
| `GrainLayer` | A 160px tileable neutral grain generated once by an inline SVG turbulence filter, tiled as a background image. Costs one small raster, no runtime work, no animation. |
| `Scrim` | One neutral value fading to transparent, in five directions and two strengths, to guarantee contrast over the cloud deck. No blur, no backdrop filter. |
| `Vignette` | Neutral radial edge falloff, soft or strong. |

None of the five animates. Cloud drift lives in the WebGL scene
(`src/three/CloudDeck`), which this layer does not own, and `StrataLayer` is the
reduced-motion substitute for it.

The middle-dot separator in `AltitudeStrip` is the one place in the product where
a `·`-joined meta string is allowed: `docs/DESIGN.md` names that exact format as
the product's signature, and a binding contract beats a general style rule.

---

## 5. Research: React Bits and 21st.dev

The brief requires both ecosystems to be inspected. I fetched and read the
catalogue pages listed below. Neither library's source was copied: React Bits
serves component source only behind an interactive code tab, and 21st.dev's terms
forbid scraping its marketplace and reusing its content to train models, so
**every component here is a clean-room re-implementation from the published
description of the pattern**, written against our own tokens, our own animation
budget and our own accessibility rules.

### React Bits — https://reactbits.dev/

Licence: **MIT + Commons Clause v1.0** (`https://github.com/DavidHDev/react-bits/blob/main/LICENSE.md`,
read in full). The MIT grant covers use "as part of an application, website, or
product", including commercially; the Commons Clause forbids selling,
sublicensing or redistributing the components themselves, alone or bundled or
ported. Notification of the copyright notice is required for copies of
substantial portions of the software — **we copied no source, so no notice is
carried**, and the position is recorded here instead. Pages inspected:
`/`, `/c/text-animations`, `/c/components`, `/c/micro`, `/text-animations/count-up`,
`/components/spotlight-card`, `/micro/warm-tooltip`, plus the repository README.

| React Bits item | Status | What informed us | What we built |
| --- | --- | --- | --- |
| [Warm Tooltip](https://reactbits.dev/micro/warm-tooltip) — "the first label waits, then its siblings open instantly while warm" | Inspiration only, no source read. Licence permits copying; the source is not publicly visible without the interactive code tab, so nothing was copied. | The warm-group rule: a delay to prevent accidental activation, then instant opens for neighbouring tooltips until the group goes cold. | `Tooltip` with a 400ms open delay on hover, immediate open on keyboard focus, and a module-level `lastDismissedAt` that makes siblings open instantly for 700ms. |
| [Count Up](https://reactbits.dev/text-animations/count-up) | Inspiration only, no source read. | The idea of a figure that changes rather than jumps. | Rejected for v1, see the limitations in section 7. `Readout` renders a formatted static figure; a tween belongs to the motion layer, which I do not own. |
| [Spotlight Card](https://reactbits.dev/components/spotlight-card) — "a soft spotlight that follows the pointer, catches its edge" | Inspiration only, no source read. | That a surface can acknowledge the pointer without a glow. | Rejected: a pointer-tracking spotlight is a hue wash behind content, and `docs/DESIGN.md` rules out colour washes and glowing cards. `Panel` acknowledges the surface step and the hairline instead. |
| [Pill Nav](https://reactbits.dev/c/components), [Chroma Grid](https://reactbits.dev/components/chroma-grid), [Magic Bento](https://reactbits.dev/components/magic-bento), [Counter](https://reactbits.dev/components/counter) | Catalogue reviewed, not used. | — | Not applicable to a dense simulation product. |
| [Split Text](https://reactbits.dev/c/text-animations) / Blur Text / Shuffle | Reviewed, not used here. | — | Text reveals belong to `src/components/motion` (`SplitHeading`), which the motion editor owns. |

### 21st.dev — https://21st.dev/

Licence: **marketplace terms, not an open-source licence we can rely on.** The
Terms of Service (`https://21st.dev/terms`, read in full, last updated
2026-07-20) state that the code, content and media on the marketplace are the
property of their respective authors and 21st Labs Inc.; that scraping or
automated collection is prohibited without written consent; that using the
content to train AI models is prohibited without written consent; that
redistributing or reusing media assets and metadata is prohibited; and that
copying components to another medium requires a visible link back to the original
component page. **Therefore no 21st.dev code was fetched, read or adapted.**
Items below are recorded as visual and structural reference only, cited with a
link so the requirement to attribute is honoured. Pages inspected: `/`,
`/community/components`, `/community/components/s/table`,
`/community/components/s/block`.

| 21st.dev item | Status | What informed us |
| --- | --- | --- |
| [Aurora Background](https://21st.dev/@manuarora700/components/aurora-background) | Reference only. Not copied, not adapted. | Confirmed the atmosphere direction we had already set from `docs/DESIGN.md`: layered horizontal strata, no hue gradient, no particles. `StrataLayer` is our own neutral implementation. |
| [Spotlight Card](https://21st.dev/@easemize/components/spotlight-card) | Reference only. | Same conclusion as the React Bits spotlight: the cursor-following light is a colour wash and is out of contract for this product. |
| [Animated hero](https://21st.dev/@tommyjepsen/components/animated-hero), [Scroll media expansion hero](https://21st.dev/@arunachalam/components/scroll-expansion-hero) | Reference only. | Confirmed that a hero should carry one rendered object rather than a grid of effects. The hero itself belongs to `src/modules/explore`, not to this package. |
| Table, empty-state, badge and toast categories (`/community/components/s/table` etc.) | Catalogue reviewed for conventions. | Confirmed the dense-table conventions we already follow: no zebra, sticky header, quiet hairlines, row actions right aligned. |
| Marquee, shader and gradient categories | Reviewed, deliberately unused. | A marquee is banned by the one-per-page rule and the product has no use for it; shaders belong to `src/three`. |

### Libraries not added

No npm package was added. `framer-motion`, `motion`, Radix and every other
animation or primitive dependency is absent by design: the system animates with
CSS transitions and `@starting-style`, and the two intentional loops (cloud drift,
topology pulse) live in `src/three`. `lucide-react`, `clsx` and the `@fontsource`
packages were already in `package.json`.

---

## 6. Accessibility contract

Every interactive primitive:

- is reachable and operable by keyboard, in a sensible order;
- shows a 2px `--focus-ring` outline at 2px offset, and re-declares it locally so
  the outline keeps the component's own radius instead of the 4px fallback in
  `tokens.css`;
- gates hover styling behind `@media (hover: hover) and (pointer: fine)`, so a
  touch tap does not leave a stuck hover state;
- has an accessible name — for icon-only controls it is required (`label`), not
  optional;
- respects `prefers-reduced-motion`, on top of the global duration collapse in
  `tokens.css`: press scales are removed, the spinner stops rotating, tooltips and
  toasts stop translating.

Specifics worth remembering: `DataTable` demands a `caption`; `ScrollArea` demands
a `label`; `SegmentedControl` demands a `name` and a group `label`; `SplitPane`
demands a divider `label`; `Toast` is always dismissible.

Four `eslint-disable` comments exist in the whole layer, each with its reason
inline: two on the `SplitPane` divider (a focusable `separator` is a window
splitter, which the linter classifies as non-interactive), one on `ScrollArea`'s
`tabIndex`, and one on `Tooltip`'s wrapper. The tooltip wrapper and the dialog
scrim do not carry interaction roles by design — the trigger keeps its own role
and name, and the scrim's dismissal is a document listener rather than a handler
on a presentational element.

---

## 7. Verification

Run at the end of this build, in this order, on this machine:

| Check | Command | Result |
| --- | --- | --- |
| Type check, whole app | `npx tsc -p tsconfig.app.json --noEmit` | No errors in `src/design-system`, `src/components/brand` or `src/components/atmosphere`. The remaining errors are in files other agents are still writing (`src/app`, `src/modules/labs/simulators/*`, `src/three`, and their tests) and are reported to the Lead rather than fixed here. |
| Lint | `npx eslint src/design-system src/components/brand src/components/atmosphere` | exit 0 — 0 errors, 0 warnings |
| Unit tests | `npx vitest run tests/unit/design-system` | 6 files, 20 tests, all passing |
| Token audit | `grep` for hex literals and for `transition: all` across the layer | none |
| Grid audit | every `Npx` in the layer, modulo 4 | only `1px` (hairlines), `1.5px` (icon stroke) and `2px` (focus outline, optical nudges inside a control) |

`tests/unit/design-system/` covers the behaviour that is easy to regress and hard
to see: `dialog.test.tsx` (focus moves in, Escape closes and restores focus, Tab
stays inside, `dismissible={false}` holds), `tabs.test.tsx` (one tab stop, arrow
wrap-around, Home/End, panel labelling), `field.test.tsx` (`aria-invalid` and
`aria-describedby` for hint-only and hint-plus-error), `switch.test.tsx`
(`aria-checked`, Space and Enter, accessible description kept out of the name),
`data-table.test.tsx` (named table, empty state, sort through column props and
`aria-sort`), and `primitives.render.test.tsx` (every primitive and atmosphere
layer mounts; all 18 service marks draw; the split divider resizes by keyboard;
the number input steps).

The Dialog test installs an `offsetParent` stub on `HTMLElement.prototype`,
because jsdom has no layout and `trapFocus` skips elements it thinks are hidden.
Without the stub the trap would pass for the wrong reason.

The loading surface is covered by `tests/unit/app/route-skeletons.test.tsx`: each of
the nine route fallbacks announces exactly one status with a page-specific label,
renders no heading, link, button or form field, and reserves height with
`aria-hidden` shapes that use only the two ink densities. The current
whole-application numbers — typecheck, lint, unit, build, browser — are recorded in
`docs/TESTING.md`; the table above is the record of the component layer at the time
it was signed off.

---

## 8. Known limitations

1. **No count-up animation.** `Readout` renders a static figure. A tween is motion
   and belongs in `src/motion`, which I do not own; wiring `data-value` to a GSAP
   counter there would be the right place for it.
2. **`Dialog` has no enter/exit transition.** It appears and disappears. A fade
   would be easy to add, but the panel is portalled at `z-index: 100` and an exit
   transition needs an unmount delay, which is a state machine I did not want to
   guess at while the app shell is being written.
3. **`Tabs` does not scroll the active tab into view** when the strip overflows;
   the strip scrolls horizontally but a far-off tab needs a manual scroll. The
   strip hides its scrollbar, which also hides that it can scroll.
4. **`DataTable` sorting is internal.** It has `defaultSort` but no controlled
   `sort`/`onSortChange`, so a page that needs to reflect the sort in the URL
   cannot yet. Add it when the first page needs it rather than guessing.
5. **`SplitPane` sizes are percents only** and are not persisted; the lab shell
   will lose a dragged divider position on remount.
6. **Service marks are drawn for 16px.** At 40px they are clean; below 16px the
   four-square ECS glyph and the DynamoDB grid start to blur into each other.
7. **`NumberInput` inherits browser number semantics**, so a locale that expects
   a comma decimal separator will still be given a `.`-parsed value in some
   engines. Our numeric fields are integers (ports, TTLs, counts), so this has not
   bitten; it would if a decimal field were added.
8. **The component layer was built before there was a browser.** The note that stood here —
   "not visually verified" — is now out of date: the whole app has since been rendered,
   screenshotted and checked at 390/768/1440, and the layer's own defects (unstyled native
   controls from the cascade-layer inversion, the rail overlap, the truncated resource names)
   were found that way. See `docs/TESTING.md` §4 for the table.
9. **`GrainLayer` and `StrataLayer` cost paint, not layout.** Both are static, but
   `StrataLayer` paints six full-width gradients and `GrainLayer` tiles a 160px
   raster with `mix-blend-mode: overlay`. On a long page that is real compositor
   work; if profiling shows it, drop `GrainLayer` to `blend="normal"` or remove
   it from below-the-fold sections.

