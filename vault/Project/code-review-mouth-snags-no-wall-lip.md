# Strict code review — remaining mouth snags (no visual wall lip)

**Date:** 2026-07-21  
**HEAD:** v0.32.7 (`75f08f6`) after freeRim P0–P3  
**Scope:** Why feet still catch at mouths / corridor joins when no wall lip is visible  
**Measured:** seed 42, lab + floor/wall/unified plant isolation  

---

## Verdict

**Not approved as walk-complete.** P0–P3 fixed the *grade crease* and *dual pad tail* classes. Remaining snags are a **collision ownership bug**, not missing mouth wall geometry.

You are correct: there is no visual wall lip at many snag sites. The plant is still hitting **horizontal faces that are not the walk top**:

1. **Wall shelves** (~3 m above floor — parapet / wall-top / thick-shell horizontal faces)  
2. **Floor undersides** (`FLOOR_H` = 0.4 m below top) when the top is missing at that XZ  
3. **Rail voids** at loft L/R where top is gone and plant falls to underside or wall shelf  

This is not “add more mouth mesh.” It’s **stop treating the entire unified shell as floor.**

---

## 1. Structural finding (blocker): floor plant eats the whole hy5 shell

### What ships today

```text
buildUnifiedHy5Mesh  →  one BufferGeometry (floors + walls)
hy5Arena             →  mesh.name = 'hy5-arena'
                     →  userData.collisionSurface = 'wall'   // misleading
wallPanelsFromHy5Mesh→  vertical faces → lateral wall slabs
extractFloorTris     →  includes hy5-arena/hy5-unified by **name**
                     →  keeps any tri with |ny| ≥ 0.35  (up **and** down)
sampleFloorMeshY     →  nearest hit below fromY  (highest surface under the ray)
```

So **visual merge = walk soup**. Wall tops, cove shelves, and inverted/bottom skins all compete with the real floor.

### Measured (seed 42, loft L/R/C, fromY = stationY+4)

| Soup | Upward-ish tris | dy snags vs station Y |
|------|-----------------|------------------------|
| Floor parts only | 2 756 | **104** |
| Wall parts only | 6 893 | many shelves at +3 m |
| Unified (what plant uses) | 9 649 | **228** |

Smoking-gun samples (corr 13, yS = −5):

| s | floor-only Y | unified Y | wall Y | meaning |
|---|--------------|-----------|--------|---------|
| 0.362 | −5 (good) | **−2** | **−2** | plant on **wall shelf** +3 m |
| 0.282 | −5.4 | −5.4 | null | plant on **underside** (−FLOOR_H) |
| 0.376 | **null** | −2 | −2 | no floor top → wall shelf wins |

`widthIssueCount ≈ 28` across mouth cross-sections: loft L/R samples void or dy≠0 — **ribbon edges are not a solid plant band.**

### Why it feels like a “mouth snag” with no lip

- Mouth walls are mostly void-neighbor dropped (correct).  
- Corridor **side walls** and **story walls** still exist beside freeRim / flange.  
- Their **horizontal tops** sit ~3 m up (e.g. −5 → −2).  
- Plant ray from `fromY ≈ floor+4` hits that shelf first → feet “catch” or step logic fights a false high floor.  
- Visually you look at the open mouth (no lip); collision is using **overhead shelf geometry** from the same mesh.

Also: first Three.js hits often show `nY: -1` then `nY: 1` at the same Y — double-sided / dual tops. Collision uses no winding discipline.

---

## 2. Secondary geometry issues (real, but second)

### A. Loft is a hollow shell; bottoms are walkable

`extrudeRibbonLoft` builds top + bottom + L/R sides.  
`extractFloorTris` keeps `|ny| ≥ 0.35` → **undersides included**.

When top is missing at a rail (width issue), plant lands on **y − 0.4** → 40 cm sink / catch.

**Judo:** collision floors = **top skins only** (`ny > +0.5`), never bottoms.

### B. Mouth flange still dual-skins pad by design

`MOUTH_LOFT_FLANGE_M = 0.2` leaves loft **inside** the pad. Coplanar pad top + loft top. Same Y usually (no height snag), but z-fight / dual hits remain. Not the +3 m class.

