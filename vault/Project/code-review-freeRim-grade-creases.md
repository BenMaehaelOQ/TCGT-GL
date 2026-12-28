# Strict code review — freeRim grade creases + mouth loft (v0.32.2–0.32.3)

**Scope:** freeRim grade joints, `floorTopAtT`, mouth loft clip, related path/mesh boundary  
**Commits:** `cffd46f` (mergeGeometries), `16e4a47` (mouth loft clip)  
**Measured:** seed 42, levels 3  

---

## Verdict

**Not approved as “joints are done.”** Mouth dual-skin was the right clip. FreeRim **grade creases are still by design** in the Y model — 22–40° C1 breaks on slopes — and that is the remaining foot-catch class at freeRim joints. Mouth clip does not address them.

Do not paper this with more mesh assembly. Fix or soften **`floorTopAtT`**.

---

## 1. Structural finding: crease is the grade model (blocker for walk feel)

### What the math does

```ts
// path/grade.ts — floorTopAtT
// flat ── g0 ── linear grade ── g1 ── flat
```

- **C0:** continuous Y (no step)
- **C1:** discontinuous — `dy/ds` jumps **0 → grade tan** at freeRim

### Seed 42 slopes (measured)

| corr | freeRun | grade | crease at freeRim (`|Δpitch|`) |
|------|---------|-------|--------------------------------|
| 23 | 5.87 m | ~40.4° | **40.45°** g0 and g1 |
| 24 | 11.97 m | ~22.7° | **22.67°** g0 and g1 |

- FreeRim **does** land on exact stations (`nearestDs = 0`) — not a sampling miss.
- freeRim is **in loft** after mouth clip.
- Flat corridors: crease 0 (no rise).

So the joint is a **hard dihedral in the walk surface**, not z-fight dual pad+loft. Mesh plant keeps tris with `|ny| ≥ 0.35`; a 40° ramp face is walkable and feels like a curb/knee when you hit the kink.

hy4 already documented the class of bug the other way:

> Y is applied by arc length later (**no plan kink ⇒ Y crease**).

Here the Y crease is **intentional** (piecewise linear grade). Plan is fine; Y is the kink.

### Code judo (preferred)

Replace hard piecewise-linear grade with a **C1 (or C2) blend at freeRim**, one place:

| Option | Idea | Pros | Cons |
|--------|------|------|------|
| **A. Ease band (recommended)** | Over `blendM` (e.g. 0.75–1.5 m) around g0/g1, ease `u` with smoothstep/Hermite so `dy/ds` ramps 0→grade | One function change in `floorTopAtT`; stations/walls/void rules keep g0/g1 meaning | Slightly shortens true-constant-grade mid; IR pitch budget must still hold mid free-run |
| **B. Fillet stations** | Keep linear grade; inject N samples that arc Y near freeRim | Local mesh fix | Duplicates grade law in densify + mesh; drifts from deck Y samples |
| **C. Accept crease + mask** | Plant eases pitch rate | Gameplay band-aid | Geometry still looks/feels creased |

**Do A in `path/grade.ts`.** Do not invent a second Y law in `floors.ts` / loft.

```text
y(s) =
  yA                          s ≤ g0 − b
  ease(yA → grade)            g0 − b … g0 + b   (or one-sided into free-run only)
  linear grade                g0 + b … g1 − b
  ease(grade → yB)            g1 − b … g1 + b
  yB                          s ≥ g1 + b
```

One-sided blend **into free-run only** (keep tails dead-flat to freeRim for void-neighbor mouths) is the safer mouth invariant:

```text
flat to g0 → ease into grade over blendM past g0 → linear → ease out before g1 → flat
```

Preserve: tails at pad Y; freeRim still the grade-band marker for pitch repair / void policy.

---

## 2. Mouth loft clip — OK behavior, wrong layer for path geometry

`loftStationsAtMouths` / `outlineExitArc` / `outlineEntryArc` / `stationAtArc` live in **`mesh/floors.ts`**.

That is path-plan geometry (arc along stations, outline exit). Canonical home is **`path/`** (next to `freeRim.ts` / `spine.ts`), with mesh only calling:

```ts
const loftSta = path.loftStations ?? loftStationsAtMouths(path, roomA, roomB);
extrudeRibbonLoft(THREE, loftSta);
```

