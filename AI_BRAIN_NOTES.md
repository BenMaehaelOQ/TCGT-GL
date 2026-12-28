# AI Brain Notes — Rival + Summon reuse

**Date:** 2026-07-12  
**Context:** Rival combat parity push (player-like verbs).  
**Audience:** Next agent wiring a **zombie summon** (or any unit) brain.

---

## Architecture pattern (copy this)

```
pure brain (no Three / no GLB)
    inputs  →  decide(sit)  →  { chase?, face?, action? }
         ↑                         ↓
    controller / system        executor (apply verbs)
    samples world              MeleeSystem / CAS / body
```

### Do

1. **Pure decision modules** with table tests (`enemyBrain`, `enemyGait`, `enemyDodge`, `summonPolicy`).
2. **Shared combat verbs** for both sides (melee siphon/knock, ward absorb via `Combatant`, abilities via `ClassAbilitySystem` + `buildCasterCallbacks(side)`).
3. **Ranges/cadence in one table** (`enemyRanges` / FEEL) — no magic numbers in controllers.
4. **Controller is glue only:** sample sit → call brain → execute action → emit events or call shared systems.
5. **Damage only through `DamageService`** (HP sink + ward absorb on either pool).

### Don’t

1. Don’t grow `EnemyController` / `SummonSystem` with nested if-chains for “smartness.”
2. Don’t invent a second damage path for AI.
3. Don’t put RNG deep inside side effects — inject `rng` into pure brain for tests.
4. Don’t teach units via player-only systems without a dual instance (ward was player-only until dual channel).

---

## Layers in this repo

| Layer | Rival (mage) | Summon (zombie) |
|-------|--------------|-----------------|
| Body / loco | `FighterBody` + `EnemyLocomotion` | Summon instance move (`chaseXZ` / FEEL) |
| Chase policy | `pickChaseTarget` + pathfind | **`summonPolicy.pickSummonTarget`** (already pure) |
| Combat brain | `enemyBrain.decideEnemyBrain` | **New** `summonBrain` (or extend policy) |
| Verbs | melee / ability / ritual / ward | Attack chip only today — grow carefully |
| Events | `CombatEvent[]` → `CombatLoop.applyCombatEvents` | Often direct damage via summon collect — prefer sink |
| Field plants | Rival CAS + flipped callbacks | Usually none (unless product wants it) |

**Summon already has pure policy** in `src/summon/summonPolicy.ts` (target pick, ranges, raw damage). Prefer **extending that file or a sibling `summonBrain.ts`**, not stuffing `SummonSystem.ts`.

---

## Rival brain contract (current)

**Priority (intended):**

```
finish_channel > cancel_channel > ward_begin/release > melee > ability_begin > ritual > move
```

**While channeling:** suppress new commits except finish/cancel (hold pose, loco may still run depending on controller).

**Actions (typed union):** `melee | ritual | ability_begin | finish_channel | cancel_channel | ward_begin | ward_release`

**Capability parity (non-pathing):** rival offense = player verbs only — dual Q/E class spells (same catalog cost/damage via `ClassAbilitySystem`), melee (`MELEE.hpChip`), ritual, ward. No parallel telegraph/bolt kit. Pathing/loco stays AI-owned.

**Inputs worth copying for any brain:**

- Distances to primary foe / secondary goals  
- CDs + attack latch + windup  
- Mana / HP fraction  
- `bodyBusy` (roll / air-dodge / lock)  
- Channel fraction + target frac  
- Per-slot ability readiness (not hard-coded alternate Q/E)  
- Board: foe channeling, summon counts, optional zone flags later  

**Aim is separate pure module:** `enemyAim.pickEnemyAim` — brain chooses *whether* to cast; aim chooses *where* from `SpellSystemId` + foe pos/vel.

---

## Shared melee (parity lesson)

Player and rival used to fork:

- Player: `MeleeSystem` siphon + HP + knock + ritual interrupt + summon cleave  
- Rival: `enemy_melee` → HP only  

**Fix:** geometry + strike effects live in `meleeResolve` / side-aware `MeleeSystem`. AI still *decides* with brain CD; **hit resolution is one code path**.

For zombies: reuse `inMeleeArc` / FEEL ranges; either call a thin `applySummonMelee` or keep `summonPolicy` raw damage → CombatLoop mult (already exists). Don’t copy rival skill-roll math unless product wants it.

---

## Ward

