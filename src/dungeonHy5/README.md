# Hy5 — single-deck floors + void-neighbor walls (lab)

**Access:** `npm run dev:hy5` → `/hybrid5.html?seed=42`

## Idea

**One corridor model, one floor deck, one wall gate.**

1. **Corridor** — center → freeRim → free-run → freeRim → center. Y = y(s) only (flat tails, grade on free-run; never across width).
2. **Floors** — full open pad prism (no pad−corridor CSG); full corridor ribbon loft (not grade-only).
3. **Walls** — void-neighbor only. Hang **down** only from **open room** rims onto a **room pad** below (not corridor tails/free-run; any positive drop). Doorways 2.5m×2.5m. Corridors never hang. Otherwise **up** to nearest ceiling or 3m parapet. Shell **`HY5_WALL_T` = 1m**; densify **`SEGMENT_M` = 1m**. Free ends: flat collision faces only (no visual semicylinders).
4. **Ramp endpoints** — y/yEnd and landings pinned to linked open pad Y.
5. **Path** — hy4 IR for graph; hy5 applies freeRim snap + single path densify.

Mouths open because coplanar foreign floor voids the wall edge. Ramps are first-class deck members, not a second wall system.

## Files

| Path | Role |
|------|------|
| `generate.ts` | hy4 IR + freeRim snap + single-path densify |
| `path.ts` | one corridor model → stations + outline |
| `floorDeck.ts` | single deck: surfaces + edges; void-neighbor gate |
| `mesh/floors.ts` | open pad prisms + full corridor ribbon lofts |
| `mesh/walls.ts` | void → hang (room pad + 2.5×2.5 doors) or up-to-ceiling / parapet |
| `mesh/build.ts` | merge → one mesh |
| `experiments/union.ts` | experimental grid union; unused by live walls |

Hy4 remains at `/hybrid4.html` for comparison.
