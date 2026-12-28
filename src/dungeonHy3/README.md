# Hy3 — clean hybrid rebuild

Rooms + corridors on the same plane and one story above/below.  
Wall extrudes from densified rims with **5u floor↔wall join** in the wall profile.

Lab only — does not change ship mapGen/shell or `dungeonHybrid`.

## Run

```bash
npm run dev:hy3
# http://localhost:5173/hybrid3.html?seed=42
```

Keys: **R** reseed · **N** next · **WASD** fly · mouse look

## Pipeline

```
1. Place open blob pads per story
2. Connect: same-story MST + adjacent-story bridges only (|Δstory| ≤ 1)
3. Corridor rooms with cubic wind spines; yEnd when stories differ
4. Dense rims @ RIM_SAMPLE_STEP
5. Mesh: floor prism / corridor loft + per-edge wall ExtrudeGeometry (5u cove)
6. Meet/mask mouths
```

## Seating

```
room.y / storyY     = floor TOP (walk)
floor mesh mid      = floorTop − FLOOR_H/2
wall bottom         = floorTop − WALL_FLOOR_OVERLAP
5u join dihedral Y  = floorTop
```

## Walk grade (inter-story)

```
MAX_WALK_SLOPE_DEG = 45   // same budget as ship MAX_FLOOR_SLOPE_DEG
minRun(rise) = rise / tan(45°)
```

- Same-story halls: nearest / MST (no grade constraint).
- Adjacent-story bridges: prefer pairs with enough plan run; spine winds until path length ≥ minRun.
- Mouth inset is clamped so short stacked pads cannot collapse chord to a shaft.
- Inter-story slopes use ribbon math:
  `P(s,w)=C(s)+n(s)·w`, `Y=y(s)` only, `w∈[-hw(s),+hw(s)]`.
  Min full width **3m**. Min centerline turn radius scales with width
  (`R ≥ hw / 0.32`) so bends stay walkable on both edges.

## Tests

```bash
npx vitest run src/dungeonHy3
```

## vs hybrid

| | hybrid | hy3 |
|--|--------|-----|
| IR | clearings + empty floors/corridors/walls | `rooms[]` only |
| Links | any story | same + adjacent only |
| Walk grade | not enforced | min run + ≤45° |
| Live mesh | unifiedMesh | same language, split modules |
| Dead paths | extrudeFree, doors IR, wallsPolicy | none |
