# A-Frame multi-level dungeon lab

Clean restart: socket-growth floors stacked on Y, **ExtrudeGeometry** walls.

## Wall height rules

1. **Default** — walls extrude up to the next floor top (`STORY_RISE`). Top story uses `PARAPET_H`.
2. **Jump-up rims (every layer)** — if a player can run under this landing (lower solid under the cell) **or** approach on lower walkable from any side, this upper cell emits **no** walls so every run-under is a jump-up opportunity.
3. **Vertical neighbor / stacked facade** — per face column `(gx,gz,facing)`, the **lowest** exterior owns one continuous wall. Any higher exterior on that face is suppressed; the owner pierces those stories’ wall bands (works across void stories too).
4. **Void climb (all empty levels)** — if there is no floor above a wall cell, the wall keeps rising through **every** empty story until it hits a non-pierced floor or the top of the dungeon (include top parapet).

```
basement  ████
          ║ climbs void ground + void upper → full multi-level extrude
ground    ····  (void)
upper     ····  (void) / or ████ stops climb at floor top
```

## Levels

| `levels` | Stories |
|----------|---------|
| 3 (default) | basement (−1), ground (0), upper (+1) |
| 2 | ground (0), upper (+1) |

`STORY_RISE = 4m` between floor bottoms.

## Run

```bash
npm run dev:dungeon
# http://localhost:5174/dungeon.html?seed=42
# http://localhost:5174/dungeon.html?seed=7&levels=2
```

Keys: **R** reseed · **N** next seed · **WASD** fly · mouse look

## Layout

| File | Role |
|------|------|
| `generate.ts` | Socket growth + multi-level stack |
| `walls.ts` | Wall height + stacked ownership |
| `extrude.ts` | ExtrudeGeometry floors/walls + parabolic surface joins |
| `scene.ts` | Mount floors + walls + corner joints |
| `modules.ts` | Room / corridor catalog |
| `shapes.ts` | Solid map + exterior edges |

No stairs in this slice — floors + wall policy only.
