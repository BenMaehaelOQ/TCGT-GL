# Shell / floor contract (freeze) — v0.22

**Status:** binding until a named revision.  
**Supersedes:** shell-contract-v0.21.md  
**Date:** 2026-07-16  
**Why:** review #8 — faceted free-plan walls, single bake for mesh/collision/lips, Bishop frames for 3D slopes, Extrude+bevel for horizontal solids.

---

## Geometry (immutable knobs)

| Symbol | Value | Meaning |
|--------|------:|---------|
| `JOIN_RISE` | **1 m** | A height above floor / below pad |
| `JOIN_RUN` | **1 m** | Face → curtain **B** plan run |
| `JOIN_POW` | **5** | Cove: `y = floor + rise · u^5` (visual apron) |
| `JOIN_FILL_RUN` | **= JOIN_RUN** | Alias only |
| `FLOOR_SHELL_CLIP` | **= JOIN_RUN** | B offset from face |
| `PLAN_B_MIN_SEG` | **0.35 m** | Min freeform/B spacing (never denser) |
| `PLAN_PANEL_LEN` | **~1.2 m** | Max face chord length (faceted panels) |

### Free-plan wall stations (product)

```
raw walk edges → RDP spine → light collinear cleanup → subdivide ≤ PLAN_PANEL_LEN
```

- **No Chaikin** on collision-facing walls.  
- **No `PLAN_MIN_TURN_R` fillet** on collision-facing walls (corners stay hard).  
- Legacy `freePlanCurvePanels` / min-turn helpers remain for tests / non-collision only.  
- `PLAN_MIN_WAVELENGTH` / `PLAN_MIN_TURN_R` are **not** live wall station policy.

**Section (every free-plan lip):**

```
face (faceted stations) ──1m / 1m / u⁵──► B   (apron mesh visual)
from B ── straight into-walk ──► fill until wall / void / other B
```

Collision: vertical face slabs from **finalized** columns (`WallPanel[]`), same list as mesh face edges.

---

## Pipelines

### 1) Shell bake (single source)

```
walk-edge lips → faceted free-plan → resolve → finalize once
  → WallPanel[] + bRings  →  extrude face loft + aprons
  → collision / lips / walk-expand consume bake (not free-plan rebuild)
```

### 2) 3D framing

| Structure | API | Framing |
|-----------|-----|---------|
| Horizontal terrace / solid band | `extrudePlanSolid` / ExtrudeGeometry + bevel | Shape in XZ; extrude ±Y — no path Frenet |
| Slope wall face normals | gravity-aware Bishop (`shellFrames`) | Upright into-walk XZ |
| Future 3D corridor profile loft | custom BufferGeometry | **Must** use parallel transport |

### 3) Floor

Unchanged from v0.21: walk pads into wall bucket; lip weld to extruded `skirtB`.

---

## Kill list (carry forward + new)

| Dead idea | Why |
|-----------|-----|
| Chaikin + minR as live wall stations | Soft infinite walls; review #7/#8 |
| 0.2m densify of smooth free-plan | Perf death + still not facets |
| Second free-plan pass for collision | Dual path; use bake panels |
| ExtrudeGeometry `extrudePath` with default Frenet | Twist on slopes — Bishop or no path |
| Cell-top continuous floor + B clip | B→inward easement fill |

---

## Acceptance

1. Knobs still 1×1×u^5.  
2. Shell emits apron + walls/cliffs.  
3. Walk pads weld to skirt B.  
4. Gen seeds emit shell without empty arena.  
5. No solid-wall lip classified as freefall cliff.  
6. **Live free-plan wall stations are faceted** (turn floor; no Chaikin).  
7. **Mesh face panels ≡ collision slabs** after bake.  
8. **B rings from bake columns** when bake active.  
9. Bishop / gravity frames unit tests green; solid Extrude+bevel helper ships for horizontal structure.

---

_Shipped with review #8 cuts 1–6 (faceted free-plan, bake panels, module split, lip bake, shellColumn split, frames + solid extrude)._
