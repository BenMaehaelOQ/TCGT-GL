#!/usr/bin/env python3
"""
Generate / re-generate fal VFX plates + particle sprites.

Scaffold matches the boil_pool gold standard:
  game VFX, pure black bg, large readable subject, high contrast,
  console style, no text / no watermark / no environment.

Usage (from repo root):
  source .venv-fal/bin/activate
  export FAL_KEY="$(grep '^FAI_API_KEY=' .env | cut -d= -f2-)"
  python scripts/gen_vfx.py                    # all jobs
  python scripts/gen_vfx.py bubble crow        # subset
  python scripts/gen_vfx.py --list
"""
from __future__ import annotations

import argparse
import json
import os
import random
import sys
import urllib.request
from pathlib import Path

import fal_client

ROOT = Path(__file__).resolve().parents[1]
PARTICLES = ROOT / "public" / "vfx" / "particles"
CROSS = ROOT / "public" / "vfx" / "cross"
MANIFEST = PARTICLES / "manifest.json"

# --- prompt scaffolding (boil_pool lineage) ---------------------------------

PARTICLE_SCAFFOLD = """game VFX particle sprite, stylized fantasy multiplayer ability effect,
{subject},
soft feathered edges, high contrast readable silhouette,
isolated centered on pure black background, no ground plane, no environment,
no UI, no text, no letters, no numbers, no watermark,
square frame, subject large and fills most of the frame,
console game VFX style, soft magical glow"""

CROSS_SCAFFOLD = """game VFX sprite, stylized fantasy multiplayer ability effect,
{subject},
motion implied frozen mid-action,
isolated on pure black background, no characters unless part of the effect,
no environment, no UI, no text, no watermark,
centered composition, square frame, subject large and readable,
soft magical glow, clean silhouette, console game VFX style,
high contrast"""


def particle_prompt(subject: str) -> str:
    return PARTICLE_SCAFFOLD.format(subject=subject.strip())


def cross_prompt(subject: str) -> str:
    return CROSS_SCAFFOLD.format(subject=subject.strip())


