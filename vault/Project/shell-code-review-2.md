# Strict code review — shell / cliff unreleased branch

**Date:** 2026-07-15  
**Scope:** uncommitted + untracked world mesh work (ShellSpec, free-plan, cliffs, walls, gen ledges, UV)  
**Bar:** ambitious maintainability — not “does it mesh.”

---

## Verdict: **conditional — do not ship as-is without the blockers below**

Real progress since review-1:

- Shared `extrudeShell` / `ShellSpec` (correct judo direction)
- Drop-only cliff paths (no wall ice co-location)
- Plan-arc U on walls, `PLAN_MIN_TURN_R`, local UV collapse tests
- High lip fixed toward pad fillet (no wall-up roof ramp) *in intent*

Still not at the structural bar: incomplete ShellSpec ownership, brittle contracts, untracked core modules, stale dual-join vocabulary, floor/cliff seal still undefined.

---

## 1. Blocker — core modules are **untracked**

`git status` shows modified tracked files, but the new spine of the architecture is **?? untracked**:

| Path | Role |
|------|------|
| `src/world/shellExtrude.ts` | ShellSpec / extrudeShell |
| `src/world/freePlanPath.ts` | free-plan language |
| `src/world/floorRimMesh.ts` | floor rims |
| `src/world/meshTexturing.ts` | UV invariants |
| `src/world/mapGen/heightProfile.ts` | S-curve heights |
| matching `*.test.ts` | |

**Ship without these and the branch is nonsense.** Treat as release blocker: add + commit with the rest, or the PR is incomplete.

---

## 2. Structural — ShellSpec is half-adopted

### What improved
- Wall and cliff **loft loops** both call `extrudeShell` — one place for face bands + joins.
- Path collectors no longer reimplement strip meshing.

### What did not improve enough
Three presentation systems remain:

| Layer | Still owns |
|-------|------------|
| `arenaWallLoops` (~593) | edge collect, free-plan, weld columns, **convex gap wedges**, mesh wrap |
| `arenaCliffs` (~740) | edge collect, free-plan, **height/normal/taper column build**, mesh wrap |
| `floorRimMesh` (~396) | separate bucket language, own loft, horizontal UV |

`shellExtrude` is ~280 lines and clean. The **column factories** are still two fat, divergent pipelines. That is the remaining dual-extruder problem — moved one level up, not deleted.

**Code judo:** one `resolveShellPath` pipeline:

```
raw edges → free-plan panels → column samples (policy) → ShellSpec → extrudeShell → BufferGeometry
```

Policy only differs by:

- wall: outer-rim solid edges, section = base/A/top, join low only, optional gap wedges
- cliff: drop edges, section = face Ys + pad fillet, join low + padFillet

Today wall and cliff re-derive free-plan spacing, region cave/surface, FACE_INSET, plan-arc U, THREE mesh packaging independently.

---

## 3. Type / contract mess on joins

```ts
ShellHighJoin = boolean | 'padFillet' | 'none'
// true → padFillet, false → off, 'none' → off
```

That is three ways to say two things. Delete boolean alias:

```ts
high: 'none' | 'padFillet'  // walls: 'none'
```

`ShellColumn` is optional soup: `taper?`, `oYHigh?`, `joinLowRing?`, `joinHighRing?`, `highFilletR?` with silent defaults in extrude (`?? 0`, `?? ringN-1`, `?? ys[r]+R`). Those fallbacks **paper over incomplete columns** — e.g. `oYHigh ?? ys[r0]! + R` invents pad height from face top + R, which is the inverse of the intended invariant (face top = pad − R).

**Make column construction total:** required fields per join mode, or discriminated unions:

```ts
type WallColumn = { kind: 'wall'; ...; oYLow: number; joinLowRing: number }
type CliffColumn = { kind: 'cliff'; ...; oYLow; oYHigh; highFilletR; joinLowRing; joinHighRing }
```

---

## 4. High face / fillet weld can still desync

`cliffVerticalFaceYs` can force:

```ts
if (highFace < lowA + CLIFF_FACE_STEP) highFace = lowA + CLIFF_FACE_STEP;
```

That can push face top **above** `yHi − filletR`, while `appendHighPadFillet` still welds assuming face Y = `yHi − r`. Short cliffs get a **broken weld** (face vert ≠ fillet endpoint).

Also `appendHighPadFillet` clamps `r = max(0.35, min(R, …))` independently of `cliffHighFilletR` — dual sources of truth for R.

**Invariant to enforce in one place:**  
`faceTopY + filletR === padY` (within ε), or extrude refuses.

Toy tests only check `maxY ≤ STORY_RISE`; they do not check face-top ↔ fillet endpoint distance on real short drops.

---

## 5. Brittle wall coupling to extrude layout

