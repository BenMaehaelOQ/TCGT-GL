# Map ship path

**Live generator:** `generateDungeon` → `generateHy5ShipDungeon` (seed `training-room` → fixed training box).  
**Live present:** hy5 mesh from hy5 IR. hy5 IR still comes from the hy4 stack.  
**Collision:** `meshCollision.ts` (Rapier). `cannonCollision.ts` is a deprecated alias barrel.

mapGen is offline. Labs: `npm run dev:hy5`, leftover mapGen/shell tests via `npm run test:legacy`.

## Hard rules
1. **One seed identity** — no re-salt that desyncs present from nav.
2. **Present never re-rolls topology** — walls from the ship IR only.
3. **Walk budget owns ramps** — slide gate `MESH_STEP_BUDGET`; grounded contact stick `MESH_GROUND_STICK`.
4. **Plant window** — high casts without `bodyY` must still reach `lowestFloorY`. Deep-hit reject only when the caller passed a real `bodyY`.
5. **No tunnels / no basements** — see `no-tunnels.md`, `no-basements.md`.

## Keep for tests only
`dungeonLayout` / `dungeonVertical` carve stack and mapGen shell labs still have unit tests; they are not the ship generator.
