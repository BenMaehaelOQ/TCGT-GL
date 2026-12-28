# mapGen baseline (hard fail) — reverse-engineered from ship output

**Status:** binding for presentation + topology floors.  
**Date:** 2026-07-16  
**Freeze seeds:** `1, 7, 42, 99, 123`

## Source of truth

Current `generateMapGenDungeon` → free-plan shell (`extrudeAlongWallFreePlan` + `appendWalkPadFloorToShell`) is the baseline. Soft “improvements” that open holes or stack walls must fail CI.

## Modules

| File | Role |
|------|------|
| `src/world/mapGen/baseline.ts` | Topology floors + knob freeze |
| `src/world/mapGen/geometryAudit.ts` | Missing pads / freefall lips / double walls |
| `src/world/mapGen/baseline.hard.test.ts` | Hard-fail vitest (throws) |

## Hard fails

1. **Topology** — `shipOk`, min walk ≥ 400, multi-level, grid identity  
2. **Missing floor** — walk-center pad coverage ≥ 98%  
3. **Missing freefall shell** — lip midpoints need nearby wall/cliff verts  
4. **Double-layered walls** — coplanar vertical face bins with excess area  

## Run

```bash
npx vitest run src/world/mapGen/baseline.hard.test.ts
```
