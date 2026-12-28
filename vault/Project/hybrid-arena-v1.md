# Hybrid arena generator v1 (from-scratch rewrite)

Lab: `src/dungeonHybrid/` · `npm run dev:hybrid` · ship path unchanged.

## Merge goals

| Keep from mapgen | Keep from aframe | Hybrid must shine |
|------------------|------------------|-------------------|
| Organic freeform footprints + pillar pockets | Multi-story stack + wall rise policy | **No square extrudes** |
| Dense room outline language | Math-conservative `computeBevel` | **Everything is a room** |
| | 5-segment parabolic joins | Gapless 5u melds along freeform edges |

## Pipeline

```
seed
  → per-story organic open rooms (blob + eccentric plan)
  → nearest graph across any story (MST + nearest + short chords)
  → winding cubic S-curve corridors (y→yEnd when floors differ)
  → densify rims; floor + wall extrude (local Y along spine when sloped)
  → present: one unified ExtrudeGeometry mesh
```

## Everything is a room

| Kind | How |
|------|-----|
| `clearing` / `cave` | Organic pad |
| `corridor` | Bezier spine; `yEnd` when connecting different floors |
| `pillar` | Disabled (mid-room plateaus banned) |

No cliffs. No second pathway type. `floors[]` / `corridors[]` empty.

## Anti-goals

- No `rectShape` floor/wall pads
- No AABB clearing extrudes
- No a-box hall planks
- No grid-stamped floor-mass contours
- Ship `DungeonGenerator` / shell unchanged
