# Shell pipeline rewrite (one path)

**Date:** 2026-07-16  
**Status:** live

## Model

```
lips → free-plan → resolve (classifyLip once)
  → finalizeShellColumnPaths once
  → extrudeShell (face + floor aprons)
  + outer rim face-only
```

| Stage | Owns |
|-------|------|
| `collectWallRawEdges` | placement edges |
| `buildWallFreePlanPaths` | free-plan polylines |
| `resolveWallSkirtColumns` | sample → column via `classifyLip` |
| `finalizeShellColumnPaths` | densify · snap · bridge · morph · root · unify (**once**) |
| `extrudeShell` | face loft + 1×1 u⁵ aprons only |

## Deleted / killed

- Side easement fins (`shellSideEasement`)
- Double soften/root stamp loops in extrude entry
- Multi-pass “fix layer” spaghetti as the control flow
- Hard cliff|wall face loft (vertical fins) — replaced by power blend

## Cliff ↔ wall faces

`blendCliffWallColumn` + densify insert on section boundaries:

- Plan: lerp cliff→wall, bow **out toward wall walk** (never into cliff)
- Freefall normals: stay cliff outward (no mid flip that folded into face)
- Dig collapse: power-keep for angled freefall→wall
- Wall ↔ floor: 1×1 u^pow apron
- Playable walls: **floor→A only** (no WALL_HEIGHT sky towers outside freefall)

## Deleted probes

- `solidFaceCloserThanDrop` / no-cliff-on-wall-edge demotion (extra wall rings outside playable dig)

## Adaptive snap (`shellSnap.ts`)

| Snap | Behavior |
|------|----------|
| **Cliff group far faces** | Cluster freefall columns → E/W/N/S bbox faces → connect each face to nearest outward wall (adaptive dist from dig) → micro-paths → tilted skirts |
| **Floor↔wall ramp** | Pad B-snap radius scales with local slope intensity; Y stays plane (coverage) |

## Files

- `shellClassify.ts` — pure wall / cliff / rim policy
- `shellSnap.ts` — co-located + cliff far-face + ramp helpers
- `shellPaths.ts` — finalize orchestration
- `shellExtrude.ts` — face/apron/tilted skirt loft
