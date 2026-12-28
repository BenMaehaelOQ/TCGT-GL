# Organic walls / anti-demo-box hipshot (2026-07-14)

Burned the 5× RAM clearance. Goal: stop looking like a chunk graphic demo box — diagonals, angles, peek volume. Rollback is git.

## Changes (v1 hipshot + v2 anti-wave fix)

| Area | What |
|------|------|
| Shell budget | 20k → **100k** tris; clutter 24k → 48k |
| Walls **v2** | Halls = **straight chokes**; rooms = **one cove into solid only** (never into walk); soft diagonal corners; peek only on room faces |
| Floors | moderate ramp subdiv; harder short-cliff embankments |
| Pillars / structures / flora | denser peek clutter |

**v1 mistake:** multi-harmonic wall waves ate walk width — felt like you couldn't fit a body.  
**v2:** open clearings + clean hall chokes.  
**v3:** wall curves tied to **half floor slope** (22.5°). Collinear edges merge into long **straight** hall pieces or **wide** room curves; straights connect via fillets sized from the same tan budget.  
**v4:** circular-arc coves (constant curvature); dense samples (RAM ok); hall **mouths** curve into rooms/caves the same way; `ensureCaveEntrances` **loops** until underground pockets are reachable with ≥1 canStep entrance lip.  
**v5 (the actual point):** stop poly-bombing single-chunk wall coves. **Plan-scale quadratic Bezier halls** between **rounded rooms** (ellipse/circle/blob). Curve lives in the footprint (~¼–⅖ chord amp); wall mesh stays light.

Nav / heightfield / one-walk-Y untouched.

## Verify

```bash
npx tsc --noEmit
npx vitest run src/world/arenaWallLoops.test.ts src/world/arenaFloorMesh.test.ts src/world/presentationBudget.test.ts
```
