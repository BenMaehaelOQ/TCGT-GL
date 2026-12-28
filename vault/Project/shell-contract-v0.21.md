# Shell / floor contract (freeze) — v0.21

**Status:** binding until a named revision.  
**Supersedes:** shell-contract-v0.20.md (floor pipeline only).  
**Goal:** floor is easement fill from B — no cell-top generation.

---

## Geometry (immutable knobs)

| Symbol | Value | Meaning |
|--------|------:|---------|
| `JOIN_RISE` | **1 m** | A height above floor / below pad |
| `JOIN_RUN` | **1 m** | Face → curtain **B** plan run |
| `JOIN_POW` | **5** | Cove: `y = floor + rise · u^5` |
| `JOIN_FILL_RUN` | **= JOIN_RUN** | Alias only |
| `FLOOR_SHELL_CLIP` | **= JOIN_RUN** | B offset from face (same as apron run) |
| `PLAN_MIN_WAVELENGTH` | **3 m** | Free-plan undulation floor |
| `PLAN_MIN_TURN_R` | **≥ λ/2 (1.5 m)** | Turn radius from wavelength |
| `PLAN_B_MIN_SEG` | **0.35 m** | Min freeform/B spacing (never denser) |
| `PLAN_PANEL_LEN` | **~1.2 m** | Target freeform panel length (perf; not 0.2m densify) |

**Section (every free-plan lip):**

```
face (free-plan) ──1m / 1m / u⁵──► B
from B ── straight into-walk ──► fill until wall / void / other B
```

- **n** into walk for walls; outward toward low for cliffs.  
- **B** = face + n_into · JOIN_RUN.  
- **Floor** = protrusion from B along n, Y = heightfield (slope budget intact).  
- **Stop** when unwalkable or another free-plan B is reached.  
- Hard drops remain freefall **cliffs** (shell). Soft slopes are heightfield only.  
- Solid wall lips are never freefall cliffs.

---

## Pipelines

### 1) Shell (skirts + faces) — live

```
walk-edge lips → free-plan → resolve → finalize → extrude
  wall face: floor → A only (no fixed WALL_HEIGHT)
  wall↔floor: 1×1 u^pow apron (same-story walk surface, ≤45°)
  freefall dig: full floor→pad shell face (any angle; past SLOPE_STEP_MAX)
  cliff↔wall L/R: face loft / morph only — never dig→wall-floor ramp strip
```

**Surface classes (Option A):**  
- **Walk** — pads, soft ramps, same-story apron; rise/run ≤45° (`SLOPE_STEP_MAX`).  
- **Shell face** — freefall dig + pure wall face; any angle.

**No** fixed WALL_HEIGHT free-plan towers.  
**No** outer wall→void free-plan shells.  
**No** multi-stamp fix loops. **No** side-fin connectors.  
**No** dig→wall-floor tilted skirts (illegal as walk, fake as shell).

### 2) Floor — pads **into the wall shell bucket** + local lip densify

```
after extrudeShell(wall):
  appendWalkPadFloorToShell(dungeon, wallBucket)
    interior walk cells: 2 tris, plane Y, light B corner snap
    lip cells (near freeform B): local densify strip (PLAN_B_MIN_SEG steps)
      → into-walk from B, snap lip row to B, seal with plane quad
```

- **Same mesh** as wall skirts (`arena-shell-wall`). No separate `arena-floor`.  
- **Local densify only at skirts** — not global 0.2m lattices (frame killers).  
- Cliff↔wall blend steps scale with freefall rise + plan turn angle.  
- **Removed:** free-plan inset rings, ear-clip fans, dual floor mesh, freefall undercut slopes.

---

## Kill list (carry forward + new)

| Dead idea | Why |
|-----------|-----|
| Cell-top continuous floor + B clip | Replaced by B→inward easement fill |
| Map polygon tri budget thinning free-plan | Coverage over caps |
| Cliff from solid wall dig | Walls stay WALL_HEIGHT |
| `JOIN_FILL_RUN = 1.18` | Knobs are 1×1 |
| Floor densify + shell column rebuild | Perf death |
| Center-fill then grow outward to B | Wrong topology |
| Side easement / horizontal wall↔cliff fins | Flat fins; L/R = face loft + column morph only |
| Multi-band connector skirts off cliffs | Same dogshit as fins — deleted `shellSideEasement` |

---

## Acceptance

1. Knobs still 1×1×u^5.  
2. Shell emits apron + walls/cliffs.  
3. Walk pads on shell-wall cover walk centers; lip verts weld to B.  
4. Gen seeds emit shell without empty arena.  
5. No solid-wall lip classified as freefall cliff.

---

_Shipped as v0.21 after easement-floor rewrite._
