# AI Combat PR1–4 — Bug Review Findings

**Date:** 2026-07-11  
**Scope:** Rival AI locomotion on shared `FighterBody` after PR0–PR4  
**Focus:** Bugs / policy holes only (not architecture nitpicking)  
**Status:** Fixes 1–8 **applied** (2026-07-11). PR5 air-dodge **shipped** via `decideDodge` air branch.  

---

## Stack shipped

| PR | What | Key files |
|----|------|-----------|
| **PR0** | Shared body + intent | `FighterBody.ts`, `MoveIntent.ts` |
| **PR1** | Enemy on body | `EnemyController.ts`, `EnemyLocomotion.ts` |
| **PR2** | Jump-up / jump-down policy | `jumpReach.ts`, `decideJumpPulse` |
| **PR3** | Fast-fall (crouchHeld past apex) | `shouldFastFall`, `decideFastFall` |
| **PR4** | Ground roll | `enemyDodge.ts`, `decideDodgePulse` |
| **PR5** | Air-dodge | same pure `decideDodge` air path + body `dodgePressed` |
| **PR6a/b** | Sprint + crouch gait | `enemyGait.ts` — see `AI_COMBAT_PR6.md` |

**Out of scope for this doc:** generator / mesh polish.

---

## Verdict (post-fix)

Architecture is real (body owns FEEL; loco owns policy; pure helpers testable).  
Fixes 1–8 closed the PR1–4 holes; PR5 air-dodge reuses the same dodge policy + body path.

---

## P0 — Fix before calling AI combat solid

### 1. `movingThisFrame` is always true (`|| true`)

**File:** `EnemyLocomotion.ts` (~L173–176)

```ts
this.movingThisFrame =
  moved || !this.body.grounded || this.body.rolling || true;
// ...
return true;
```

**Bug:** Dead expression. Every chase frame reports “moving,” and `tick` always returns `true`.

**Impact:**
- Facing logic that keys off `chasing` always takes the “moving” branch
- Visuals: `tickVisual` uses `loco.moving || !grounded || rolling` — run anim prefers over idle even when planted in melee
- Stuck recovery never sees “not moving” via this flag (stuck uses position delta separately, so unstick still works — but the flag itself is useless)

**Fix:** Drop `|| true`. Set:

```ts
this.movingThisFrame = moved || !this.body.grounded || this.body.rolling;
return this.movingThisFrame; // or return intent-based “trying to chase”
```

---

### 2. Ground-roll spam (deterministic face-hug juke)

**Files:** `enemyDodge.ts` (`decideGroundRoll`), `EnemyLocomotion.decideDodgePulse`

Policy always returns `side` when:

- `!meleeOnCd && !attackLatch && dPlayer < 2.05`
- body can roll

Caller comment says *“caller can RNG; we always offer side”* — **caller never RNGs.**

Pulse CD is only **0.5s** (`dodgePulseCd = 0.5`). FEEL roll is `duration 0.5` + `cooldown 0.35` ≈ **0.85s** body gate, so once body is free the AI re-offers roll every pulse window while glued.

**Impact:** Rival rolls on a metronome in brawl range. Looks cheap; also steals frames from melee / facing.

**Fix:**
- RNG gate on the “side juke” branch (e.g. ~15–25% when eligible), **or** longer pulse CD (1.2–1.8s) on opportunistic jukes
- Keep high priority for channel pressure / post-melee disengage (those can stay more consistent)

---

### 3. Melee vs roll same window

**Files:** `EnemyController.update` melee commit + `loco.tick` dodge + `attackLatch: this.attackTimer > 0`

Sequence in one frame (or adjacent frames):
1. Loco may pulse **roll** while `attackLatch` / close range (`decideGroundRoll` **away** on latch, **side** when not)
2. Melee still commits if `dPlayer < 2.9 && meleeCd <= 0 && attackTimer <= 0`

