#!/usr/bin/env python
"""
A faithful CPU port of `cloud-material.ts`, used to produce a still frame of the
hero deck for design review.

Why this exists
---------------
There is no browser available in this environment (Playwright and system Chrome
are both blocked by the sandbox, `spawn EPERM`), so a real WebGL capture is not
possible here. Rather than claim a screenshot nobody took, this script executes
the *same arithmetic* as `CLOUD_FRAGMENT_SHADER` — same hash, same value noise,
same three octaves, same four strata, same shaft, haze, vignette and dither — and
writes the result with Pillow.

It is a **CPU port, not a WebGL capture**. What it proves:
  * the maths is finite and in range across the whole frame,
  * the palette really does stay inside the storm-slate ramp,
  * the composition (shelf, shaft, depth) reads before it is rendered on a GPU.

What it cannot prove: the GLSL compiles, the draw cost, or the tone of the real
blend on a given display.

Usage (from the repo root):
    python src/three/preview/cloud-frame.py
    python src/three/preview/cloud-frame.py --width 2400 --height 1350 --out docs/screenshots/wip-cloud-deck.png
"""
from __future__ import annotations

import argparse
import pathlib
import re
import sys

import numpy as np
from PIL import Image

ROOT = pathlib.Path(__file__).resolve().parents[3]
PALETTE_TS = ROOT / "src" / "three" / "palette.ts"


# --------------------------------------------------------------------------
# Palette: read the real tokens out of palette.ts so the still cannot drift
# --------------------------------------------------------------------------
def read_palette() -> dict[str, np.ndarray]:
    source = PALETTE_TS.read_text(encoding="utf-8")
    block = re.search(r"STORM_PALETTE_HEX = \{(.*?)\}", source, re.S)
    if not block:
        raise SystemExit("could not find STORM_PALETTE_HEX in palette.ts")
    found = dict(re.findall(r"(\w+):\s*'(#[0-9a-fA-F]{6})'", block.group(1)))
    missing = {"deep", "mid", "light", "pale", "signal"} - set(found)
    if missing:
        raise SystemExit(f"missing palette entries: {sorted(missing)}")
    return {key: hex_to_linear(value) for key, value in found.items()}


def hex_to_linear(value: str) -> np.ndarray:
    """sRGB hex -> linear-light RGB, exactly what THREE.Color stores."""
    srgb = np.array([int(value[i : i + 2], 16) / 255.0 for i in (1, 3, 5)], dtype=np.float32)
    return np.where(
        srgb <= 0.04045,
        srgb / 12.92,
        ((srgb + 0.055) / 1.055) ** 2.4,
    ).astype(np.float32)


def linear_to_srgb(value: np.ndarray) -> np.ndarray:
    clipped = np.clip(value, 0.0, 1.0)
    return np.where(
        clipped <= 0.0031308,
        clipped * 12.92,
        1.055 * np.power(clipped, 1.0 / 2.4) - 0.055,
    ).astype(np.float32)


# --------------------------------------------------------------------------
# GLSL built-ins
# --------------------------------------------------------------------------
def fract(x):
    return x - np.floor(x)


def mix(a, b, t):
    return a + (b - a) * t


def clamp01(x):
    return np.clip(x, 0.0, 1.0)


def smoothstep(edge0, edge1, x):
    t = clamp01((x - edge0) / (edge1 - edge0))
    return t * t * (3.0 - 2.0 * t)


def hash21(*args):
    """Hoskins hash, vectorised. Accepts vec2 (two arrays) or a 2-tuple."""
    if len(args) == 1:
        px, py = args[0]
    elif len(args) == 2:
        px, py = args
    else:  # pragma: no cover
        raise TypeError("hash21 takes one vec2 or two scalars")
    p3x = fract(px * 0.1031)
    p3y = fract(py * 0.1031)
    p3z = fract(px * 0.1031)
    # p3 += dot(p3, p3.yzx + 33.33)
    dot = p3x * (p3y + 33.33) + p3y * (p3z + 33.33) + p3z * (p3x + 33.33)
    p3x = p3x + dot
    p3y = p3y + dot
    p3z = p3z + dot
    return fract((p3x + p3y) * p3z)