### C. Ribbon ≠ mouth portal

Pad mouth is organic outline; loft is constant half-width. Cross-mouth samples at `|t| ≳ 0.6` show voids/dy. Walking off-center into the mouth hits **edge of ribbon / pad rim**, not a wall lip.

### D. `sampleFloorHeight` fromY coupling

```ts
fromY = field != null ? field + 4 : 80
```

Heightfield can bias the ray start; overhead shelves within that window win. Mesh-authoritative should not invent a high shelf as ground without a “prefer near expected Y” rule — but the real fix is **don’t put shelves in the soup**.

### E. hy5 tags the walk mesh as `wall`

```ts
mesh.userData[COLLISION_SURFACE_KEY] = 'wall';
```

Then `extractFloorTris` special-cases name anyway. Tag is a lie; floor extraction is “all horizontal-ish tris on the blob.” Boundary confusion.

---

## 3. Code-quality / architecture (strict bar)

### Missed judo (P0 for walk)

**Split collision by construction, not by post-hoc normal heuristics on a merged blob.**

```text
build:
  floorGeos  →  floor collision soup  (upward tops only)
  wallGeos   →  wallPanels / lateral slabs only
visual:
  mergeGeometries(floor + wall)  →  one draw call
```

Today the pipeline optimizes the **GPU** path and accidentally makes it the **feet** path. That’s the wrong ownership.

Concrete shape:

1. `buildUnifiedHy5Mesh` returns `{ mesh, floorCollisionGeo, wallPanels? }` **or**  
2. `hy5Arena` builds collision from `buildHy5Floors` only + `wallPanelsFromHy5Mesh` from wall extrudes (not from merged soup).  
3. `extractFloorTris`: require **`ny > 0.5`** (upward only); never include hy5 walls as floor.  
4. Stop special-casing `hy5-arena` as “everything is floor.”

### Spaghetti smells

- Dual systems for “is this floor?”: `collisionSurface` tag **and** name allowlist **and** normal gate.  
- Unified mesh tagged `wall` but used as floor.  
- P0–P3 improved path Y / loft band while **plant still walks on wall tops** — path work can’t fix this class.

### What P0–P3 did well (do not re-open)

| Item | Status |
|------|--------|
| freeRim C1 ease | Done — not the remaining snag |
| freeRim inject + arc project | Done |
| Mouth loft clip / loftStations | Done — dual deep pad gone |
| Path API hygiene | Done |

Those were necessary. They are not sufficient for plant.

---

## 4. Priority actions (next stack)

| # | Action | Layer | Why |
|---|--------|-------|-----|
| **P0** | Floor collision from **floor geos only** (not unified mesh) | `hy5Arena` / `build` / `surfaceCollision` | Deletes wall-shelf plant |
| **P0** | Upward-only floor tris (`ny > 0.5`); drop undersides | `extractFloorTris` or floor bake | Deletes −0.4 sink |
| **P1** | Tag collision honestly: floor mesh vs wall panels | hy5Arena | One authority |
| **P1** | Regression test: plant along loft L/R/C ≤ 5 cm of station Y; no +story shelves | vitest | Lock the bug out |
| **P2** | Mouth width: ensure plant band ≥ walk radius at loft rails (widen collision top or thicken rail) | floors / plant | Off-center mouth voids |
| **P2** | Optional: flange dual-skin (tiny Y bias or zero flange if sealed) | mouthLoft | Z-fight cleanup |

**Do not:** more freeRim ease, more mergeGeometries, more void-neighbor tweaks, or inventing invisible mouth walls.

---

## 5. Approval bar

| Check | Status |
|-------|--------|
| freeRim grade crease class | Pass (P0–P3) |
| Dual pad tail class | Pass (mouth loft) |
| Plant only walk tops | **Fail** — unified shell + bottoms |
| No false shelves in floor soup | **Fail** — wall tops at +~3 m |
| Mouth plant without visual lip | **Fail** — collision ≠ visuals |

**Ship path Y stack as-is.**  
**Block “mouths are done” until floor-only upward collision is the plant source.**

---

## One-line summary

> Snags aren’t missing wall lips — feet are planting on **wall shelves and floor undersides** baked into the same mesh the renderer draws.