Body roll overrides locomotion; melee events still fire. Latch then **forces more away rolls** while `attackTimer > 0` and `dPlayer < 3.4`.

**Impact:** Swing + tumble soup. Hits feel unreadable; rival cancels own commit with i-frames-looking rolls.

**Fix:**
- **No roll while `attackLatch`** (or only after latch ends)
- **No new melee while rolling / rollCd just started**
- Prefer: roll *after* swing (disengage) with a short post-melee window, not mid-swing

---

### 4. Knockback freezes gravity / vertical integration

**Files:** `EnemyController.update` knockback early-return; `EnemyLocomotion.knockSlide`

```ts
// Controller: early return — no body.update
if (this.knockbackT > 0) {
  this.knockbackT -= dt;
  this.loco.knockSlide(step.x, step.z);
  this.sync();
  return events;
}

// knockSlide: XZ slide only, then snap Y to floor
if (h != null) this.body.position.y = h;
```

**Bug:** During knockback (~0.28s):
- No `FighterBody.update` → **no gravity, no air state, no velocity integration**
- Y is force-snapped to `sampleFloorHeightSmooth` every frame (magnet to floor / wrong story if mid-air / terrace edge)

**Impact:** Shove feels flat and wrong on multi-story; can pin Y incorrectly near ledges.

**Fix:** Integrate body during knockback (gravity + optional knock velocity on wish or external impulse), or apply knock as body velocity and still call `body.update` with empty/knock intent. Do **not** floor-snap Y every frame while airborne.

---

## P1 — Should fix before PR5 / “tight” claim

### 5. Roll anim re-oneshot every frame

**File:** `EnemyController.tickVisual`

```ts
if (this.body.rolling && this.visual.hasClip('RollDodge')) {
  this.visual.applyClip({
    key: 'RollDodge',
    loop: false,
    oneShot: true,
    // every tickVisual while rolling
  });
}
```

**Bug:** Re-applies one-shot every frame → clip restarts / never plays cleanly.

**Fix:** Latch “roll anim started” on rising edge of `body.rolling` (or only apply when clip key changes). Same pattern as a proper one-shot attack.

---

### 6. Jump if path is null (aggressive fallback)

**File:** `EnemyLocomotion.decideJumpPulse`

```ts
const pathLen = this.chasePath?.length ?? 99;
// ...
if (edgeDrop || pathLen > 14 || this.chasePath == null) { return true; }
// jump-up:
if (pathLen > 10 || this.chasePath == null) { return true; }
```

**Bug:** `chasePath == null` is normal when `canDirectStep` is true (path cleared) **or** when pathfind fails. Combined with `pathLen` default **99**, jump-up/down fire too eagerly whenever height delta is legal — even with no edge probe evidence.

**Impact:** Spaz jumps on flat-ish multi-height rooms; stair detours ignored when path briefly null during repath.

**Fix:** Jump only with **edge evidence** when path is null (probe wish dir / drop tag). Treat null path as “no long detour” unless probe says jump.

---

### 7. Fast-fall uses chase target floor, not always player

**File:** `EnemyLocomotion.tick` → `targetFloorY` from chase `target` (player, ritual, or own ritual)

**Bug:** When chasing **own ritual** or **player ritual**, fast-fall compares against that floor Y, not the player. Can dive-fall toward a pad while player is same height (or refuse dive when player is below).

**Fix:** Prefer **player floor Y** for combat fast-fall; only use target floor when target is the vertical goal (story change chase). Or pass both and pick max drop that makes sense.

---

### 8. No RNG on opportunistic roll (policy gap)

**File:** `enemyDodge.ts` — comment admits caller RNG; implementation is always-on.

Covered under P0 #2. Track separately as policy debt: pure function can return “want roll”; **caller** must apply rate limit / RNG / personality.

---

### 9. `attackTimer` decremented in `tickVisual`

**File:** `EnemyController.tickVisual`

```ts
this.attackTimer = Math.max(0, this.attackTimer - dt);
```

