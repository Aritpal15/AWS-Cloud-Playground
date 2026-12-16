# Hero cloud deck — preview & performance notes

Everything here is design/review tooling. None of it is imported by the
application, and `src/three/index.ts` does not re-export any of it.

## 1. Look at the real shader

```
npx vite            # from the repo root
open http://localhost:4321/src/three/preview/cloud-preview.html
```

`cloud-preview.html` + `cloud-preview.ts` mount `cloud-material.ts` in a bare
renderer with the same lifecycle rules as `CloudDeck` (one context, one RAF, dpr
capped, disposed on `pagehide`). Keys: `←/→` scroll progress, `↑/↓` coverage,
`f` freeze the drift. Query string: `?progress=0.2&density=0.55&still=1`.

## 2. The still in `docs/screenshots/wip-cloud-deck.png`

**It is a CPU port, not a WebGL capture.** No browser could be launched in the
build environment that produced it (Playwright and the installed Chrome both fail
with `spawn EPERM` under the sandbox), so a real capture was impossible.

`cloud-frame.py` re-implements `CLOUD_FRAGMENT_SHADER` operation by operation —
same `hash21`, same `valueNoise`, same 3- and 2-octave `fbm`, same five strata,
same shaft, haze, vignette and dither, same linear→sRGB encode that
`#include <colorspace_fragment>` performs — and writes the result with Pillow.
It reads the palette out of `palette.ts` at run time, so the still cannot drift
from the tokens.

What that proves: the maths is finite and in range (`min = [0 2 6]`,
`max ≈ [139 150 158]` — inside the storm ramp, no clipped highlight), the
composition reads, and the palette stays slate. What it does **not** prove: that
the GLSL compiles, what the GPU blend looks like, or the frame rate.

```
python src/three/preview/cloud-frame.py            # 1600×900, ~20 s on one core
python src/three/preview/cloud-frame.py --width 2400 --height 1350 --progress 0.4
```

## 3. Performance note (what was measured, and what was not)

Measured:

- **Per-pixel work**: 5 strata × (2 + 2 + 3) octaves = **15 `valueNoise`
  evaluations**, each 4 `hash21` calls ⇒ ~60 hashes ≈ 450–600 ALU ops per pixel.
  That number is a property of the shader source and is exact.
- **Draw calls**: 1 program, 1 quad, 2 triangles, 0 textures, 0 render targets,
  0 lights, 0 shadow passes. Exact, and visible in the preview HUD
  (`renderer.info.render.calls`).
- **Per-frame allocations**: none — every uniform is mutated in place; the only
  per-frame object is the RAF callback.
- **CPU port**: 21.6M noise evaluations per 1600×900 frame took 20.4 s on one CPU
  core. Useful only as a sanity check on the per-pixel count, not as a frame
  budget.
- **Tests**: 59 passing; they cover the shader's uniform contract, the reduced
  motion gating, the dpr cap (including that a 3840×2160 surface is cut to fit a
  4.2M device-pixel budget), and context teardown.

**Not measured**: frames per second on real hardware, GPU time, mobile GPU
behaviour, or whether the deck holds 60 fps on an average laptop. There is no
browser here, so the ≥50 fps target in the brief is **unverified**. The levers
are in place and are the ones that matter — one draw call, a fixed 15-noise
budget, a 1.75× dpr ceiling plus a 4.2M device-pixel budget, RAF cancelled when
out of view or when the tab is hidden — but the number has to be taken on a
device.

If the deck does miss its budget on a target device, the cheapest cut is the
`cover` field (one `fbm` of three octaves per stratum, ~30% of the cost): the
shelves lose their broken cover and go back to being continuous.

## 4. Verifying teardown by hand

Automated: `tests/unit/motion/teardown.test.tsx` mounts a component that creates
a tween *and* a ScrollTrigger inside `useGsapContext`, unmounts it, and asserts
(a) `ScrollTrigger.getAll()` is back to its previous length, (b) the element's
inline `transform` is gone, (c) a mid-session flip of
`prefers-reduced-motion` tears the context down. That is the whole leak class for
the GSAP side.

Manual, for the WebGL side (once a browser is available):

1. Open the preview with DevTools → Memory, take a heap snapshot, navigate away
   and back 10 times, snapshot again: the WebGL context count must not grow
   (`chrome://gpu` → "Contexts" shows one live context).
2. In the Console, `document.querySelectorAll('canvas').length` on the landing
   page must be 1 after the hero mounts and stay 1 across scroll passes.
3. Scroll the hero out of view: no RAFs run — confirm with the Performance panel
   (the frame track goes idle).
4. Switch tabs and back: the deck must not jump forward in time (the shader
   clamps `delta` to 1/15 s).
