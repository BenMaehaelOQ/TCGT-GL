# AI Combat PR6a / PR6b — Gait decision tree

**Date:** 2026-07-11  
**Scope:** Rival **ground gait** (sprint + crouch) + clean decision ownership  
**Prerequisite:** PR0–PR5 + AI_COMBAT_1-4 fixes  
**Status:** **Implemented** (PR6a + PR6b, 2026-07-11). Structural cleanup: **PR6.1** (`AI_COMBAT_PR6.1.md`).  

---

## Why this is not “two more ifs in `tick`”

Today the AI has **two competing speed systems**:

| Layer | What it does | Problem |
|-------|----------------|---------|
| `EnemyController` | Hardcoded `speed = 4.5 / 3.2 / 5.2 / 3.5` then `× moveSpeedMult` | Magic bands, no FEEL gait |
| `EnemyLocomotion` | `externalMoveMult = speed / FEEL.moveSpeed`, always `sprintHeld: false` | Body sprint never used |
| `FighterBody` | Real FEEL: walk / `sprintMult` / `crouchMult` | Only player exercises full tree |

AI “far chase at 4.5” is actually **slower than player walk** (`4.5 / 7.5 = 0.6`). Flipping `sprintHeld` on top of that without restructuring is incoherent: you get sprint anim + still-slow mult, or double-boost mess.

**Code judo (required, not optional):** one **gait policy** owns walk vs sprint vs crouch. Controller keeps **status mult only** (haste/slow). Delete the 4.5/3.2 ladder as the primary driver.

PR6a without that collapse = spaghetti growth. Reject it.

---

## Decision tree (target)

Hard interrupts stay on `EnemyController` (unchanged ownership):

```
knockback → knockSlide (body integrate)
windup    → loco.idle
else      → loco.tick(situ)
```

Inside locomotion, **one frame, strict priority** (first match wins where exclusive):

```
1. Dodge pulse     (roll / air-dodge)     — enemyDodge.decideDodge
2. Jump pulse      (edge / long detour)   — jumpReach + loco edge probe
3. Gait            (ground exclusive)    — enemyGait.decideGait   ← PR6a/b
4. Air crouch      (fast-fall)           — jumpReach.shouldFastFall
5. Wish            (chase aim / dodge dir)
6. Compose MoveIntent → body.update
```

**Invariants:**

- Ground: at most one of `{ sprint, crouch }`. Walk = neither.
- Air: `sprintHeld` always false; `crouchHeld` only means fast-fall (existing PR3).
- Dodge / roll / air-dodge still outrank gait (no sprint into a juke).
- Attack latch: no dodge (PR4 fix); gait may crouch-hold but **not** sprint away mid-swing.
- Pure policy modules take a **snapshot**; RNG stays at loco edge (same as juke).

```
                    ┌─────────────┐
                    │  situ snap  │
                    └──────┬──────┘
           ┌───────────────┼───────────────┐
           ▼               ▼               ▼
      decideDodge     decideJump      decideGait
           │               │               │
           └───────────────┴───────────────┘
                           ▼
                  compose MoveIntent
                           ▼
                     FighterBody
```

Do **not** invent a mega state machine class. Priority + pure functions is enough. A thin `composeEnemyIntent(situ) → MoveIntent` is the only new orchestrator worth adding — and only if it **deletes** branches from `EnemyLocomotion.tick`, not wraps them.

---

## Shared snapshot (do this once)

Introduce a small situ type (name flexible: `EnemyLocoSitu` / `LocoSitu`):

```ts
interface LocoSitu {
  grounded: boolean;
  rolling: boolean;
  airDodging: boolean;
  velocityY: number;
  bodyY: number;
  distTarget: number;   // chase target XZ
  dPlayer: number;      // combat range XZ
  playerFloorY: number;
  targetFloorY: number;
  pathLen: number | null; // null = no path / direct step
  playerChanneling: boolean;
  attackLatch: boolean;
  meleeOnCd: boolean;
  statusMoveMult: number; // haste/slow only — not gait
}
```

Build once per `tick` from body + controller combat flags. All pure policies read this.  
Stops the current scatter of re-sampling heights and re-computing distances mid-function.

