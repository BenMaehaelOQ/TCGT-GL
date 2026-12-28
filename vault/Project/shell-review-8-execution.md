# Review #8 execution — faceted walls first cut

**Date:** 2026-07-16  
**Against:** `vault/Project/shell-code-review-8-extrude-frames.md`  
**Baseline before cut:** v0.21.0 Chaikin free-plan walls  

---

## Done

### Cut 1 — faceted wall stations
1. **Kill Chaikin+minR as live wall stations**  
   - `freePlanFacetPanels`: spine → `mergeCollinear` → `subdividePolylineEdges` (corners preserved).  
   - `buildFreePlanPanels` default `mode: 'facet'`.  
   - `freePlanCurvePanels` kept as legacy (`mode: 'curve'`).

2. **Contracts**  
   - Hard corner ~90° preserved on L-paths.  
   - Seed 42: turn p90 ≥ 15°, max ≥ 35°.  
   - Lip weld asserts against extruded `skirtB`.

### Cut 2 — one panel list → mesh + collision
1. **`wallPanels.ts`** — `WallPanel` + `wallPanelsFromColumnPaths` (from finalized columns).  
2. **`bakeShellWallColumns`** — free-plan → resolve → finalize → `panels`.  
3. **`extrudeAlongWallFreePlan`** returns `{ panels, … }`; mesh uses bake columns.  
4. **`buildSurfaceCollisionWorld(d, root, panels?)`** — prefers bake panels; else full bake.  
5. **`shellBuild`** passes extrude panels into collision.  
6. **Identity test:** bake ≡ extrude panels ≡ collision slabs.

### Cut 3 — split god `shellPaths` under 1k
| Module | Role | ~lines |
|--------|------|-------:|
| `shellLayout.ts` | placement edges + free-plan paths + outer rim | ~417 |
| `shellResolve.ts` | path → columns | ~316 |
| `shellMorph.ts` | densify / bridge / soften | ~484 |
| `shellFloorLips.ts` | B rings + clip lips | ~322 |
| `shellPaths.ts` | re-exports + finalize + bake + extrude | ~328 |
| `wallPanels.ts` | shared face panels | ~113 |

`shellExtrude.ts` still **1017** (borderline over 1k) — face vs apron split later.

### Cut 4 — lips + walk-expand from bake
1. **`floorBRingsFromColumnPaths`** — B = face + intoWalk·JOIN_RUN from finalized columns.  
2. **`setLastShellLipBake` / `getLastShellLipBake`** — bake publishes seed + pathCols + bRings.  
3. **`collectFloorBRings` / `collectFloorClipLips`** prefer active bake (seed match); free-plan is fallback only.  
4. **`ensureWalkableUnderShellLips`** — closed fill from bake face columns; lip fallback uses bake bRings before free-plan.  
5. SkirtB catalog remains first-class when present (extrude path).

### Cut 5 — split `shellExtrude` under 1k
| Module | Role | ~lines |
|--------|------|-------:|
| `shellColumn.ts` | ShellColumn + freefall/wall face rings + blend/snap | ~492 |
| `shellExtrude.ts` | extrudeShell face loft + apron orchestration | ~483 |

Public API still re-exported from `shellExtrude` (no caller churn).

---

### Cut 6 — Bishop frames + solid Extrude + contract v0.22
1. **`shellFrames.ts`** — Bishop parallel transport + gravity-aware upright frames.  
2. **`shellSolidExtrude.ts`** — `ExtrudeGeometry` + bevel for horizontal terrace/ribbon (no path Frenet).  
3. **Wall panels** — slope segs use gravity-aware into-walk XZ.  
4. **Tests** — frame uprightness, solid bevel geo, face/B segment bounds.  
5. **`shell-contract-v0.22.md`** — faceted free-plan; kill Chaikin/minR as live wall policy.

---

## Still open (review #8 bars)

| Bar | Status |
|-----|--------|
| Faceted catchable walls | **Yes** (stations + collision); visual apron still soft u⁵ loft |
| One panel list → mesh + collision + lips | **Yes** (arena bake path) |
| ExtrudeGeometry + bevel solids | **Helper shipped** — not yet default arena mesh path |
| Bishop / parallel transport | **Yes** (lib + wall panel normals); full profile loft not default |
| Split modules under 1k | **Yes** |
| Apron hard A–B facets for catch | **No** — collision is vertical face only |
| Contract freeze update | **Yes** (v0.22) |

---

## Recommended next PRs (order)

1. Optional: use `extrudePlanSolid` for terrace pads / flat wall bands in arena (replace some loft).  
2. Optional: hard apron collision quads (A0–A1–B1–B0) if product wants catchable skirts.  
3. Full 3D corridor profile loft with Bishop when a slope-ramp product appears.

---

## Do not

- Reintroduce 0.2m Chaikin densify.  
- “Fix” dual-path by more collision sampling of free-plan rebuilds.  
- Patch finalize morph to fake continuity while keeping smooth free-plan language.

---

## Files touched

**Cut 1:** `freePlanPath.ts`, `shellPaths.ts`, tests, floor pads lip test  

**Cut 2:** `wallPanels.ts`, bake/collision wiring, tests  

**Cut 3:** layout / resolve / morph / floorLips / facade  

**Cut 4:** lip bake + walk-expand  

**Cut 5:** shellColumn + thin shellExtrude  

**Cut 6:**  
- `src/world/shellFrames.ts`  
- `src/world/shellSolidExtrude.ts`  
- `src/world/wallPanels.ts` (gravity into-walk)  
- `src/world/shellFrames.test.ts`  
- `vault/Project/shell-contract-v0.22.md`  