# Jobs: id -> (kind, out_path relative, subject body, optional seed)
JOBS: dict[str, dict] = {
    # --- re-gens (lacking oomf / broken) ---
    "bubble": {
        "kind": "particle",
        "file": "bubble.png",
        "subject": (
            "single translucent cyan water bubble sprite for game particles, "
            "soap-film bubble with bright teal rim highlight and soft interior refraction, "
            "playful cartoon-game energy not photoreal glass marble, "
            "clear sphere floating alone"
        ),
    },
    "heat_glow": {
        "kind": "particle",
        "file": "heat_glow.png",
        "subject": (
            "soft circular orange-white radial gradient only, "
            "bright center fading smoothly to pure black edges like a soft spotlight falloff map, "
            "NO sun, NO corona, NO rays, NO spikes, NO ring outline, NO lens flare, "
            "just a smooth blurry glowing orange disc, fills half the frame"
        ),
    },
    "ember": {
        "kind": "particle",
        "file": "ember.png",
        "subject": (
            "single large glowing ember coal sprite filling 35 percent of the frame, "
            "bright yellow-orange hot core with red-orange halo, jagged hot rock fleck, "
            "punchy and readable, NOT a tiny flame emoji, NOT a full campfire, one ember only"
        ),
    },
    "curse_mote": {
        "kind": "particle",
        "file": "curse_mote.png",
        "subject": (
            "single violet death-curse energy mote sprite, abstract occult hex of pure light, "
            "interlocking geometric purple lines forming a glowing sigil shape, "
            "no alphabet letters, no numbers, no readable glyphs, no G or logos, "
            "arcane rune made of light only"
        ),
    },
    # --- crow sprites (air+death flock) ---
    "crow": {
        "kind": "particle",
        "file": "crow.png",
        "subject": (
            "single stylized black crow bird silhouette sprite for game particles, "
            "side profile crow with spread wings mid-flight, purple-black feathers, "
            "small violet underglow rim, sharp readable bird shape, "
            "not a realistic photo, fantasy multiplayer VFX bird icon, "
            "no flock, one bird only"
        ),
    },
    "crow_dive": {
        "kind": "particle",
        "file": "crow_dive.png",
        "subject": (
            "single stylized black crow diving silhouette sprite, wings swept back, "
            "purple-black with soft violet edge glow, dynamic diagonal pose, "
            "one bird only, fantasy game VFX particle, not photoreal"
        ),
    },
    "smoke_puff": {
        "kind": "particle",
        "file": "smoke_puff.png",
        "subject": (
            "single dense dark charcoal grey smoke puff sprite filling half the frame, "
            "cold fog-of-war smoke, slate grey and black, NOT beige NOT tan NOT brown dust, "
            "thick billowing soft edges, opaque center"
        ),
    },
    "shock_arc": {
        "kind": "particle",
        "file": "shock_arc.png",
        "subject": (
            "single electric death-curse arc spark for game particles, "
            "bright yellow-white lightning bolt core with violet purple necrotic edge glow, "
            "jagged forked energy fleck, one spark only"
        ),
    },
    # --- Air+Void black hole ---
    "accretion_spark": {
        "kind": "particle",
        "file": "accretion_spark.png",
        "subject": (
            "single hot accretion fleck for black hole game particles, "
            "tiny bright orange-white ember streak with violet magenta edge, "
            "like a grain of light falling into a singularity, one fleck only"
        ),
    },
    "black_hole_disc": {
        "kind": "cross",
        "subdir": "black_hole",
        "file": "black_hole_disc.png",
        "subject": (
            "top-down black hole accretion disc for game VFX ground plate, "
            "circular swirling disk of orange gold and deep violet plasma around a pure black singularity center, "
            "bright photon ring, radial shear motion frozen mid-spin, soft outer feather to pure black, "
            "dense readable circular decal, not a flat solid fill, no stars background, no galaxy photo, "
            "fantasy multiplayer ability ground effect"
        ),
    },
    "black_hole_ring": {
        "kind": "cross",
        "subdir": "black_hole",
        "file": "black_hole_ring.png",
        "subject": (
            "circular photon ring / event horizon ring for game VFX overlay, "
            "thin bright orange-gold and white glowing annulus with violet outer glow around empty black center, "
            "perfect circle ring only, soft feather edges, high contrast readable, "
            "not a filled disc, no stars, no text, fantasy console game energy ring"
        ),
    },
    "black_hole_lens": {
        "kind": "cross",
        "subdir": "black_hole",
        "file": "black_hole_lens.png",
        "subject": (
            "gravitational lensing distortion card for game VFX, "
            "warped circular halo of bent light around a pure black void core, "
            "violet and amber light arcs bending around empty center, "
            "soft luminous lens, vertical-friendly composition, high contrast silhouette, "
            "no planet, no stars field photo, fantasy multiplayer ability effect"
        ),
    },
    "black_hole_cosmos": {
        "kind": "cross",
        "subdir": "black_hole",
        "file": "black_hole_cosmos.png",
        "subject": (
            "top-down swirling cosmos accretion spiral for black hole game VFX, "
            "bright milky-way like star ribbons and nebula arms spiraling into a pure black center, "
            "cyan violet gold star streaks, dense readable spiral arms, high contrast on pure black, "
            "motion freeze of whirling galaxy disk, soft outer feather, no text, no planet photo, "
            "fantasy multiplayer ability effect, luminous and punchy not dim"
        ),
    },
    "star_mote": {
        "kind": "particle",
        "file": "star_mote.png",
        "subject": (
            "single bright star sparkle mote for game particles, "
            "tiny white-cyan diamond of light with soft four-point glow, "
            "one star only, high contrast on pure black"
        ),
    },
    # --- Fire-risen body cloak flipbook (soft flame tongues, NO coal/rock) ---
    "flame_f0": {
        "kind": "particle",
        "file": "flame_f0.png",
        "subject": (
            "single vertical soft flame tongue sprite for game particles, frame 1 of 4, "
            "low squat orange fire tongue just rising, bright yellow-white core at base, "
            "soft translucent orange-red edges feathering to pure black, "
            "NO rock, NO coal, NO campfire log, NO torch handle, flame only, "
            "tall vertical energy tongue filling most of the frame height, "
            "stylized fantasy game VFX not photoreal"
        ),
    },
    "flame_f1": {
        "kind": "particle",
        "file": "flame_f1.png",
        "subject": (
            "single vertical soft flame tongue sprite for game particles, frame 2 of 4, "
            "medium rising orange fire tongue mid-height, bright yellow core climbing, "
            "soft translucent orange-red wispy edges feathering to pure black, "
            "NO rock, NO coal, NO campfire, flame only, "
            "tall vertical energy tongue, fantasy game VFX not photoreal"
        ),
    },
    "flame_f2": {
        "kind": "particle",
        "file": "flame_f2.png",
        "subject": (
            "single vertical soft flame tongue sprite for game particles, frame 3 of 4, "
            "tall peak orange fire tongue near full height, white-hot core tip, "
            "dancing soft edges, translucent orange glow feathering to pure black, "
            "NO rock, NO coal, NO campfire, flame only, "
            "tall vertical energy tongue filling frame height, fantasy game VFX"
        ),
    },
    "flame_f3": {
        "kind": "particle",
        "file": "flame_f3.png",
        "subject": (
            "single vertical soft flame tongue sprite for game particles, frame 4 of 4, "
            "wispy breaking fire tongue tip, flame starting to separate and dissolve, "
            "soft orange-yellow ribbons and heat wisps, feathered to pure black, "
            "NO rock, NO coal, NO campfire, flame only, "
            "vertical energy, fantasy game VFX particle, readable silhouette"
        ),
    },
    "ash_static": {
        "kind": "particle",
        "file": "ash_static.png",
        "subject": (
            "seamless tileable ash and cinder surface material texture, "
            "cool grey and charcoal ash grains, soft white ash flecks, subtle dark soot, "
            "dry powdery burned residue, no fire, no orange glow, no flames, "
            "high detail albedo for 3D game mesh, flat lighting, no perspective"
        ),
    },
}