---

## PR6a — Sprint

### Intent

Close gaps and long path chases with **real FEEL sprint**, not a higher fake mult.

### Policy (`enemyGait.ts` — new pure module)

```ts
export type Gait = 'walk' | 'sprint' | 'crouch';

export function decideGait(sit: GaitSit): Gait
```

**Sprint when grounded and all of:**

| Condition | Why |
|-----------|-----|
| `distTarget > FEEL.rangeFarMin` (8) **or** `pathLen != null && pathLen > ~10` | Far / long stair detour |
| not `attackLatch` | Don’t sprint mid-swing |
| not mid-dodge | Dodge owns the frame |
| not `playerChanneling && dPlayer < 5` | Channel pressure → walk/juke, not full send (dodge policy already handles juke) |

**Never sprint when:**

- airborne  
- `distTarget < FEEL.rangeBrawlMax` (3) — brawl is walk/crouch  
- status mult is the only “slow” (gait independent of stun — controller already freezes via stun path)

### Controller change (required)

**Before:**

```ts
let speed = 4.5;
if (dist > 8) speed = 4.5;
else if (dist > 3) speed = 3.2;
// ...
loco.tick(..., speed, ...)
// loco: externalMoveMult = speed / FEEL.moveSpeed
```

**After:**

```ts
// status only
loco.tick(..., { ...combat, statusMoveMult: this.moveSpeedMult }, ...)
// loco: body.setExternalMoveMult(statusMoveMult)
//       sprintHeld from decideGait
```

Optional **skill ceiling** (if rival must stay slightly under player): single constant e.g. `AI_BASE_MOVE_MULT = 0.85` applied with status mult — not a range ladder.

Ritual chase: still retarget to pad; gait sees `distTarget` to pad → sprints when far from own ritual. No special case.

### Body / anim

- `sprintHeld: true` → existing `FighterBody` sprint + Running clip path via player-equivalent loco graph if enemy visual already keys off speed; verify `tickVisual` uses Running when `body.sprinting` / high wish, not only `loco.moving`.
- If visual only has Running vs Walking by clip presence today, prefer **Running when `body.sprinting`**, Walking when moving walk, Idle when still.

### Tests

- Pure: far → sprint; brawl → not sprint; latch → not sprint; air → not sprint  
- Optional integration: body with dungeon, intent sprint, speed ≈ `FEEL.moveSpeed * FEEL.sprintMult * statusMult`

### Size

Small. ~80–120 lines pure + loco wire. **Must not** grow `EnemyLocomotion` by another policy blob without extracting.

---

## PR6b — Ground crouch

### Intent

Tempo / posture in brawl and under pressure. Not “crouch under projectiles” (no crouch hitbox). Value is:

- slower close approach  
- readable hold after disengage  
- crouch anim if clips exist  
- air still reuses crouchHeld for fast-fall (PR3) — **same flag, different domain**

### Policy (same `decideGait`)

**Crouch when grounded and any of (priority under walk, over nothing):**

| Condition | Why |
|-----------|-----|
| `attackLatch && dPlayer < 3.4` | Posture during swing (no dodge; hold ground) |
| `meleeOnCd && dPlayer < 2.4 && !playerChanneling` | Face-hug hold after swing instead of walk-circle |
| `playerChanneling && dPlayer ∈ [2.8, 5.0]` and not dodging this frame | Mid channel: low walk / bait (dodge may still fire side/away at closer ranges) |

**Never crouch when:**

- sprint would apply (sprint outranks crouch; exclusive gait)  
- airborne (air crouchHeld is **only** `shouldFastFall`)  
- mid roll  

### Compose rule (critical)

```ts
const gait = grounded ? decideGait(sit) : 'walk';
const crouchHeld =
  (!grounded && shouldFastFall(...)) ||
  (grounded && gait === 'crouch');
const sprintHeld = grounded && gait === 'sprint';
```

One place. No second crouch boolean tree in `tick`.

### Visual

- If `CrouchIdle` / crouch walk clips exist on rival rig, use when `body.crouching`.  
- If not, FEEL slow still applies — acceptable; don’t block PR on missing clips.

### Tests

