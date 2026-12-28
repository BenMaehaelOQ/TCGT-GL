# Code review — camera snaps + momentum / Y dual store

**Scope:** uncommitted mesh vertical authority, FighterBody plant, chase camera, training room + hy5 mesh arenas  
**Symptom (reported):** camera snaps in **training room** and **generated (hy5) maps**  
**Bar:** strict maintainability — do not approve “it mostly works” if the dual authority remains

---

## Verdict: **do not approve**

The Y-stick tightening is a real fix for multi-story thrash, but it leaves a **split contract** between lateral move and vertical seat. That split is exactly what produces camera snaps in both arenas. Chase cam is an innocent hard-follow of a thrashing feet Y.

---

## 1. Structural regression — slide plant-gate vs Y stick (blocker)

Two budgets own “can I stand here?”:

| Layer | Constant | ~value | Role |
|-------|----------|--------|------|
| `meshSupportWithinStep` / `meshSlideMove` | `MESH_STEP_BUDGET` | **2.6 m** | Grounded XZ accept |
| `resolveFeetAndHead` grounded seat | `MESH_GROUND_STICK` | **0.35 m** | Continuous Y contact |
| Walk intent / nav | `MAX_WALK_STEP_UP` | **2.4 m** | Gen + tile canStep |

**Flow today:**

1. Momentum integrates XZ → `slideMove` → mesh plant-gate allows destination if `|supportY − bodyY| ≤ 2.6`.
2. Same frame: `position.y += vy·dt` then `applyVerticalSolid` → grounded stick only if `|dy| ≤ 0.35`.
3. Walk onto a **0.9 m** training stair (explicitly under walk budget) or a hy5 freeRim / mouth joint: **XZ succeeds, Y fails stick → unground**.
4. Next frames: air-land catch / partial seat / re-ground → discrete ΔY.
5. `CombatLoop` → `chase.update(player.position)` hard orbit place → **camera snap**.

Training room north stairs: `rise = 0.9` (comment: “under MAX_WALK_STEP_UP”). That rise sits **inside the gap** `(0.35, 2.6]`. So the training room is a perfect repro for the dual store, not a one-off.

Hy5 continuous grade is usually fine frame-to-frame (sprint on 45° ≈ 0.13 m/frame < stick), but **discrete joints** (mouth seals, pad↔ribbon, wall crowns, story edges) still fire the same unground→seat path. Same bug class, both maps.

**This is not a camera bug.** `ThirdPersonCamera.update` is a pure 1:1 orbit. There is no camera “store” lagging the body. The dual store is **move authority vs seat authority**.

### Code judo (preferred)

Delete the dual meaning of “supported walk.” One of:

**A. Atomic seat with the slide gate (best)**  
If grounded slide accepted XZ because support is within `MESH_STEP_BUDGET`, vertical resolve **must** seat (or rate-limit seat) onto that support in the same policy family — not re-decide with a 7× tighter band.

**B. Three explicit bands (clear model)**  
```
continuous contact  → |dy| ≤ stick          (no unground)
walk step-up/down   → stick < |dy| ≤ walk   (rate-limited seat, stay grounded)
reject / air        → |dy| > walk           (unground; jump/land owns)
```
No silent fourth path. Constants named once; slide + resolve share them.

**C. Tighten slide to stick (wrong for product)**  
Would stop 0.9 m walk stairs and MAX_WALK_STEP_UP nav. Don’t.

Do **not** paper this with chase lag only. Lag masks snaps; the dual contract stays.

---

## 2. Missed simplification — heightfield reimplements mesh plant

`resolveFeetAndHead` is the mesh Y author. `FighterBody.applyVerticalSolid` then copies stick / airLandCatch / snapYToward for the heightfield branch (~70 lines).

Ship arenas (training + hy5) are mesh-authoritative; heightfield is the toy path. Duplicating the new policy there means every stick/catch tweak has two homes.

**Judo:** one pure function  
`seatOnSupport({ y, vy, supportY, wasGrounded, dt }) → { y, vy, grounded }`  
used by mesh resolve **and** heightfield. Mesh only owns *finding* supportY.