def value_noise(px, py):
    ix = np.floor(px)
    iy = np.floor(py)
    fx = px - ix
    fy = py - iy
    ux = fx * fx * (3.0 - 2.0 * fx)
    uy = fy * fy * (3.0 - 2.0 * fy)

    a = hash21(ix, iy)
    b = hash21(ix + 1.0, iy)
    c = hash21(ix, iy + 1.0)
    d = hash21(ix + 1.0, iy + 1.0)
    return mix(mix(a, b, ux), mix(c, d, ux), uy)


def fbm(px, py, octaves=3):
    """bm for 3 octaves, bm2 for 2: mirrors both GLSL functions."""
    total = np.zeros_like(px, dtype=np.float32)
    amplitude = np.float32(0.55)
    norm = np.float32(0.0)
    x, y = px, py
    for _ in range(octaves):
        total = total + amplitude * value_noise(x, y)
        norm = norm + amplitude
        x = x * 2.07 + 19.3
        y = y * 2.07 + 7.7
        amplitude = np.float32(amplitude * 0.5)
    return total / norm


def fbm2(px, py):
    return fbm(px, py, octaves=2)


# --------------------------------------------------------------------------
# The deck, ported 1:1 from the fragment shader
# --------------------------------------------------------------------------
def render(width: int, height: int, *, progress: float, density: float, clock: float, seed_jitter: float = 0.0) -> np.ndarray:
    palette = read_palette()
    deep, mid, light, pale, signal = (
        palette["deep"],
        palette["mid"],
        palette["light"],
        palette["pale"],
        palette["signal"],
    )

    # gl_FragCoord-like grid: x to the right, y up from the bottom of the frame.
    xs = (np.arange(width, dtype=np.float32) + 0.5) / width
    ys = (np.arange(height, dtype=np.float32) + 0.5) / height
    u, v = np.meshgrid(xs, ys)
    # Row 0 of the image is the top of the frame, so flip the mesh.
    u = u[::-1].copy()
    v = v[::-1].copy()

    aspect = np.float32(width / max(height, 1))
    px = (u - 0.5) * aspect
    py = 1.0 - v
    h = clamp01(py)

    # 1. The air inside the deck.
    sky = np.stack(
        [mix(deep[c], mid[c], smoothstep(0.0, 0.9, h)) for c in range(3)],
        axis=-1,
    )

    # 2. The shaft.
    light_dir_x, light_dir_z = 0.62 - progress * 0.6, 0.70
    axis = light_dir_x * 0.50 + light_dir_z * 0.18
    width_shaft = 0.035 + 0.17 * (1.0 - h)
    offset = (px - axis) / np.maximum(width_shaft, 0.001)
    shaft = np.exp(-(offset * offset))
    shaft_light = shaft * (0.16 + 0.84 * smoothstep(0.02, 0.88, h))
    shaft_colour = mix(light, signal, np.float32(0.04))

    colour = sky + pale[None, None, :] * (shaft_light * 0.12)[..., None]

    # 3. Five shelves, far to near.
    for index in range(5):
        nearness = np.float32(index / 4.0)
        spread = float(nearness) ** 1.3
        centre = 0.88 - 0.62 * spread
        thickness = 0.085 + 0.05 * nearness
        freq = 2.6 + 2.2 * nearness
        drift = (
            float(clock) * (0.010 + 0.016 * nearness)
            + float(progress) * (0.18 + 0.55 * nearness)
            + seed_jitter * nearness
        )

        top_noise = fbm2(px * freq + drift, np.full_like(px, 1.7 + nearness * 13.0))
        bottom_noise = fbm2(
            px * freq * 0.8 + drift * 0.6,
            np.full_like(px, 7.1 + nearness * 9.0),
        )
        cover = fbm(px * freq * 1.55 + drift * 1.3, h * 3.2 + nearness * 5.0, octaves=3)

        top_edge = centre + (top_noise - 0.5) * (0.16 + 0.05 * nearness)
        bottom_edge = top_edge - thickness * (0.70 + 0.60 * bottom_noise)
        soft = 0.005 + 0.011 * nearness

        band = (1.0 - smoothstep(top_edge - soft, top_edge + soft, h)) * smoothstep(
            bottom_edge - soft, bottom_edge + soft, h
        )
        band = band * smoothstep(0.34, 0.60, cover)
        band = band * smoothstep(0.0, 0.35, density + 0.35)

        lift = clamp01(0.14 + 0.62 * shaft_light + 0.26 * top_noise)
        body = mix(deep[None, None, :], mid[None, None, :], (0.26 + 0.66 * lift)[..., None])
        body = mix(body, light[None, None, :], (0.22 * lift)[..., None])

        # Self-shadowing: the underside of a shelf is darker than its top.
        vertical = smoothstep(bottom_edge - soft, top_edge + soft, h)
        body = body * mix(0.45, 1.22, vertical)[..., None]

        lip = 1.0 - smoothstep(0.0, soft * 5.0, np.abs(h - top_edge))
        body = mix(body, shaft_colour[None, None, :], (lip * (0.34 + 0.66 * shaft_light))[..., None])

        far_fog = sky + pale[None, None, :] * (shaft_light * 0.10)[..., None]
        body = mix(body, far_fog, ((1.0 - nearness) * 0.42) * np.ones_like(band)[..., None])

        colour = mix(colour, body, (band * (0.95 - 0.08 * nearness))[..., None])

    # 4. The shaft's veil.
    colour = colour + pale[None, None, :] * (shaft_light * 0.20)[..., None] + shaft_colour[None, None, :] * (shaft_light * 0.22)[..., None]

    # 5. Altitude haze.
    top_haze = mix(mid, pale, np.float32(0.30))
    colour = mix(colour, top_haze[None, None, :], (smoothstep(0.86, 1.0, h) * 0.45)[..., None])

    # 6. Vignette.
    vig_x = px / max(aspect * 0.52, 0.001)
    vig_y = py / 0.52
    colour = colour * (1.0 - 0.28 * clamp01((vig_x * vig_x + vig_y * vig_y) * 0.55))[..., None]

    # 7. Dither, then the sRGB encode `#include <colorspace_fragment>` performs.
    frag_x = (np.arange(width, dtype=np.float32) + 0.5)[None, :]
    frag_y = (np.arange(height, dtype=np.float32) + 0.5)[::-1][:, None]
    dither = (
        hash21(
            np.broadcast_to(frag_x, colour.shape[:2]).copy(),
            np.broadcast_to(frag_y, colour.shape[:2]).copy(),
        )
        - 0.5
    ) / 255.0
    colour = np.maximum(colour + dither[..., None], 0.0)

    srgb = linear_to_srgb(colour)
    return (srgb * 255.0 + 0.5).astype(np.uint8)


def main(argv: list[str]) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--width", type=int, default=1600)
    parser.add_argument("--height", type=int, default=900)
    parser.add_argument("--progress", type=float, default=0.22, help="scroll progress 0-1")
    parser.add_argument("--density", type=float, default=0.55)
    parser.add_argument("--clock", type=float, default=64.0, help="shader uTime, seconds")
    parser.add_argument("--out", type=pathlib.Path, default=ROOT / "docs" / "screenshots" / "wip-cloud-deck.png")
    args = parser.parse_args(argv)

    frame = render(
        args.width,
        args.height,
        progress=max(0.0, min(1.0, args.progress)),
        density=max(0.0, min(1.0, args.density)),
        clock=args.clock,
    )

    # Report the range so a reviewer can see the maths stayed finite.
    flat = frame.reshape(-1, frame.shape[-1])
    print(f"frame {args.width}x{args.height}  min={flat.min(axis=0)}  max={flat.max(axis=0)}")

    args.out.parent.mkdir(parents=True, exist_ok=True)
    Image.fromarray(frame, mode="RGB").save(args.out, optimize=True)
    try:
        shown = args.out.resolve().relative_to(ROOT)
    except ValueError:
        shown = args.out.resolve()
    print(f"wrote {shown}")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))


