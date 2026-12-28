# Underground — efficient creation path (design report)

**Status:** product direction for plan-mode implementation  
**Date:** 2026-07-14  
**Stack:** Card-Summoner mapGen + continuous heightfield mesh  
**Related:** `vault/Agent-Shared/no-basements.md`, `no-tunnels.md`, `mapgen-ship-path.md`; prior work on `supportHeights` / plateau mass under high pads; walls-as-terrain (`arenaWallLoops`)

---

## Goal

Incorporate **playable underground** without a second generator, dual walk Y per cell, roofed basements, or tunnels.  
Reuse the **same floor curve** (heightfield + continuous mesh) for every walk band. Use **cheap presentation** so under-mass and overhead shells actually read.

---

## Product constraints (hard)

| Rule | Meaning |
|------|---------|
| One walk Y per cell | `floorHeights[i]` only — no dual walk in same XY |
| No tunnels | Hallways only (`kind: 'hallway'`) |
| No basements-as-product | Underground rooms = **caves** (`CAVE_STORY`, `caveFloorY`), open multi-level |
| Continuous ramps ≤45° | `SLOPE_STEP_MAX`; story gaps stay cliffs / embankments, not fake slopes |
| Deterministic ship path | `generateDungeon` → `generateMapGenDungeon` (seed identity) |
| Mesh ↔ feet consistent | Same `cellTopSurface` / `sampleHeightField`; no hover dual-rep |
| Clearings non-overlap XY | Pads shifted in plan + bands — not freeform dual-height ownership in one cell |

---

## What already exists

### Layout (mapGen)

- Clearings on discrete bands `BAND_Y = [0, STORY_RISE, 2×STORY_RISE]`; cave `band: -1` → `caveFloorY(0) = -STORY_RISE`
- Place / connect / stamp: MST + chords, flat halls or ramps by rise
- Optional cave today: `CAVE_COUNT_MIN=0` … `MAX=1` (~50% seeds); some caves not canStep-reachable from spawn
- Cliff-wrap ramps for unclimbable faces

### Mesh / mass

- Continuous floor from heightfield (`arenaFloorMesh`)
- **Support under high pads** (`supportHeights` after stamp): solid plateau shell, not floating slab / peek-under cave
- Cliff skirts: short → embankment (`gap * 0.45`, cap `CELL_SIZE * 0.35`); tall (`≥ STORY_RISE`) → vertical
- Walls as terrain shells (`arenaWallLoops`): base tracks heightfield; embankment inset shared with floors; elevated dig to support shelf

### Nav

- `canStep` / `walkConnected` / feet on `floorHeights` only  
- `supportHeights` is presentation mass — does not change walk Y

---

## Efficient path (decision)

### Not this

- Separate underground generator  
- Dual-floor cells / roofed basements / lattice tunnels  
- Full voxel dig just to get a cave  
- Opaque solid mass you can never see into (underground reads as black void)

### Yes — this

**Three layers, one curve pipeline:**

| Layer | What | Cost |
|-------|------|------|
| **Play walk** | Same mapGen loop: sunken **cave clearings** at band −1 + ≤45° ramps to surface | Already the gen model — one walk Y/cell |
| **Overhead present** | Same curve tech for undersides / support shelves (geometry *above* open air) | Reuse mesh path; no nav change |
| **Readability** | If that surface is **above player (or cam) head** → semi-transparent / ghost | Shader or material opacity; tiny per frame |

So:

1. **Underground you can fight in** = another floor band on the **same** curve pipeline (open sunken cave + ramp), not a new system.
2. **“Under the pad” feeling** = mass/underside already closed under high walk — **not** a second walk surface in the same cell.
3. **See-through when overhead** = presentation only. Feet stay on the *lower* walk curve; the high shell does not become a second floor.

### One-liner

> Loop the floor curve for every walk band; walls are terrain; fade overhead shells when above head so under-mass and sunken caves read — without dual nav.

### Recipe (thin)

```
generate: clearings + always ≥1 cave band + guaranteed surface↔cave ramp
mesh:     floor tops + support undersides + terrain walls (same embankment rules)
present:  if underside/overhead Y > headY + eps → alpha ~0.15–0.35
nav:      floorHeights only
```

---

## Playable cave (layout) — ship requirements

1. **Always place ≥1 cave** — set `CAVE_COUNT_MIN = 1` (still open sunken clearing, non-overlap XY).
2. **Guarantee canStep path** surface (prefer band 0) ↔ cave after stamp:
   - Prefer MST/chord link cave → nearest ground-band clearing with ramp length `ceil(rise / SLOPE_STEP_MAX) + 1`
   - Post-stamp repair if cave cells not in `walkConnected` from a surface seed (extra ramp stamp or wrap)
3. **Open sky** — no roofed tunnel product; cave is a depression / under-deck pocket, not a basement stamp.
4. **Determinism** — same seed → same cave placement + links + support.
5. **Tests**
   - Every seed (or N≥20): ≥1 `kind: 'cave'` room / clearing
   - Cave walk cell reachable from player spawn via `walkConnected`
   - Continuous pairs still ≤45°; cliffs not faked into slopes
   - `tsc` + mapGen + floor mesh green

### Out of scope for cave layout

