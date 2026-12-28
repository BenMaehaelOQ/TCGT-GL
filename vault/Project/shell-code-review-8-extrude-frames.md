# Code review #8 — against review #7 + Extrude/bevel + parallel transport

**Date:** 2026-07-16  
**Baseline:** v0.21.0 (`c35d5aa`) — clean tree  
**Against:** `vault/Project/shell-code-review-7-02m-panels.md`  
**Ask addendum:** Prefer `THREE.ExtrudeGeometry` + `bevelEnabled` **or** custom `BufferGeometry`; call out Frenet twist / parallel transport for 3D curve extrusions.

**Verdict: not approved.** Review #7’s structural blockers still hold at the reset point. The 0.2m densify experiment is gone, but the **smooth free-plan product model** that made that experiment fail is still the live architecture.

---

## Executive summary

v0.21.0 ships:

```
raw walk edges → RDP spine → Chaikin×3 → enforceMinTurnR(≥1.5m) → resample @ PLAN_PANEL_LEN
  → resolve columns → finalize spaghetti → shellFaceBands loft + u⁵ apron strips
  → collision: rebuild free-plan panels again → infinite-line slabs
```

That is still a **dense smooth curve loft**, not faceted panels collision can catch, and not a solid beveled structural extrude.

| Review #7 bar | v0.21.0 status |
|---------------|----------------|
| Faceted wall panels (catchable turns) | **Fail** — Chaikin + min turn R **forbids** hard facets |
| One panel list → mesh + collision | **Fail** — mesh via columns; collision re-samples `buildWallFreePlanPaths` |
| Skirt as hard A–B facets | **Fail** — multi-sample u⁵ loft in `shellJoin` |
| shellPaths / shellExtrude &lt; 1k | **Fail** — **1956** / **1017** lines |
| No incidental complexity | **Fail** — finalize/snap/bridge/root still in god path |

---

## 1. Product model miss (still Blocker 1)

`freePlanCurvePanels` is the smoking gun:

```ts
// freePlanPath.ts
spine → chaikinSmooth(…, PLAN_CHAIKIN_ITERS=3)
     → enforceMinTurnRadius(…, PLAN_MIN_TURN_R ≥ 1.5m)
     → resamplePolyline(…, PLAN_PANEL_LEN)
```

