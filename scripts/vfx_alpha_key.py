#!/usr/bin/env python3
"""
Post-process fal sprites: real RGBA from pure-black JPEG plates.

Flux returns JPEG on black (no alpha). Modes:

  crow (default for crow_*):
    solid silhouette — flood exterior, solid body interior

  soft (smoke_puff, steam_puff, miasma, etc.):
    soft luminance alpha — black bg transparent, grey plume keeps density

Usage:
  source .venv-fal/bin/activate
  python scripts/vfx_alpha_key.py --crows
  python scripts/vfx_alpha_key.py --soft smoke_puff
  python scripts/vfx_alpha_key.py crow_f0 crow_f3
"""
from __future__ import annotations

import argparse
from collections import deque
from pathlib import Path

from PIL import Image, ImageFilter

ROOT = Path(__file__).resolve().parents[1]
PART = ROOT / "public" / "vfx" / "particles"

# Stems that must use soft luminance alpha (NormalBlending plumes).
SOFT_STEMS = frozenset(
    {
        "smoke_puff",
        "steam_puff",
        "miasma",
        "void_swirl",
        "wind_ribbon",
        "flame_f0",
        "flame_f1",
        "flame_f2",
        "flame_f3",
        "heat_glow",
        "ember",
    }
)


def max_filter(mask: Image.Image, radius: int) -> Image.Image:
    return mask.filter(ImageFilter.MaxFilter(radius * 2 + 1))


def min_filter(mask: Image.Image, radius: int) -> Image.Image:
    return mask.filter(ImageFilter.MinFilter(radius * 2 + 1))


def flood_exterior(block_l: Image.Image) -> list[list[bool]]:
    """block L image: 255 = solid wall. Return bg[y][x] exterior flood."""
    w, h = block_l.size
    bl = block_l.load()
    bg = [[False] * w for _ in range(h)]
    q: deque[tuple[int, int]] = deque()

    def mark(x: int, y: int) -> None:
        if 0 <= x < w and 0 <= y < h and not bg[y][x] and bl[x, y] == 0:
            bg[y][x] = True
            q.append((x, y))

    for x in range(w):
        mark(x, 0)
        mark(x, h - 1)
    for y in range(h):
        mark(0, y)
        mark(w - 1, y)
    while q:
        x, y = q.popleft()
        mark(x + 1, y)
        mark(x - 1, y)
        mark(x, y + 1)
        mark(x, y - 1)
    return bg


def process_crow(src: Image.Image) -> Image.Image:
    rgb = src.convert("RGB")
    w, h = rgb.size
    px = rgb.load()

    seed = Image.new("L", (w, h), 0)
    sp = seed.load()
    for y in range(h):
        for x in range(w):
            r, g, b = px[x, y]
            if max(r, g, b) >= 18:
                sp[x, y] = 255

    # Fat closed silhouette so exterior flood cannot leak into the body
    fat = max_filter(seed, 10)
    fat = max_filter(fat, 6)
    fat = min_filter(fat, 3)
    fat = fat.point(lambda v: 255 if v > 128 else 0)

    bg = flood_exterior(fat)
    out = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    op = out.load()
    for y in range(h):
        for x in range(w):
            if bg[y][x]:
                op[x, y] = (0, 0, 0, 0)
                continue
            r, g, b = px[x, y]
            m = max(r, g, b)
            if m >= 22:
                a = min(255, max(220, int(m * 1.5)))
                op[x, y] = (r, g, b, a)
            else:
                # solid interior — never transparent center
                op[x, y] = (16, 6, 28, 255)
    return out