- Bank is **`Combatant.wardAbsorb`** (works for player *and* enemy pools).  
- Channel state is **`WardChannel`** instance (player + rival dual).  
- VFX shield is presentation (player-facing today); brain doesn’t need mesh.  
- Zombies: **skip ward** unless design says otherwise.

---

## Abilities / field

Rival casts through the same `ClassAbilitySystem` as the player with `buildCasterCallbacks({ side: 'enemy' })`.  
Cross interplay is automatic once zones exist — brain does not reimplement detonate math; later field parity scores *which* spell to plant using zone snaps (read-only).

Summons generally **should not** own full CAS. If a zombie needs a special attack, prefer summon-local policy + DamageService, not a third ability façade.

---

## Testing recipe

```ts
// pure sit → action
const out = decideEnemyBrain(baseInput({ dPlayer: 2 }), deps);
expect(out.action?.type).toBe('melee');
```

- Inject `rng`, fake telegraphs, fake deck.  
- No scene, no GLB.  
- Controller integration: thin tests or CombatLoop event tests only.

For summon brain: same style as `summonPolicy.test.ts`.

---

## Implementation order that worked (rival) — **done 2026-07-12 (v0.11.46)**

1. Notes / contract freeze → `AI_BRAIN_NOTES.md`  
2. Shared melee geometry + side strike path → `meleeResolve` + `MeleeSystem.applyRivalStrike`  
3. Brain: hold/finish/cancel channel (priority fix) → `enemyBrain`  
4. Slot pick + aim policy → `pickAbilitySlot` + `enemyAim`  
5. Dual ward channel + mutex-ish gates → `enemyWardChannel` in match systems  
6. Cast pose latch on body → `EnemyController.refreshCastLatch`  
7. Field recipe scoring (**not yet** — next parity phase)  

### Follow-ups still open

- Field cross recipes (water→fire, void trap, etc.) via read-only zone snaps  
- Demote telegraph weight so class kit is primary  
- Split `EnemyController` execute helpers (file ~820 after this pass — presentation vs execute)  
- Enemy ward shield VFX (bank works without it)

**For zombie brain, start at:**

1. List verbs the zombie is *allowed* (chase, strike, maybe lunge)  
2. Pure `decideSummonBrain(input) → action` next to `summonPolicy`  
3. `SummonSystem` only executes (move / attack timer / damage request)  
4. Table tests for target priority (fighter vs foe summon already done — add threat / low-HP prefer if wanted)  
5. Avoid wiring ClassAbilitySystem unless the card is literally a mini-mage  

---

## File map (rival)

| File | Role |
|------|------|
| `src/actor/enemyBrain.ts` | Pure combat decisions |
| `src/actor/enemyRanges.ts` | Bands + cadence |
| `src/actor/enemyAim.ts` | Spell aim points |
| `src/actor/enemyGait.ts` / `enemyDodge.ts` / `jumpReach.ts` / `enemyIntent.ts` | Loco policy |
| `src/actor/EnemyLocomotion.ts` | Path + intent compose |
| `src/actor/EnemyController.ts` | Sample + execute + events |
| `src/combat/meleeResolve.ts` | Shared cone/range |
| `src/combat/MeleeSystem.ts` | Player swing + rival strike apply |
| `src/combat/WardChannel.ts` | Hold bank (dual instances) |
| `src/combat/buildCasterCallbacks.ts` | Side-symmetric ability ports |
| `src/match/CombatLoop.ts` | Tick order + event apply |

## File map (summon starting points)

| File | Role |
|------|------|
| `src/summon/summonPolicy.ts` | Pure target/range/damage |
| `src/summon/SummonSystem.ts` | Instances, tick, collect damage |
| `src/data/feel.ts` | `summon*` FEEL knobs |
| Future: `src/summon/summonBrain.ts` | Optional richer decisions |

---

## Pitfalls we hit

- **Brain docs said `finish_channel` first; code didn’t** — channel auto-release was side-path only; new commits could still fire.  
- **`casting: false` hard-coded** on rival visual — body latch wrong.  
- **Alternate Q/E** is not skill selection.  
- **Aim at foe feet** makes skill-shot void/raincloud look drunk.  
- **Telegraphs** are a parallel dialect the player doesn’t use — don’t build summon “telegraph kits” unless UX wants it.  
- **Don’t push EnemyController past ~700–800** without splitting presentation vs brain execute.

---

## Changelog habit

When shipping brain work, note in CHANGELOG:

- New pure module + tests  
- Verbs shared vs AI-only  
- What the next unit type can reuse  

---

_Canonical path: `AI_BRAIN_NOTES.md` at repo root._