Comments claim “each consecutive pair is one vertical face panel.”  
**False.** After Chaikin + minR, successive chords are near-collinear (review #7: p90 turn ~7° at denser rates). At `PLAN_PANEL_LEN ~ 1.2m` you get fewer verts but the **same smooth language**. Collision still does signed distance to those chords — a soft infinite wall.

**Code judo:** stop treating freeform **curve densify** as the wall product.

- **Structural walls (flat tops, sheer faces, hard edges):**  
  `THREE.Shape` outlines + **`THREE.ExtrudeGeometry({ bevelEnabled: true, bevelSize, bevelThickness, bevelSegments })`** for terrace pads, wall ribbons with thickness, and ramp U-channels. Bevels are first-class; no fake “panel” spacing on a Chaikin curve.
- **Freeform 3D path ramps / corridor walls:**  
  Custom **`BufferGeometry`** loft along a centerline **or** Extrude with `extrudePath`, but frames **must** be Bishop/parallel-transport (see §4). Do **not** trust raw Frenet from Three’s default extrude framing on low-curvature 3D slopes.
- **Collision facets:**  
  Explicit `{ a, b, nx, nz, yLo, yHi }` built from the **same** stations as mesh edges (review #7 §3). No second free-plan pass.

---

## 2. Dual path: mesh vs collision (still Blocker 3)

| Consumer | How it gets plan stations |
|----------|---------------------------|
| Mesh | `buildWallFreePlanPaths` → `resolveWallSkirtColumns` → columns → `shellFaceBands` |
| Collision | `buildFreePlanWallSlabs` → **again** `buildWallFreePlanPaths` + nearest raw edge heights |

`surfaceCollision.ts` does not consume finalized columns. Any finalize snap/bridge/root drift is invisible to collision. Review #7 required one panel array; that is still not the architecture.

**Required:** one `WallPanel[]` (or solid extrude edge list) emitted once from the shell bake; mesh and slabs read only that.

---

## 3. Apron is still a soft loft (still Blocker 2)

`shellJoin` multi-sample A→B u⁵ strips are continuous cove ribbons. Collision ignores them. That is fine **only if** the vertical face is faceted and solid. On a smooth free-plan face, the whole stop story is weak.

If product wants **visible** cove: keep multi-ring **visual** only.  
If product wants **catchable** skirt: hard A0–A1–B1–B0 quads per panel, max B seg capped — review #7 still correct.

---

## 4. Extrude along 3D slopes — Frenet twist / “gimbal” (new, explicit)

When walls or ramps extrude along a **3D** centerline (path Y changes for slopes):

### The failure mode
Classic **Frenet–Serret** frame `(T, N, B)`:

- `N` is undefined or jumps when curvature ≈ 0 (straight runs).
- Torsion flips can **spin** the profile around the tangent → wall “twisting,” pinching, or laying over on slopes.
- People call this “gimbal lock” loosely; the precise issue is **frame discontinuity**, not SO(3) gimbal in the camera sense.

Three’s `ExtrudeGeometry` with `extrudePath` uses an internal path framing that is **Frenet-like**. On freeform slope ramps this is a known source of rotated cross-sections.

### Required framing: parallel transport (Bishop frames)

For each sample `i` along the path:

1. `Tᵢ = normalize(tangent)`  
2. Transport previous normal: rotate `Nᵢ₋₁` by the minimal rotation taking `Tᵢ₋₁ → Tᵢ`  
3. Re-orthonormalize: `N ← N − T(T·N)`, `B ← T × N`  
4. Build profile in the `(N, B)` plane (or keep “upright” by projecting world-up onto the plane ⊥ T, then parallel-transport that)

**Upright walls relative to ground:** prefer a **gravity-aware** parallel transport:

- Seed `N₀` from `normalize(up − T(T·up))` (world +Y).
- Parallel-transport; if `N` flips past horizontal, re-project up occasionally (with smoothing) so sheer walls stay roughly vertical while still following the path.

### Geometry API recommendation

| Structure | Mesh API | Framing |
|-----------|----------|---------|
| Horizontal terrace / solid wall band | `ExtrudeGeometry(shape, { depth, bevelEnabled: true, … })` | Shape in XZ; extrude along −Y (no path) — **no Frenet issue** |
| Slope ramp / corridor along 3D curve | `ExtrudeGeometry(shape, { extrudePath, bevelEnabled: true })` **only if** path samples are pre-framed **or** replace with custom `BufferGeometry` loft using Bishop frames | **Parallel transport required** |
| Freefall cliff face between pads | Custom `BufferGeometry` vertical skirts + optional top bevel strip | Plan polyline normals (2D) or Bishop if the lip is a 3D curve |

**Performance:** bake once per map. Extrude+bevel for &lt;10 terrace layers + a few ramps is fine. Do not densify free-plan walls to 0.2m samples of a Chaikin curve (review #7 execution notes).

---

## 5. File size / spaghetti (presumptive blockers)

| File | Lines @ v0.21.0 | Bar |
|------|----------------:|-----|
| `shellPaths.ts` | **1956** | Over 1k — god module (collect, free-plan, resolve, finalize, snap, bridge, extrude entry, rim, floor lips) |
| `shellExtrude.ts` | **1017** | Over 1k — face + apron + blend + snap side effects |
| `shellJoin.ts` | 925 | Borderline; apron policy still knobs-as-comments |
| `surfaceCollision.ts` | 404 | OK size; wrong ownership of free-plan rebuild |

`finalizeShellColumnPaths` is sequential stamp orchestration (densify → soften → bridge → root → unify → snap). That is review-skill “incidental complexity”: it papers over a path language that shouldn’t need multi-pass morph to look continuous.

**Code judo:** if walls become **Extrude solids + panel facets**, most of finalize (cliff↔wall morph, ring unify, far-face snap) **deletes** instead of moves.

---

## 6. Tests still green-wash the wrong product

Contract / goldens assert knobs 1×1×u⁵ and “shell emits.”  
They do **not** assert:

- min/p90 turn angle between wall chords  
- max B plan segment  
- mesh panel identity with collision slabs  
- no frame twist on slope ramps (e.g. wall profile up-dot &gt; threshold)

Until those exist, Chaikin free-plan will keep shipping as “panels.”

---

## Required direction (supersedes / extends review #7 minimal)

1. **Kill Chaikin+minR as the wall station generator** for anything collision-facing.  
2. **Adopt Extrude+bevel** for solid horizontal structure; **custom BufferGeometry or framed Extrude** for 3D slope paths.  
3. **Bishop / parallel transport frames** on every 3D path extrude; document gravity-aware up for sheer walls.  
4. **One panel / edge list** → mesh + collision.  
5. **Split `shellPaths.ts`** before any new feature: path layout · resolve · extrude · floor lips as separate modules under 1k.  
6. **Tests:** turn-angle floor, B max length, slab↔mesh identity, slope frame uprightness.

---

## Approval bar

**Fails** (same as #7, plus framing debt).

| Bar | Result |
|-----|--------|
| Review #7 product model fixed | **No** |
| Mesh/collision single source | **No** |
| Extrude/bevel or equivalent hard edges | **No** — custom loft only, soft curve |
| Parallel transport on 3D slopes | **No** — not in codebase |
| Files under 1k where required | **No** |

Do not approve further free-plan densify knobs, second collision samplers, or finalize patches that preserve Chaikin walls.

---

## Related

- `vault/Project/shell-code-review-7-02m-panels.md`  
- `vault/Project/shell-contract-v0.21.md`  
- Live: `freePlanPath.ts` `freePlanCurvePanels`, `shellPaths.ts` `buildWallFreePlanPaths` / `extrudeAlongWallFreePlan`, `shellExtrude.ts` `shellFaceBands`, `surfaceCollision.ts` `buildFreePlanWallSlabs`
