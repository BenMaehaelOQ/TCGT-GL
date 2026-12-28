# Hybrid dungeon lab

Freeform multi-story arena: **organic mapgen plan language** + **aframe multi-story rise** + **freeform ExtrudeGeometry** + **5u parabolic joins**.

Lab only — ship `DungeonGenerator` / shell / mapGen generate are unchanged.

## Run

```bash
npm run dev:hybrid
# http://localhost:5173/hybrid.html?seed=42
```

Keys: **R** reseed · **N** next seed · **WASD** fly · mouse look

## Everything is a room

| Kind | Outline | Mesh |
|------|---------|------|
| `clearing` / `cave` | `denseRoomOutline` | floor prism + floor-edge wall extrudes |
| `corridor` (flat) | winding rim | floor = wall→wall loft along multi-bend spine |
| `corridor` (vertical) | same + `yEnd` | same loft; Y level across width, slopes along run |
| `pillar` | disabled | — |

Links = **nearest graph across any story** (MST + nearest + short chords).
Cross-story mouths set `y`/`yEnd`. Spines are multi-waypoint Catmull-Rom (not single chord bulge). One mesh pipeline. No cliffs.

```
1. Connect open pads by nearest XZ (any story); wind waypoints A→B
2. Sample plan curve at RIM_SAMPLE_STEP (equal arc-length segments)
3. Corridor floor = wall→wall loft strips (level L/R, Y slopes along spine)
4. Wall extrude: same plan-path ExtrudeGeometry + bevels as flat rooms, then
   **Y-shear** along the edge so lip/cove/wall track floorTopA→floorTopB
```

Floor sides and wall extrudes share segment length. Door gaps open mouths.

## Seating contract (XYZ)

```
storyY / clearing.y     = floor TOP (walk surface)
floor mesh mid          = floorTop − FLOOR_H/2
wall yBot               = floorTop − WALL_FLOOR_OVERLAP
5u join Y               = floorTop
```

## Tests

```bash
npx vitest run src/dungeonHybrid
```