def process_soft_plume(src: Image.Image) -> Image.Image:
    """
    Soft VFX plume on pure black → RGBA.
    - Pure black exterior: alpha 0
    - Dark charcoal smoke keeps body via luminance→alpha with a floor
    - Slight RGB lift so dense black-grey centers still read as smoke under NormalBlending
    """
    rgb = src.convert("RGB")
    w, h = rgb.size
    px = rgb.load()
    out = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    op = out.load()

    thr = 6  # below this = background
    # map thr..peak into soft alpha; dark smoke (max ~40–80) still dense
    span = 70.0
    gamma = 0.55

    for y in range(h):
        for x in range(w):
            r, g, b = px[x, y]
            m = max(r, g, b)
            if m <= thr:
                continue
            t = (m - thr) / span
            if t < 0:
                continue
            if t > 1:
                t = 1.0
            a = int((t**gamma) * 255)
            if a < 4:
                continue
            # Lift near-black body so charcoal doesn't vanish against dark dome
            lift = 18 if m < 45 else (8 if m < 80 else 0)
            r2 = min(255, r + lift)
            g2 = min(255, g + lift)
            b2 = min(255, b + lift)
            op[x, y] = (r2, g2, b2, a)
    return out


def key_stem(stem: str, mode: str = "auto") -> Path:
    stem = stem.replace(".png", "").replace(".jpg", "")
    raw = PART / f"{stem}_raw.jpg"
    path = PART / f"{stem}.png"
    if raw.exists():
        src = Image.open(raw)
    elif path.exists():
        src = Image.open(path)
    else:
        raise FileNotFoundError(stem)

    if mode == "auto":
        mode = "soft" if stem in SOFT_STEMS else "crow"
    if mode == "soft":
        out = process_soft_plume(src)
    else:
        out = process_crow(src)
    out.save(path, "PNG")
    print(
        f"wrote {path.relative_to(ROOT)} {out.mode} mode={mode} {path.stat().st_size}b"
    )
    return path


def write_aliases() -> None:
    for i in range(7):
        src = PART / f"crow_f{i}.png"
        if not src.exists():
            continue
        alias = PART / f"crow_{i:02d}.png"
        alias.write_bytes(src.read_bytes())
    if (PART / "crow_00.png").exists():
        (PART / "crow.png").write_bytes((PART / "crow_00.png").read_bytes())
    if (PART / "crow_04.png").exists():
        (PART / "crow_dive.png").write_bytes((PART / "crow_04.png").read_bytes())
    print("aliases crow_00..06 + crow.png / crow_dive.png")


def rebuild_gif() -> None:
    frames = []
    for i in range(7):
        p = PART / f"crow_{i:02d}.png"
        if not p.exists():
            return
        im = Image.open(p).convert("RGBA")
        im.thumbnail((256, 256), Image.Resampling.LANCZOS)
        bg = Image.new("RGBA", im.size, (10, 10, 16, 255))
        bg.alpha_composite(im)
        frames.append(bg.convert("P", palette=Image.ADAPTIVE, colors=96))
    if not frames:
        return
    gif = PART / "crow_flap.gif"
    frames[0].save(
        gif,
        save_all=True,
        append_images=frames[1:],
        duration=70,
        loop=0,
        disposal=2,
    )
    print(f"wrote {gif.relative_to(ROOT)}")


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("names", nargs="*", help="stems e.g. crow_f0 smoke_puff")
    ap.add_argument("--crows", action="store_true", help="key crow_f0..f6 + aliases + gif")
    ap.add_argument(
        "--soft",
        action="store_true",
        help="force soft luminance alpha (smoke/steam plumes)",
    )
    ap.add_argument(
        "--crow-mode",
        action="store_true",
        help="force solid crow silhouette alpha",
    )
    args = ap.parse_args()
    if args.crows:
        for i in range(7):
            key_stem(f"crow_f{i}", mode="crow")
        write_aliases()
        rebuild_gif()
        return 0
    if not args.names:
        ap.print_help()
        return 1
    mode = "auto"
    if args.soft:
        mode = "soft"
    elif args.crow_mode:
        mode = "crow"
    for n in args.names:
        key_stem(n, mode=mode)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