```ts
// arenaWallLoops — reconstruct A-ring after extrude
aIdx.push(vi + 1); // assumes wallShellRings = [base, A, top]
vi += shellCols[i]!.ys.length;
```

If `wallShellRings` ever gains a ring, convex gaps silently weld the wrong vert.  

**Fix:** `extrudeShell` returns per-column ring index maps, or gap wedges take `joinLowRing` indices from the column model — not magic `+1`.

---

## 6. Stale docs / identity aliases

`arenaCliffs.ts` header/comment still claims:

> Top and bottom both use appendWeldedJoinApron.

High is pad fillet. Update or delete.

`CLIFF_JOIN_RUN/RISE/POW` are pure aliases of `JOIN_*` — tests assert identity. That is a thin wrapper earning nothing; use `JOIN_*` or re-export once from shell/join module.

---

## 7. Spaghetti residual in column sampling

`cliffPathToShellColumns` is still a long imperative loop with magic thresholds:

- taper `< 0.05` skip, loft min `0.08`
- normal flip if dot `< 0.15`
- `Math.max(0.08, taper)` face height
- `lastH` silent continuation

These belong in named policy helpers (`columnTaperPolicy`, `resolveOutwardNormal`) or the column builder becomes unreadable and untestable in isolation.

Same class of issue: wall still embeds full free-plan chain construction instead of calling a shared `buildFreePlanFromEdges(raw)`.

---

## 8. Floor / cliff seal (see-through) — **architectural gap, not a polish bug**

`ArenaMesh` order: continuous floor (inset hard drops) → rims → cliffs → walls.

There is **no shared seal contract**:

- How large is floor inset vs FACE_INSET vs fillet run?
- Who owns the pad lip plan curve (rim vs cliff high fillet)?
- What happens when column sampling drops mid-path?

Until that is a typed invariant (“every hard-drop edge has a continuous shell cover within ε”), see-through holes will keep returning. ShellSpec alone does not fix coverage.

**Recommended:** drop-edge set is the single source of truth; floor inset = f(that set); cliff columns required 1:1 with free-plan samples (no silent `continue` without splitting the path).

---

## 9. File size

| File | Lines | Note |
|------|------:|------|
| arenaCliffs | 740 | Under 1k; still too much for “path + section factory” |
| arenaWallLoops | 593 | Better after extrude extract |
| freePlanPath | 497 | OK |
| wallFloorJoin | 559 | OK; name still “wall” for shared join |
| shellExtrude | 279 | Good home |
| floorRimMesh | 396 | Third extruder |

No 1k breach. Do **not** grow `arenaCliffs` further — next features go into column resolver modules or shellExtrude.

---

## 10. What is good (keep)

- `extrudeShell` as single loft entry — right layer
- Drop-only cliffs; outer-rim walls
- `freePlanPath` ownership of RDP/Chaikin/min-R/panels
- Plan-arc U + `geometryVerticalUvCollapse`
- High join product direction: pad fillet, not mirrored wall apron
- Tests for maxY ≤ pad on toy terraces
- Gen S-curve / forced ledges separated from mesh (correct layer for hallway/clearing later)

---

## 11. Presumptive blockers (approval)

| # | Blocker | Action |
|---|---------|--------|
| B1 | Untracked core modules | `git add` shellExtrude, freePlanPath, floorRim, meshTexturing, heightProfile + tests |
| B2 | ShellHighJoin boolean union + silent column defaults | Discriminated join + total column types |
| B3 | Face top / fillet R dual clamp can desync | Single R + assert faceTop = pad − R |
| B4 | Wall A-index magic `vi+1` | Return ring maps from extrudeShell |
| B5 | No hard-drop seal contract | Spec floor inset ↔ cliff cover; fail tests on toy “open shell” |
| B6 | Stale CLIFF_JOIN / dual-appendWelded comments | Delete aliases or fix docs |

Non-blockers (next pass): fold wall/cliff free-plan prep; rename wallFloorJoin → shellJoin; floorRim onto ShellSpec later; mapGen stamp/connect size (separate review if needed).

---

## 12. Suggested order

1. Track + commit all shell modules (B1)  
2. Fix high-face / fillet R single source + weld assert (B3)  
3. Clean ShellJoin / ShellColumn types (B2)  
4. extrudeShell returns join indices; wall gaps use them (B4)  
5. Seal contract test: continuous floor hole + cliff must cover (B5)  
6. Only then: extract `resolveCliffColumns` / `resolveWallColumns` to shrink arenaCliffs/WallLoops

---

## Bottom line

ShellSpec is the right model and the dual loft delete was real. The branch still **preserves a lot of incidental complexity** (two column factories, optional-heavy columns, untracked spine files, no seal invariant). High pad fillet direction is correct; the implementation still has silent fallbacks that can reintroduce geometry bugs on short cliffs.

**Do not approve** until B1–B5 are addressed (B1 is non-negotiable for any merge).