**Bug:** Combat latch lifetime depends on visual tick being called after `update` with same `dt`. If order changes, or visual skipped (stun? pause path?), latch desyncs from gameplay. Melee/roll policy reads `attackLatch: attackTimer > 0` from **update**, which doesn’t tick the timer.

**Impact:** Latch lasts as long as visual keeps ticking; gameplay/AI couple to render path.

**Fix:** Decrement `attackTimer` in `update` (gameplay). Visual only **reads** it.

---

## P2 — Nits / follow-ups

| ID | Note |
|----|------|
| P2-a | `tick()` returns `true` always after chase path — should mirror `movingThisFrame` once #1 fixed |
| P2-b | `dodgePulseCd = 0.5` vs `FEEL.rollDuration + rollCooldown` — align pulse to FEEL or “decision CD” named constant |
| P2-c | Stuck teleport to path[1] / stair can skip body air state — pre-existing; fine for now |
| P2-d | `externalMoveMult` scales walk only (jump full FEEL) — intentional; document, don’t “fix” |
| P2-e | Side juke always left-of-player (`-pz, px`) — predictable; optional alternate side later |

---

## Fix order (recommended)

| # | Fix | Size |
|---|-----|------|
| 1 | Remove `\|\| true`; honest `movingThisFrame` / return | S |
| 2 | Roll policy (no roll mid-swing; RNG / longer CD on juke) | S |
| 3 | Gate melee vs roll (don’t both commit same window) | S |
| 4 | Knockback still integrates body gravity | S |
| 5 | Roll anim apply once (rising edge) | S |
| 6 | Jump only with edge evidence if path null | S |
| 7 | Fast-fall target vs player (policy clarity) | S |
| 8 | `attackTimer` in `update`, not `tickVisual` | S |

Items **1–6** were the original bar for “tight enough to continue.” **7–8** are same-pass freebies.

---

## What’s solid (keep)

- Shared `FighterBody` + `MoveIntent` — player/AI FEEL parity path
- Pure `jumpReach` / `enemyDodge` — unit-testable policy
- Path chase via `pathfindWalk` + stairs (not terrace-edge walk)
- Jump physics not nerfed for AI (`externalMoveMult` horizontal only)
- Fast-fall reuses player crouch-in-air path on body
- Ground roll uses body `dodgePressed` (real FEEL roll, not fake teleport)

---

## Approval

| Bar | Status |
|-----|--------|
| PR0 body shared | **OK** |
| PR1 enemy on body | **OK** (`movingThisFrame` honest) |
| PR2 jump policy | **OK** (edge / long detour only) |
| PR3 fast-fall | **OK** (player floor Y) |
| PR4 ground roll | **OK** (no mid-swing; RNG juke; anim edge) |
| Knockback + vertical | **OK** (body integrate) |
| PR5 air-dodge | **OK** (channel + fall-into-brawl; shared pulse CD) |

**Approved for playtest.** Smoke the checklist below on a multi-story seed.

---

## Smoke checklist (after fixes)

1. Face-hug melee: rival swings, maybe **one** disengage roll — not roll spam  
2. Channel nearby: roll away/side without cancelling every swing  
3. Knockback near terrace edge: falls with gravity, no floor magnet mid-air  
4. Jump-up / jump-down only at real height breaks / long stair detours  
5. RollDodge clip plays once per roll  
6. Idle anim when standing still in melee range  
7. Air: channel or fall into brawl → AirDodge once, then land/chase  

---

## PR5 notes (air-dodge)

- Same `dodgePressed` intent as ground roll; body picks air path when `!grounded && airDodgeCd <= 0`
- Policy: channel in air (away/side) or falling with `dPlayer < 3.2` (away)
- Shared `dodgePulseCd` + FEEL air duration/cooldown sized pulse
- Visual: rising-edge `AirDodge` one-shot (same latch pattern as roll)

---

_Canonical path: `AI_COMBAT_1-4.md` at repo root._
