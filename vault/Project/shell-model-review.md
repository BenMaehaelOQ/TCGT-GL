# Code review — vertical floors / free-plan shells (unreleased)

**Bar:** strict maintainability + architectural judo. Behavior can improve; structure must get simpler, not just more special cases.

**Status update (ShellSpec landed):** wall + cliff vertical extrusion now share `shellExtrude.ts` (`ShellSpec` / `extrudeShell`). Path collectors build columns; one extruder lofts face + joins. `fromWall` deleted. Plan-arc U + min turn radius + local UV collapse tests are in. Floor rims still separate (horizontal lip language). Hallway/clearing remain gen topology only.

**Original verdict (kept for history):** do not treat pre-ShellSpec shape as done…

---

## 1. Structural regression: three shell extruders, one concept

| File | Role today | Lines |
|------|------------|------:|
| `arenaWallLoops.ts` | “wall” free-plan + vertical face + single join skirt | ~594 |
| `arenaCliffs.ts` | “cliff” free-plan + vertical face + **dual** join skirts | ~808 |
| `floorRimMesh.ts` | “floor lip” along same paths | ~397 |
| `freePlanPath.ts` | shared plan language (good) | ~343 |
| `shellMesh.ts` | bucket + face bands only | ~91 |
| `wallFloorJoin.ts` | apron math (good primitive, wrong name) | ~559 |

`ArenaMesh` still orchestrates: continuous floor → rim → cliff → wall. That is four presentation layers for one family of **shells**.

**Code judo:** one extruder.

```
ShellSpec = {
  path: PlanPt[]           // free-form plan
  kind: 'wall' | 'cliff' | 'floor' | …  // or better: section only
  section: ShellSection    // rings in local frame (rotation = tilt of vertical)
}
extrudeShell(spec) → ShellBucket
```

| Kind (user language) | Section |
|----------------------|---------|
| **Wall shell** | vertical face, **no top taper**, single floor→face join |
| **Cliff shell** | floor join → (optional slant) vertical face → high-floor join; free-form path may bend + slant |
| **Floor shell** | horizontal (existing continuous floor) |
| **Hallway** | gen topology: slope + **two** wall shells as choke (not a mesh type) |
| **Clearing** | gen topology: freeform bubble of connected wall shells (not a mesh type) |

Hallway/clearing belong in **mapGen graph language**, not mesh builders. Mesh only knows path + section profile.

This deletes:
- parallel column loops in wall vs cliff
- `fromWall?: boolean` (already always false on cliffs; still branched in `floorRimMesh`)
- `buildWallFreePlanPolylines` as a cliff co-location API
- dual-write of height sampling / normal resolution

`shellMesh.ts` should own extrusion. Today it is a 91-line buffer helper while the real shell policy is copy-pasted in two 500–800 line files.

---

## 2. Texture collapse — diagnosis (not just “add a constant”)

### 2a. Wall shells still use world-XZ U on vertical faces

`buildWallLoopMesh` calls `shellPushVert(bucket, x, y, z, v)` **without** plan-arc U.

Measured seed `1907453720`:
- wall tris ≈ 35.9k
- **pure-vertical panels with ΔU < 0.02: 176**

Global UV range still “passes” `geometryHasUsableShellUvs` because world-X varies across the whole mesh. **Local** faces look untextured / crushed. That is the classic bug `meshTexturing.ts` comments warn about — and walls still have it.

Cliffs fixed this path (`explicitU` + plan arc). Walls did not. So “random spots” that look dead are often **outer wall shell**, not cliff.

### 2b. Min turn radius is missing — user’s instinct is right

`freePlanPath` does RDP → Chaikin → resample. Chaikin softens corners but **does not enforce a minimum curvature radius**.

On a clean 90° two-arm path (arm = 2 cells), sharpest post-Chaikin turns land ~**R ≈ 1.8 m**, angle ~20° per panel. That is above `JOIN_RUN` (1 m) for gentle cases, but:

- Grid-chained walls with short legs produce **tighter** local R.
- Apron offsets along path normals by `JOIN_RUN` **self-intersect** when R ≲ run (offset curve folds).
- Cliff dual skirts (low + high) double the fold risk.
- Averaged column normals on a hairpin flip; `shellPushTri` drops zero-area or flips winding → dark / crushed patches.

Min turn radius should be a **plan invariant**, not a cliff-only patch:

```
PLAN_MIN_TURN_R = max(JOIN_RUN * 1.15, CELL_SIZE * 0.55)  // or similar
enforceMinTurnRadius(pts, R)  // circular-arc blend of corners sharper than R
```

Live **after** Chaikin (or replace Chaikin corner policy with arc-blend). Consumers must not reimplement.

Also: panel spacing must stay **≤ chord that samples the arc** so UV plan-U advances with true arc length, not shortcut chords that undersample turns.

### 2c. Texturing tests are weak (false green)

`geometryHasUsableShellUvs` only checks **global** uRange/vRange. A mesh can pass with hundreds of collapsed local faces.

Need **local** invariants, e.g.:
- per-tri: if geometric area > ε and face is near-vertical, require UV area / world area in a band
- or: fraction of vertical tris with ΔU < threshold must be 0

Without that, texture collapse will keep shipping.

