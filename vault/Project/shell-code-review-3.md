# Strict code review #3 — post B1–B6 staged branch

**Scope:** staged shell/cliff/gen work (~+4.6k / −0.8k, 28 files)  
**Tone:** you said “uhhh… uhhmm…” — this treats that as correct instinct.

---

## Verdict: **still not approved**

B1–B6 made the branch *less of a lie*, not *done*.

What actually landed:
- Core modules staged (B1)
- Cleaner join union + wall/cliff column kinds (B2 partial)
- Shared fillet clamp + face-top-not-above-pad intent (B3 partial)
- Ring maps for wall gaps (B4 real)
- A seal *test* (B5 weak)
- `shellColumns.ts` exists (B6 theater)

What did not land:
- One path→column pipeline
- Seal contract as architecture
- Honest failure when geometry cannot extrude
- A PR sized for review

Tests green ≠ architecture clean ≠ looks good in the viewport.

---

## 1. Missed judo — dual factories still dual

| Module | Lines | Role |
|--------|------:|------|
| `shellExtrude.ts` | 288 | Real extruder — keep |
| `shellColumns.ts` | **35** | Only `wallColumnsFromWeld` |
| `arenaCliffs.ts` | **745** | Still owns edge collect + free-plan + height sample + taper + normal flip + section + mesh wrap |
| `arenaWallLoops.ts` | 568 | Still owns edge collect + free-plan + weld + gaps + mesh wrap |
| `floorRimMesh.ts` | 396 | Third extruder, own bucket language |

B6 asked for column resolvers that **kill** dual factories. What shipped is a 35-line wall mapper and a renamed `resolveCliffShellColumns` still living in the 745-line cliff god file.

**This is rearrangement, not simplification.**  
`shellColumns.ts` does not earn its keep as a “shell column layer.” Either put both resolvers there (and slim cliffs) or delete the file and keep the helper next to walls.

---

## 2. Weld “invariant” is partly tautological

```ts
// resolveCliffShellColumns
oYHigh: faceTop + R, // exact weld; equals yHiEff when faceYs invariant holds
```

Then extrude checks `padFilletWeldOk(faceTop, oYHigh, R)` which is  
`faceTop + R ≈ faceTop + R` — **always true by construction**.

That does not prove the pad matches the **sampled walk height** (`yHiEff`). If face math drifts, the test still passes and the fillet still “welds” to a fictional pad Y.

**Real invariant:**
```ts
oYHigh = yHiEff  // sampled pad
faceTop = oYHigh - clampPadFilletR(R)
// assert |faceTop + R - yHiEff| < eps
```

Right now the assert is a self-check, not a product check.

---

## 3. Silent empty extrude = see-through holes

```ts
if (c.ys.length !== ringN) return empty;
if (c.kind === 'cliff' && !cliffWeldOk(c)) return empty;
// ... later no indices → mesh null
```

When columns are inconsistent or “weld fails,” the whole path produces **no mesh** and the floor is still inset for hard drops → **sky holes**. That matches the “uhhh” viewport energy.

Prefer:
- split path at bad columns, or
- refuse with a dev assertion / budget log, or
- fill a minimal fallback face

Silent `mesh: null` on a path that had edges is a **design bug**, not a graceful early-out.

---

## 4. Spaghetti residual in `resolveCliffShellColumns`

Still one long loop with:
- normal flip magic `0.15`
- taper skip `0.05`, loft min elsewhere `0.08`
- `continue` on height fail (drops columns → gaps)
- `lastH` paper-over
- double `clampPadFilletR` (once in `cliffHighFilletR`, again on push)

Named policies would help, but the deeper issue is **column drop without path split**.

---

## 5. Seal test is a coverage wish, not a seal

The new test checks: raw edges exist, columns exist, some vert near edge mid-height.

It does **not** check:
- continuous floor inset size vs FACE_INSET vs fillet run
- no open air between floor mesh and cliff mesh
- closed manifold / gap area

So B5 is “we have a test file line,” not “hard drops cannot be see-through.”

---

## 6. PR shape / size

| Signal | Value |
|--------|------:|
| Staged files | 28 |
| Insertions | ~4600 |
| Domain mix | mapGen connect/stamp + presentation shells + vault essays |

This is multiple PRs smashed into one staging area:
1. free-plan + min turn R + UV
2. ShellSpec extrude
3. cliff high fillet fix
4. mapGen forced ledges / S-curve

Hard to review, hard to bisect, easy to ship broken gen with “mesh” labels.

**Split before merge** if you care about recoverability.

---

## 7. Thin abstractions / identity leftovers

- `CLIFF_JOIN_*` still re-exported “for older tests” — tests should import `JOIN_*`
- `buildVerticalFloorRimPaths` = alias of `buildCliffPlanPaths` — one name
- `export { clampPadFilletR, padFilletWeldOk }` from shellExtrude re-exports wallFloorJoin — pick one home
- `shellColumns.ts` as a “layer” with one function — premature package

---

## 8. What is actually good

- `extrudeShell` as the loft entry + ring maps (B4) — solid
- `ShellHighJoin = 'none' | 'padFillet'` — correct simplification
- Drop-only cliffs, outer-rim walls — product-correct
- `freePlanPath` ownership of curve policy
- Plan-arc U + local UV collapse tests
- High join *direction* (pad fillet, not roof ramp) — right
- Face top no longer forced *above* pad in `cliffVerticalFaceYs` — right intent
- Modules staged so the branch is not a ghost (B1)

---

## 9. Approval bar (updated)

| # | Status | Notes |
|---|--------|--------|
| B1 staged modules | **Done** | |
| B2 total column types | **Partial** | kinds good; cliff still optional-ish via silent continues |
| B3 weld invariant | **Partial / fake** | tautological `oYHigh = faceTop+R` |
| B4 ring maps | **Done** | |
| B5 seal | **Not done** | test is proximity only |
| B6 extract factories | **Not done** | cliffs still 745; shellColumns is a napkin |

**Presumptive blockers for merge:**

1. **oYHigh = sampled pad**; faceTop derived; assert real delta  
2. **No silent path death** — inconsistent columns must not erase a whole lip  
3. **Move `resolveCliffShellColumns` out of arenaCliffs** (or kill shellColumns)  
4. **Split PR** — gen vs mesh  
5. **Viewport gate** — one seed screenshot checklist (no roof ramps, no swiss cheese on terrace) before “done”

---

## 10. Bottom line

You are right to go “uhhh.”  

The branch fixed the *wrong high join equation* and *started* a shell model. It then papered review items with:

- a 35-line “columns” module  
- a self-satisfied weld assert  
- a seal test that doesn’t seal  
- a 745-line cliff file still doing everything  

**Do not approve.** Next real work is not more vocabulary — it’s:

1. honest pad height + weld  
2. path integrity when sampling fails  
3. one column factory home  
4. smaller PR units  
5. look at the actual game and fail CI if the terrace is air

---

_If the game still looks like ice shards and sky holes, trust the eye over the green test count._