- Pure: latch close → crouch; far → not crouch; air path does not return crouch from gait  
- Compose: airborne + goal below → crouchHeld true via fast-fall even when gait walk  

### Size

Tiny if PR6a already added `enemyGait`. PR6b is **rows in the same table**, not a second module.

---

## PR order and merge strategy

| PR | Delivers | Depends |
|----|----------|---------|
| **PR6a** | `LocoSitu` (or inline snap) + `decideGait` sprint + **collapse speed ladder** + wire `sprintHeld` + visual sprint | PR5 |
| **PR6b** | crouch rows in `decideGait` + compose with fast-fall + visual crouch if clips | PR6a |

Do **not** ship PR6b before the speed ladder is gone — crouch mult × magic speed is the same dual-system bug.

If a single PR is preferred: one PR titled **PR6 gait** with two commits (sprint, crouch). Same design.

---

## File ownership

| File | Role |
|------|------|
| `src/actor/enemyGait.ts` | Pure `decideGait` + tests |
| `src/actor/enemyGait.test.ts` | Table-driven cases |
| `src/actor/EnemyLocomotion.ts` | Build situ, priority, compose intent — **shrink** if anything |
| `src/actor/EnemyController.ts` | Drop speed ladder; pass `statusMoveMult` only |
| `src/actor/EnemyController.tickVisual` | Running if sprinting; crouch clips if present |
| `AI_COMBAT_1-4.md` / this doc | Status when shipped |

**Do not** put gait rules in `FighterBody`, `feel.ts` (except existing mults), or `CombatLoop`.

Line-count bar: `EnemyLocomotion` is ~494. If compose + situ push it toward sprawl, extract `composeEnemyMoveIntent(situ, dodge, jump) → MoveIntent` into `enemyIntent.ts` **before** landing both gaits. Prefer that extract over a 600+ loco file.

---

## Explicit non-goals

- Personality / difficulty sliders  
- Hitbox crouch (no data)  
- Sprint stamina  
- Strafe-orbit state machine  
- Replacing pathfinding  
- Telegraph prediction beyond existing channel flag  
- New body physics  

---

## Approval bar (code-review)

**Approve only if:**

1. Dual speed ladder is **gone** (or reduced to one status/base mult).  
2. Sprint/crouch live in **pure** `decideGait`, not ad-hoc in `tick`.  
3. Ground gait mutually exclusive; air crouch = fast-fall only.  
4. No new special cases in `EnemyController` beyond deleting the ladder.  
5. Tests cover pure gait table + at least one compose interaction (air fast-fall vs ground crouch).  
6. `EnemyLocomotion` does not cross ~550 without extract.

**Reject if:**

- `if (dist > 8) sprintHeld = true` bolted next to `externalMoveMult = speed / FEEL.moveSpeed` with ladder intact.  
- Separate `decideSprint` + `decideCrouch` that can both return true.  
- Crouch policy reimplements channel ranges already owned by dodge without a shared situ.

---

## Smoke checklist (post-implement)

1. Far chase / long stair path: rival **sprints** (anim + FEEL speed feel), then walks into brawl.  
2. Face-hug: no sprint; possible crouch hold after swing; rolls still gated by PR4 rules.  
3. Channel mid-range: walk/crouch or juke — not full sprint into circle.  
4. Jump + fast-fall still works; crouch in air is dive, not gait.  
5. Haste/slow status still scales move; does not force sprint.  
6. Own ritual far: sprints to pad, then walks.

---

## Summary

| | PR6a | PR6b |
|--|------|------|
| **Player verb** | Sprint | Ground crouch |
| **AI meaning** | Close gap / long path | Brawl posture / tempo |
| **Must ship with** | Kill dual speed ladder | Same gait module |
| **Pure home** | `decideGait` → `sprint` | `decideGait` → `crouch` |
| **Body flag** | `sprintHeld` | `crouchHeld` (ground) |

The decision tree is already there (dodge → jump → wish). PR6 **fills the gait slot** and **deletes** the controller’s fake speed tree so the model is inevitable: *situ → exclusive loco choices → MoveIntent → body*.

---

_Canonical path: `AI_COMBAT_PR6.md` at repo root._