---

## 3. Spaghetti growth — more plant paths, same file

`FighterBody` is **1103 lines** (already >1k). This branch adds:

- `plantStunFeet` + `sampleLowestFloorY` + displace latches
- heightfield copy of seat policy
- still keeps `plantCache*` + `groundY` + `position.y`

Stun “below only” plant is justified (no crown snap). Putting it **inside** FighterBody grows the wrong file.

**Prefer:** `sampleFloorHeightBelow` already in `walkable` / `meshCollision`; body only calls + sets displace flag. Extract seat policy as above. Aim FighterBody back under ~900 by moving vertical solid out entirely (`bodyVertical.ts` or fold into meshVertical consumer).

---

## 4. Boundary smell — `groundY` as second Y store

`groundY` is updated on plant, used for void thresholds, stun fallback, and public `groundYSample`. It can diverge from `position.y` while airborne / partial seat.

Void test:

```ts
this.position.y < this.groundY - Math.max(12, this.groundY + 30)
```

is hard to reason about when `groundY` is “last support” not “authority Y”. Not the snap root cause, but it feeds dual-store confusion.

**Prefer:** one feet Y (`position.y`); lastSupportY only if needed for void; name it that.

---

## 5. Camera layer — honest hard follow (not the fix site)

```ts
// ThirdPersonCamera — every frame
this.cam.position.set(tx + …, ty + …, tz + …);
this.cam.lookAt(this.target);
// CombatLoop
d.chase.update(player.position, dt);
```

`_dt` ignored. No collision, no smoothing, no secondary target store.

LOS occlusion (`losShellRole` wall always-on / floor gated) is a **presentation** fix for opaque walls — orthogonal to snaps. Keep it; don’t mix “see-through” work into “feet Y continuous.”

---

## 6. Training room specifics

- Solid pad boxes (0 → topY) + 0.9 m walk stairs: step-up puts feet **inside** next prism until Y seats. Lateral occupy + plant-gate + stick all see different truths.
- Pads tagged `losShell` — fine for ghost tube; irrelevant to snaps.
- Reusing `hy5Collision*Mesh` dispose keys is a bit of name lying; OK short-term, better `collisionFloorMesh` alias once.

---

## 7. What is good (keep)

- Separating **walk step budget** from **multi-story stick** intent is correct — old `±MESH_STEP_BUDGET` Y stick was multi-meter teleport.
- `pickDiskSupportY(preferY)` kills uphill-face plant thrash (hold-jump).
- `airLandCatchMeters` for dive/fastfall is the right shape (velocity-aware land window).
- Ceiling after plant when falling (not before) is a real tunnel fix.
- Stun plant below-only + raincloud HP instead of void kill is product-correct.
- Unit tests for pure stick / snap / catch math are good — **missing integration tests for the dual-budget hole**.

---

## Required before approve

1. **One shared walk/seat policy** used by both `meshSupportWithinStep` (or post-slide seat) and `resolveFeetAndHead` so training 0.9 m stairs and hy5 walk joints never XZ-accept then Y-unground.
2. **Delete heightfield seat fork** — call shared `seatOnSupport`.
3. **Integration test:** grounded walk onto +0.9 m pad (training geometry or synthetic mesh); assert no unground, `|ΔY|` per frame ≤ walk seat rate (or single continuous seat), no multi-meter jump.
4. **Do not** land chase smoothing as the only fix.

Optional (same PR or immediate follow-up):

- Extract vertical solid out of FighterBody (file already past 1k).
- Kill `mesh ?? cannon` call sites; one field.
- Rename last-support cache so it isn’t a second feet Y.

---

## Approval bar (skill)

| Check | Status |
|-------|--------|
| No structural regression | **Fail** — dual walk/seat budgets |
| No missed dramatic simplification | **Fail** — shared seat + atomic policy visible |
| No file >1k growth without decompose | **Fail** — FighterBody 1103 + more plant |
| No spaghetti special cases | **Warn** — stun path OK, seat fork not |
| Boundary / dual store clean | **Fail** — step vs stick + groundY |

**Do not approve** until (1)–(3) land.