def load_manifest() -> dict:
    if MANIFEST.exists():
        return json.loads(MANIFEST.read_text())
    return {}


def save_manifest(m: dict) -> None:
    MANIFEST.write_text(json.dumps(m, indent=2) + "\n")


def gen_one(job_id: str, seed: int | None = None) -> dict:
    job = JOBS[job_id]
    kind = job["kind"]
    subject = job["subject"]
    prompt = cross_prompt(subject) if kind == "cross" else particle_prompt(subject)
    if seed is None:
        seed = random.randint(1, 2_000_000_000)

    print(f"\n=== {job_id} seed={seed} ===")
    print(prompt[:180].replace("\n", " ") + "...")

    result = fal_client.subscribe(
        "fal-ai/flux/schnell",
        arguments={
            "prompt": prompt,
            "image_size": "square_hd",
            "num_images": 1,
            "num_inference_steps": 4,
            "enable_safety_checker": False,
            "seed": seed,
        },
    )
    images = result.get("images") or []
    if not images:
        raise RuntimeError(f"no images for {job_id}: {result}")
    url = images[0]["url"]
    out_seed = result.get("seed", seed)

    if kind == "particle":
        out = PARTICLES / job["file"]
    else:
        sub = job.get("subdir") or job_id
        out_dir = CROSS / sub
        out_dir.mkdir(parents=True, exist_ok=True)
        out = out_dir / job.get("file", f"{job_id}.png")
        prompt_path = out_dir / "prompt.txt"
        prev = prompt_path.read_text() if prompt_path.exists() else ""
        block = f"# {job_id} — fal-ai/flux/schnell seed {out_seed}\n\n{prompt}\n\n"
        prompt_path.write_text(prev + block if prev else block)

    out.parent.mkdir(parents=True, exist_ok=True)
    # fal/flux returns JPEG (no alpha). Save raw + path for alpha-key post.
    with urllib.request.urlopen(url, timeout=120) as resp:
        data = resp.read()
    raw = out.with_name(out.stem + "_raw.jpg")
    raw.write_bytes(data)
    out.write_bytes(data)  # temporary; run vfx_alpha_key for NormalBlending sprites
    print(f"wrote {out.relative_to(ROOT)} ({len(data)} bytes) url={url}")
    print(f"  raw backup {raw.relative_to(ROOT)}")
    if job_id in ("crow", "crow_dive"):
        print("  → run: python scripts/vfx_alpha_key.py", job_id)

    return {
        "url": url,
        "seed": out_seed,
        "path": str(out.relative_to(ROOT)),
        "prompt": prompt,
        "raw": str(raw.relative_to(ROOT)),
    }


def main() -> int:
    if not os.getenv("FAL_KEY"):
        print("Set FAL_KEY (or export from FAI_API_KEY in .env)", file=sys.stderr)
        return 1

    ap = argparse.ArgumentParser()
    ap.add_argument("jobs", nargs="*", help="job ids (default: all)")
    ap.add_argument("--list", action="store_true")
    ap.add_argument("--seed", type=int, default=None)
    args = ap.parse_args()

    if args.list:
        for k, v in JOBS.items():
            print(f"{k:14} {v['kind']:8} {v['file']}")
        return 0

    ids = args.jobs or list(JOBS.keys())
    for jid in ids:
        if jid not in JOBS:
            print(f"unknown job {jid}", file=sys.stderr)
            return 1

    manifest = load_manifest()
    for jid in ids:
        meta = gen_one(jid, seed=args.seed)
        manifest[jid] = meta
        save_manifest(manifest)

    print("\nmanifest updated:", MANIFEST.relative_to(ROOT))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