- Multi-story cave stacks as product v1  
- Cave *under* high pad same XY (dual walk)  
- Re-salt / re-topo present

---

## Overhead transparency (presentation)

### Intent

Support undersides and any overhead terrain shell should **not** fully occlude when the player is below them. Ghost them so:

- High pad mass still reads as solid from the side  
- Looking “into” undercroft / under pad from below is readable  
- No second walk layer

### Mechanics (plan)

| Item | Proposal |
|------|----------|
| Candidates | Tris/meshes tagged as `overhead` / `support-underside` / optional cave lip ceiling present |
| Trigger | World Y of surface (or vert) `> playerHeadY` (or camera Y − bias); optional distance fade |
| Alpha | ~0.15–0.35 when fully overhead; opaque when beside/below eye line if needed |
| Implementation options | (A) Second material on underside bucket with runtime opacity; (B) shader uniform `headY`; (C) DoubleSide mesh + depth-write off when faded |
| Nav / collision | Unchanged — presentation only |
| Feet | Still `sampleHeightField` on walk surface only |

### Non-goals for transparency

- Walking on faded underside  
- Full X-ray of entire map  
- Replacing cliff skirts (skirts stay solid rock for silhouette)

---

## Residual floor quality (same pass or follow-up)

**Lone 45° corner spikes** at view edges (single corner up/down one continuous step) — floors otherwise good.  
Fix in `floorHeightField` / continuous corner weld (pin lone outliers; keep welded continuous edges).  
Walls already share embankment inset via `terrainEmbankmentInset`.

---

## Architecture sketch

```
placeClearings  → always ≥1 cave (band -1)
connectClearings → MST includes cave; ramp to surface band
stampGraph       → walk + floorHeights + padOwner + supportHeights
generateMapGenDungeon → DungeonMap (+ supportHeights)
buildContinuousFloor  → tops + support undersides (tag overhead)
buildWallLoopMesh     → terrain walls (slope base + embankment + support dig)
runtime present       → fade overhead when above head
```

### Touch likely

| Area | Files |
|------|--------|
| Cave always + connect guarantee | `mapGen/config.ts`, `place.ts`, `connect.ts`, `generate.ts` (repair?), `stamp.ts` if needed |
| Overhead fade | `arenaFloorMesh.ts` (tag underside), `ArenaMesh.ts` / small present helper, optional fighter head Y from session |
| Corner jags | `floorHeightField.ts` (+ test) |
| Tests | `mapGen.test.ts`, `arenaFloorMesh.test.ts`, optional present fade unit test |
| Docs | this file; Agent-Shared note if cave product language needs a line |

### Graphify

Maintain at agent pace: **no rebuild required for patch-level**; on MINOR/MAJOR version bump run `graphify update .` + Obsidian export per `AGENTS.md`. This report lives under `vault/Project/` (hand note — not graphify-owned concept nodes).

---

## Acceptance

### Cave / underground play

- [x] Multi-seed: every map has ≥1 open cave clearing at cave Y  
- [x] Cave walk is `canStep`-connected to player spawn component  
- [x] Spawns still connected; ≤45° continuous pairs walkable  
- [x] No tunnels / no dual walk Y / no roofed basement product  

### Mass + read

- [x] High pads still solid plateaus (`supportHeights` + underside)  
- [x] Overhead underside fades when above player head (readable undercroft)  
- [x] Cliff faces still have mass; no freefall under high pads  

### Quality bar

- [x] tsc clean  
- [x] mapGen + floor mesh + wall loop tests green  
- [x] Focused tests: cave always + reachable; overhead fade behavior (or tagged geometry present)  
- [x] Optional: lone corner spike regression  

**Shipped 2026-07-14:** `CAVE_COUNT_MIN=1`, force place, cave↔band-0 link, post-stamp repair, `arena-support-underside` + `applyOverheadFade`, corner outlier pin.

---

## Plan-mode brief (for implementer)

Implement **open sunken caves + overhead fade**, not dual-floor underground:

1. Force ≥1 cave per seed; guarantee surface↔cave ramp / canStep reachability.  
2. Keep one walk Y; reuse floor curve + support mass.  
3. Tag support undersides (and any overhead terrain shell); semi-transparent when above player head.  
4. Prefer thinnest wiring into existing `mapGen` → `DungeonMap` → `arenaFloorMesh` / `ArenaMesh`.  
5. Fix lone 45° corner jags if cheap in the same PR; else ticket as follow-up.  
6. Do not reintroduce tunnels, basements-as-product, lattice, Bezier dual present, or re-salt.

**Opinion:** this is the correct efficiency trade — same generator, same mesh, presentation alpha for overhead. Anything heavier is slop relative to the product model.

---

## References (code)

- `src/world/mapGen/{place,connect,stamp,generate,support,config}.ts`  
- `src/world/arenaFloorMesh.ts`, `arenaWallLoops.ts`, `floorHeightField.ts`  
- `src/world/dungeonTypes.ts` — `caveFloorY`, `CAVE_STORY`, `SLOPE_STEP_MAX`, `DungeonMap.supportHeights`  
- `vault/Agent-Shared/no-basements.md`, `no-tunnels.md`, `mapgen-ship-path.md`
