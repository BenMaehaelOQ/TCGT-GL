# Hy4 — corridor-first hybrid

**Pipeline order (the hy3 room-first problem, inverted):**

```
1. Place junctions per story          (graph nodes)
2. Grow open rooms at junctions       (rooms at intersections)
3. Connect junctions: flat MST + adjacent-story slopes
4. Dense rims @ RIM_SAMPLE_STEP
5. Mesh: floor prism / loft + wall 5u cove (hy3 extrude/bevel)
   - **Only rule:** wall on every densified segment whose exterior **touches void** (Y-slab)
   - Connections open when exterior hits corridor/neighbor floor — no mouth geometry
   - Continuous rails; no meet-clip; no edge-split tooth gaps
```

Corridors are planned **before** rooms exist as obstacles. Slopes never have to
meander around pre-placed pads — rooms sit on the corridor endpoints.

Lab only — does not change ship mapGen/shell, `dungeonHybrid`, or `dungeonHy3`.

## Run

```bash
npm run dev:hy4
# http://localhost:5173/hybrid4.html?seed=42
```

Keys: **R** reseed · **N** next · **WASD** fly · mouse look

## Slope rules

- **Fixed width:** `SLOPE_WIDTH_M = 3` end-to-end (no curvature pinch)
- **Clearance at path drawing (gen only — mesh does not fix paths):**
  - **XZ ≥ 3m** between non-local samples
  - **Y ≥ 3m** if XZ &lt; 3m
  - Grade body winds like flat halls (`windingWaypoints`); Y follows arc length
- **Flat tails:** `centerA → freeRimA → grade → freeRimB → centerB`
  - Grade only between free outer rims (`gradeT0…gradeT1`); landings flat at room Y
  - Mouths on free rims (no Y-stack under mouth); grade body is **wind void**
  - **3m walkable void** on the graded body: if |pathY − roomY| &lt; 3m, plan ≥ 3m outside that pad
  - Fixed width; mesh only densifies + seats

## Seating (hy3)

```
room.y / storyY     = floor TOP (walk)
floor mesh mid      = floorTop − FLOOR_H/2
wall bottom         = floorTop − WALL_FLOOR_OVERLAP
5u join dihedral Y  = floorTop
```

## Tests

```bash
npx vitest run src/dungeonHy4
```

## vs hy3

| | hy3 | hy4 |
|--|-----|-----|
| Order | rooms → connect | **junctions → rooms → corridors** |
| Slopes | wind between pads (can cut/tour) | compact spiral on free graph |
| Extrude / 5u / bevel | densified rim shells | same |
| Open rooms | blob pads | blob pads **at junctions** |
