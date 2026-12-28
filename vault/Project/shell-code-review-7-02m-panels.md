# Code review #7 — 0.2m panels claim vs product

**Date:** 2026-07-16  
**Baseline:** v0.21.0 + uncommitted 0.2m panel stack  
**Ask:** walls/skirts still look too smooth; collision can’t “catch” them.  
**Verdict: not approved.** → **executed, then perf-corrected 2026-07-16**.

### Execution notes (final)

0.2m along-wall densify was a total perf regression: overstraightened or micro-collinear stations that aren't collision features, ~100 verts/m with face rings.

**Ship policy:**
1. Walls = **curve @ `PLAN_PANEL_LEN` (~1.2m)** — shared mesh + collision. `PLAN_WALL_PANEL_LEN` is an alias, not a denser rate.
2. **No** along-wall 0.2m densify. `JOIN_APRON_PANEL=0.2` is A→B cross-section only.
3. Skirt B: `SKIRT_B_MAX_SEG ≈ 1.5m` (don't re-split into 0.25m floor micro-strips).
4. `freePlanFacetPanels` kept for tests/special — not live wall default.

Chord *spacing* is ~0.2m. The geometry is still a **dense smooth freeform curve**, not faceted 0.2m vertical panels or ≤0.2×0.2 skirt quads that slide can hit as hard flats.

---

## Measured (seed 42, live code)

| Metric | Value | Product intent |
|--------|------:|----------------|
| Wall plan mean/max chord | **0.20 / 0.29 m** | “0.2m panels” ✓ length only |
| Successive turn p50 / p90 / max | **0° / 6.7° / 42°** | Faceted wall ✗ (almost collinear) |
| Collision slab mean/max | **0.20 / 0.20 m** | Same polyline densify |
| Skirt B mean / **max** | **0.28 / 7.5 m** | ≤0.2m skirt segs ✗ |
| Apron A→B rings | **6** (~0.2m plan) | Soft u⁵ loft, not hard quads |
| Wall mesh | **~44k verts / ~80k tris**, ~1.8s extrude | Dense smooth shell |

So: we densified a Chaikin curve. We did **not** make faceted panel architecture.

---

## Blocker 1 — Product model miss (smooth polyline ≠ panels)

**What the code does:**

```
raw edges → RDP spine → Chaikin×3 → enforceMinTurnR (≥1.5m) → resample @ 0.2m
         → shellFaceBands loft → continuous freeform surface
```

`PLAN_WALL_PANEL_LEN = 0.2` only controls **sample spacing on an already smooth curve**.

`PLAN_MIN_TURN_R = 1.5` + Chaikin **forbids** the angular breaks that make 0.2m “panels” read as panels. p90 turn between chords is **~7°** — collision to that polyline is continuous wall, not catchable flats.

**Code judo:** free-plan spine stays angular (RDP free diagonals). **Do not** Chaikin+minR then densify for wall/collision. Options:

1. **Faceted panels:** stations on RDP edges only (or quantize turns ≥ N°), length ≤0.2m on long straights; corners stay hard.
2. **Or** coarser collision facets than visual (e.g. collision every 0.6–1.0m angular) — but then mesh must match collision, or slide still fails.

Until turns per station are large enough to act as facets, “0.2m” is just a smooth approximation budget.

---

## Blocker 2 — Skirts are not ≤0.2×0.2 quads

**Claimed:** A→B broken into 0.2m horizontal segments on 1×1×u⁵.  
**Actual:**

- `joinArcStickToFloor` still builds a **continuous loft strip** with soft `u^5` Y (smooth cove mesh).
- `JOIN_CROSS_SAMPLES = 6` → plan step 0.2m **along one A→B ray**, not a grid of 0.2×0.2 quads.
- Along the wall, B segs average ~0.28m but **max B seg = 7.5m** after `SKIRT_B_MERGE` / catalog snap — long chords reappear.

So skirts are still freeform-looking cove ribbons, not panel quads. Slide also **does not** use apron geometry — only vertical face slabs — so smooth face polyline is the whole collision story.

**Code judo:** skirt as **quad grid**: wall stations × A→B stations, each cell ≤0.2×0.2 plan (or one flat quad A0–A1–B1–B0 per 0.2m wall panel with Y only at corners). No multi-ring smooth cove for collision; mesh can still u⁵ if you want, but **collision** must be the facet mesh.

---

## Blocker 3 — Collision model cannot “catch” smooth polylines

`resolveAgainstSurfaceWalls` / `freePlanWalkBlocked` = signed distance to **infinite line of each slab**, push if `s < radius` near face.

That is correct for **hard facets**. On a dense near-collinear chain it is a **smooth infinite wall** with tiny normal changes — no catchable edges, easy to graze/through on cell halves when slabs miss or normals vote wrong.

**Also still structural:**

- `clearCircle` is still mostly grid walk + near-face free-plan; floor half-cell past curve still depends on slab density/orientation.
- No apron/skirt in collision (by design in plan) — fine only if **face** facets work.

**Code judo:** one shared “panel wall” structure used by mesh and collision:

```
{ a, b, nx, nz, yLo, yHi }  // one per 0.2m facet
```

Build mesh and slabs from the **same** array. Stop rebuilding “free-plan curve → sample” in two places with different smoothing.

---

## Structural / size

| File | Lines | Note |
|------|------:|------|
| `shellPaths.ts` | **1977** | past 1k; still god module |
| `shellExtrude.ts` | **1015** | past 1k |
| `shellJoin.ts` | 926 | OK but join sample policy still knobs-as-comments |
| `surfaceCollision.ts` | 480 | OK |

Diff adds branching (walk vote, near-face gate, B merge) **without** deleting the smooth free-plan product. Complexity up, product still wrong.

---

## What the tests green-washed

- “mean chord ≈ 0.2” / “max < 0.45” — passes while p90 turn is 7°.
- No assert on **facet angle**, **max B plan length**, or “collision facets match mesh facets.”
- Golden still “shell emits” / knobs 1×1×u⁵ — not “faceted 0.2m panels.”

---

## Approval bar

**Fails.**

| Bar | Result |
|-----|--------|
| Walls are 0.2m **faceted** vertical panels | **No** — 0.2m samples of smooth curve |
| Skirts ≤0.2×0.2 quads on 1×1×u⁵ | **No** — soft multi-ring loft; B max 7.5m |
| Slide hits map geometry as facets | **No** — smooth polyline SD |
| No incidental complexity | **No** — densify/decimate/vote/merge without product win |
| File size | **shellPaths / shellExtrude over 1k** |

---

## Required direction (minimal)

1. **Stop Chaikin+minR for wall/collision stations** (or prove facets with min turn angle assert).
2. **One panel list** → mesh face + collision slabs (no second smooth path).
3. **Skirt:** one flat A–B strip per wall panel (or 0.2×0.2 grid); merge B only when co-planar/near, never grow 7m segs.
4. **Tests that would have failed this PR:**
   - p50/p90 turn between wall chords above floor (e.g. p90 ≥ 15° *or* document intentional faceting policy)
   - max B plan seg ≤ 0.25m
   - slide past free-plan face on edge cell blocked (with interior free)

Until those hold, “0.2m panels” is a **comment and a sample rate**, not the architecture.

---

## Related

- Contract: `vault/Project/shell-contract-v0.21.md`
- Prior reviews: `shell-code-review-5.md`, `shell-code-review-easement-invisible.md`, `shell-code-review-6-banding.md` (if present)
- Implementation plan (approved stack): session `plan.md` for 0.2m freeform wall + skirt panels