### 2d. Column drop creates UV/plan jumps

Cliff builder `continue`s on bad height / low taper. Surviving columns stay consecutive in `cols[]` but can be **non-adjacent on the path**. Lofting them stretches UV and can pair bad normals. Prefer:
- keep column with lastH + mark `valid`, skip only loft edges where either end invalid
- or split path at gaps

---

## 3. Spaghetti / branching debt still present

- `fromWall` on `CliffPlanPath` — dead for cliffs, still special-cased in `floorRimMesh` (`!fromWall && …`). Delete the flag; rims take drop paths only or a typed shell kind.
- Height resolution: `sampleCliffHeights` / `nearestCliffEdge` / `lastH` / neighborhood — silent fallbacks paper over “this sample is not on a drop edge.” Prefer binding each panel to an edge segment once at path build.
- Taper gate was patched ad hoc (`fullRise` vs tapered rise, magic `0.05` / `0.08`). Organic tip fade should be **section parameter**, not if-noise mid-loop.
- Wall join wedges (convex gap) exist only in wall mesh; cliffs skip them — inconsistent shell joints at path bends.
- Naming: `wallFloorJoin`, `arenaWallLoops`, `arenaCliffs`, `CLIFF_*` constants that alias `JOIN_*` — vocabulary still says “wall/cliff” while product language is shell.

---

## 4. File size / layering

- `arenaCliffs.ts` ~808 lines — one more feature (slant, min-R, dual UV polish) and it crosses 1k. **Do not grow it.** Extract or replace with shared extruder first.
- `arenaFloorMesh.ts` ~796 — same pressure.
- Gen (`connect.ts` / `stamp.ts` + height profiles) is the right place for **hallway / clearing / ledge quotas**. Presentation must not invent topology kinds.

---

## 5. What is actually good (keep)

- Shared `freePlanPath` pipeline (spine → curve → panels) — correct ownership of plan language.
- `appendWeldedJoinApron` as the single easement primitive (run/rise/pow) — correct; rename toward `shellJoinApron` over time.
- Drop-only cliff edges (no walk→Wall ice extrusions) — correct product fix.
- Dual join on terrace face (low + high) — matches “cliff = floor shell taper in, vertical, taper out.”
- Outer-rim wall collection — clears interior corridor occlusion.

Keep these behaviors; stop growing parallel builders around them.

---

## 6. Target model (user vocabulary → code)

```
                    free-form path (plan)
                           │
              ┌────────────┼────────────┐
              ▼            ▼            ▼
         wall shell    cliff shell   floor shell
         (vertical,    (join-in →    (horizontal
          no top        face →        continuous)
          taper)        join-out;
                        slant OK)
              │            │
              └──── gen topology ────┘
                    hallway = slope + 2 wall shells (choke)
                    clearing = bubble of wall shells
```

**Rotation / slant:** section frame has a local up; cliff face need not be world-Y pure vertical — tilt in the plane of the path normal. Today face is pure vertical rings (`cliffVerticalFaceYs`). That blocks “vertically slanted and bent on a free form path.” Section should be a list of (n, y) or (offset_along_normal, height) rings, not hard-coded Y samples only.

---

## 7. Presumptive blockers (approval bar)

| # | Blocker | Action |
|---|---------|--------|
| B1 | No unified shell extruder — wall/cliff/rim remain three systems | Introduce `ShellSpec` + one extrude; migrate wall then cliff |
| B2 | Wall vertical UV still world-XZ | Plan-arc U on all vertical shells (same as cliff) |
| B3 | No `PLAN_MIN_TURN_R` in free-plan | Enforce in `freePlanPath` after curve; tests on 90° and hairpin |
| B4 | Texture tests only global UV range | Local vertical-face collapse metric; fail on wall + cliff meshes |
| B5 | `fromWall` + cliff/wall naming sprawl | Delete flag; rename toward shell as you touch files |
| B6 | Do not push `arenaCliffs.ts` past 1k | Extract before next feature (slant / min-R alone must not land as +200 lines mid-file) |

Non-blockers (do after model lands): hallway/clearing as gen types only; rename modules; thin `appendHighPadFillet` if dual join fully replaces it.

---

## 8. Suggested implementation order (smallest path that deletes complexity)

1. **`enforceMinTurnRadius` + plan-arc UV for walls** — fixes visible collapse without renaming everything.
2. **Local UV collapse tests** (wall + cliff) — locks the fix.
3. **`ShellSection` + extrude once** — wall section = base/A/top; cliff section = low join rings + face rings + high join rings.
4. **Delete cliff-specific column loop** / fold into extruder; `arenaCliffs` becomes path collector + section factory.
5. **Gen vocabulary** for hallway/clearing/ledge — no mesh forks.

---

## 9. Bottom line

Progress on mounds and drop-only cliffs is real. The branch still **fails the structural bar**:

- incidental complexity preserved (two extruders, dead flags, dual UV rules)
- texture collapse root causes known (wall XZ-U + missing min-R + weak tests) and not fully fixed
- user model (shell by path + rotation/section) is clearer than the code’s wall/cliff/rim split — **reframe to that model instead of bolting min-radius only into cliffs**

Approve only after B2+B3+B4 at minimum; B1 is the maintainability win that makes the rest stop thrashing.
