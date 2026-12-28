# Shell / floor contract (freeze) — v0.20

**Status:** binding until a named revision.  
**Goal:** stop patch-stack thrash. One shape. Two pipelines. No heroics.

---

## Geometry (immutable knobs)

| Symbol | Value | Meaning |
|--------|------:|---------|
| `JOIN_RISE` | **1 m** | A height above floor / below pad |
| `JOIN_RUN` | **1 m** | Face → curtain **B** plan run |
| `JOIN_POW` | **5** | Cove: `y = floor + rise · u^5` |
| `JOIN_FILL_RUN` | **= JOIN_RUN** | Alias only — never 1.18 again |
| `FLOOR_SHELL_CLIP` | **= JOIN_RUN** | Floor outer edge = B |
| `PLAN_MIN_WAVELENGTH` | **3 m** | Free-plan undulation floor — walls cannot fold tighter |
| `PLAN_MIN_TURN_R` | **≥ λ/2 (1.5 m)** | Turn radius from wavelength (anti self-intersect) |

**Section (every free-plan lip):**

```
face (free-plan) ──1m / 1m / u⁵──► B on walk/pad floor
wall:  also WALL_HEIGHT panels above low A
cliff: dual B (low walk + high pad) + freefall face between A peaks
```

- **n** = free-plan outward for cliffs (toward low); into walk for walls.  
- **B** = face + n_into · JOIN_RUN (per column).  
- **Floor outer boundary** = free-plan **B curve**.  
- **Floor fill** = **inward** from B into the pad (not center-fill then outward).  
- **Apron** owns [face, B]. Floor does not live in that band.

---

## Pipelines (exactly two)

### 1) Shell (skirts + faces)

```
collectWallRawEdges → freePlanPath → resolve columns
  → densify curves → soften cliff ends → extrudeShell
```

- Floor **never** calls densify / resolve.  
- Materials: `arena-shell-wall` | `arena-shell-cliff`.

### 2) Floor (tops)

```
collectFloorClipLips (free-plan panels → B segs only, CHEAP)
  → cell tops → snap apron-side verts onto B → keep pad interior
```

- **Forbidden in floor build:** densify, resolve columns, contact strips, dual free-plan rebuilds.

---

## Kill list (do not reintroduce)

| Dead idea | Why |
|-----------|-----|
| `JOIN_FILL_RUN = 1.18` overshoot | Broke B flush; knobs are 1×1 |
| Floor densify + shell column rebuild | Perf death |
| Per-vert free-plan project on all cells + multi-lip average | Hollow pads / jagged exterior |
| Dense B contact strip mesh | Perf + double geometry |
| Axis-only 1m inset as the *only* B | Ignores freeform curve |
| Center-fill then grow outward to B | Wrong topology |
| Dual angled apron fans / panel-average seamNx | Disconnected skirts |
| White freefall filler / floor rims in live `buildArenaMesh` | Visual noise |
| Map-edge freefall cliffs | Walls only on OOB |

**Quarantine (tests / legacy only — not live arena):**  
`floorRimMesh`, heavy `shellVertical` presentation aliases, `blendCliffWallTransitions` name.

---

## Acceptance (must stay green)

1. `JOIN_RISE === JOIN_RUN === JOIN_FILL_RUN === FLOOR_SHELL_CLIP === 1`  
2. Wall/cliff mesh emits mid-cove + near-B verts (apron exists).  
3. Floor build: solid walk centers; **no** shell densify in floor path.  
4. Floor build stays cheap (O cells + O free-plan panels), not O(densify).  
5. Gen seeds still emit shell + floor without black meshes.

---

## When you may change this

Bump a **named** contract revision (`shell-contract-v0.21.md`) and update goldens in the same PR.  
No drive-by rewrites of floor ownership mid-feature.

---

_Restored 2026-07-16 after easement/floor thrash. Ship point: v0.20.0 lineage._