**Better judo:** bake `loftStations` once in `applySinglePathGeometry` / `CorridorPath` so floors don’t re-find rooms + re-clip every mesh build. One owner, one sample list for loft.

### Spaghetti / branching in the clip

- `leaveA == null && enterB == null` full fallback
- one-null half-clip
- min-run expand then another full fallback
- dedupe inject

Works, but the null contract is muddy (`0` vs `null` vs `total`). Prefer an explicit result type:

```ts
type MouthBand = { s0: number; s1: number } | 'full-path'
```

Duplicate binary-search in exit vs entry should be one `outlineCrossArc(stations, cum, outline, 'leave' | 'enter')`.

### `lerpStation` Y vs `floorTopAtT`

Injected mouth samples lerp **Y in plan-arc**. Fine while mouths are flat tails. If flange ever reaches freeRim grade, lerp Y ≠ `floorTopAtT`. Canonical inject should set:

```ts
y: floorTopAtT(yA, yB, s, g0, g1)
```

not linear lerp of endpoint Y.

---

## 3. freeRim / grade path — dead weight and weak locks

### `freeRimGradeBand`

- `_rise`, `_tanCCap` unused — call-site lie. Delete params or use them.
- `arcSClosest` = nearest **spine sample**, not continuous arc projection onto segments. Seed 42 lucked into exact freeRim; denser/sparser spine can offset g0/g1 by up to ~half `SEGMENT_M`.  
  **Fix:** project freeRim onto spine polyline (segment closest point) → true arc fraction.

### Station pin after `floorTopAtT`

```ts
y: floorTopAtT(...)
// then again:
if (S.s <= g0) S.y = yA
```

Redundant with correct `floorTopAtT`. Keep one authority. If pin stays, it’s admitting float risk — document why or delete.

### No guaranteed freeRim station

Crease sits on a sample only when densify hits g0/g1. **Inject stations at exact g0/g1** after grade band lock (plan from spine + Y from `floorTopAtT`). Makes the joint explicit for loft, pitch repair, and tests.

---

## 4. mergeGeometries path (v0.32.2) — adjacent notes

- Custom prep strips attrs → official merge works — fine.
- Weld is not a solid join; don’t expect it to fix creases or dual skins.
- `assemble` reporting is fine; not the quality issue.

File sizes: floors 278, build 205, path/build 369 — **no 1k breach**.

---

## 5. What already matches (do not re-open as gaps)

- Void-neighbor mouths via deck (not pad CSG)
- freeRim past outline + `pastM` so grade starts outside pad
- Full path stations for walls/deck; loft-only clip for mesh
- Slope edge pitch ≤ ~45° on free-run rails (separate from freeRim **kink**)
- Mouth dual-skin deep pad loft = 0 after v0.32.3

---

## Priority actions

| # | Action | Layer | Why |
|---|--------|-------|-----|
| **P0** | Soften freeRim Y with C1 blend (into free-run, tails flat) | `path/grade.ts` `floorTopAtT` | **Done v0.32.4** — seed42 first-step 40°→6°, 23°→3° |
| **P0** | Inject exact freeRim stations at g0/g1 | `path/build.ts` | **Done v0.32.4** — `injectFreeRimStations` |
| **P1** | Continuous arc project freeRim → g0/g1 | `path/grade.ts` | **Done v0.32.5** — segment project `arcSClosest` |
| **P1** | Move mouth loft clip into `path/`; optional `path.loftStations` | path + floors | **Done v0.32.5** — `path/mouthLoft.ts` + bake |
| **P2** | `lerpStation` uses `floorTopAtT` for Y | floors or path | **Done v0.32.5** with mouth inject |
| **P2** | Drop dead `freeRimGradeBand` params; drop redundant Y pin if possible | path | **Done v0.32.6** |
| **P3** | Unify `outlineCrossArc`; DRY path build freeRim/stations | path | **Done v0.32.7** |

---

## Approval bar (post P0–P3)

| Check | Status |
|-------|--------|
| No structural regression from mouth clip | **Pass** |
| Crease class fixed | **Pass** — C1 ease v0.32.4 |
| Path/mesh boundary clean | **Pass** — loftStations bake v0.32.5 |
| Dead/redundant grade API cleaned | **Pass** — v0.32.6–0.32.7 |
| Obvious code-judo taken | **Pass** |

Review stack complete for freeRim joints + mouth loft. Next foot-feel suspects (if any): wall lip edges at mouths, not grade Y.
