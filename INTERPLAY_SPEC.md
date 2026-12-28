# INTERPLAY_SPEC — Class Ability Ecology

**Status:** shipped SSOT honesty pass (ARCH-002 / v0.11.4) — see `src/field/interplay/*`  
**Numbers authority:** `src/field/interplay/balance.ts` (`INTERPLAY`) — this file describes **behavior contracts**; numeric cells must match `balance.ts` or say “tune in balance”.  
**Scope:** element pair reactions + field targeting model  
**Audience:** implementers, balance, AI  
**Last updated:** 2026-07-12  

**Cross-owner:** `CrossFieldInterplay` merges player + rival zones each frame so your pool can fuse with their fire (disrupt / amplify).  
**Placeholder VFX:** `InterplayVfx` — semi-transparent discs/pillars/rings per reaction for in-game confirmation.

This document is the **single source of truth** for how class abilities interact.  
If code and this file disagree, **update the code or amend this file in the same PR** — do not leave silent drift.

---

## 1. Goals

1. **Readable combos** — players place geometry, then resolve it with a second skill-shot or zone. No lottery from auto-chase.
2. **Identity-preserving** — each pair amplifies both elements’ verbs (see §3). No pair invents a third class fantasy.
3. **Implementable without spaghetti** — reactions are pure detect → typed reaction → apply. Not `if` chains inside every system tick.
4. **Cross-owner** — player water + rival fire (etc.) can fuse. Terrain is shared; credit/self-damage respects **owner** where needed.

---

## 2. Non-negotiable: skill-shot field (blocker)

Auto-chasing placement tools make every “place A then hit with B” combo dishonest. **Ship skill-shot targeting before shipping combos.**

### 2.1 Targeting modes

| Mode | Behavior | Used by |
|------|----------|---------|
| **Stationary** | Spawn at cast aim / impact; does not move | water pool, fire patch, tornado plant, death miasma, bog, smoke dome, void shaft |
| **Ballistic / aimed beat** | Aim at release; path or pillar at reticle; hit volume on contact | fireball, raincloud strikes, lightning into tornado |
| **Unit AI** | Minions may chase fighters | risen pills, deck summons |

### 2.2 System mandates

| System | Forbidden | Required |
|--------|-----------|----------|
| **Raincloud** | Cloud/projectile **homing** on foe via `stepTowardXZ(enemy)` | Prepaid strikes as **aimed** pillars/bolts at cast reticle (1 per channel second, max 2) |
| **Void portal** | Pair **tracks** foe XZ | Shaft **planted** at aim; catch only if body enters radius (or suction / knock-in) |
| **Steam / ember wisps** | Homing chase | Prefer **stationary** at fusion point, or one-shot lob toward aim — not continuous chase |
| **Fireball** | Magnet snap that steals patch placement | Trajectory / ground / blocker impact; patch at true impact |
| **Risen / summons** | — | Chase OK (units, not placement tools) |

### 2.3 API implications

- Spells motion uses **`aim` + optional `dir`**, not `enemyPos()` for sliding hazards onto the rival.
- `enemyPos` remains for hit tests, AI aim prediction, and unit chase only.
- `trackSpeed` on raincloud/void is either **removed** or redefined as **flight speed**, never chase speed onto foe.

Until §2 is true in code, treat combo PRs as blocked.

---

## 3. Class playstyle identities

| Class | Verb | How you win | Failure mode |
|-------|------|-------------|--------------|
| **Water** | Board rules | Plant a bowl of rules (rim, restore, bog/boil). Dictate legal ground. | Passive if unconverted; bowl becomes their cover |
| **Fire** | Commitment + residue | Aimed hit + ground memory (patch). Force “don’t stand there.” | Whiff = no board; patch is fuel others can spend |
| **Electric** | Discrete beat | 1–2 prepaid skill-shot strikes. Choose *when* the board resolves. | Miss = empty |
| **Air** | Displace + tempo | Lift, fling, haste in pillar; break spacing. | Low solo kill threat |
| **Death** | Army + tax | Stones → risen; curse as damage-taken warrant. | Slow; needs connect time |
| **Void** | Positional delete | Plant non-euclid prison. Pure CC geometry. | Whiffed plant = nothing; no solo damage identity |

**Harmony rule:** each combo makes both verbs louder.  
**Execute ownership:** only **Death + Void** (cursed + &lt;15% HP). No second execute on other pairs.

---

## 4. Base ability reference (context)

Numbers may live in `classAbilities.json` / FEEL; this section is ecology context only.

| Class | Ability | Placement | Primary effects (summary) |
|-------|---------|-----------|---------------------------|
| Water | Water Pool | Channelled zone at aim | Rim wall, channel-scaled mana restore on step-in (fraction of missing), **no** inherent slow, **no** HP cast cost |
| Fire | Fireball | Hold-charge projectile | Impact HP (full charge **20**), fire patch DoT + burn |
| Electric | Raincloud | Channel ≤2s | **1 strike per channel second** (max 2); aimed; HP + stun |
| Air | Tornado | Channelled zone | Pull/lift, one-shot fling, mana chip, player haste in pillar |
| Death | Gravestone | Channel 1–3 stones | Rise delay → pill risen; curse pulse; HP chip near rise |
| Void | Void Portal | Instant plant | Fall-loop CC, duration/gap/radius from data; **air-dodge pose only** (no i-frames) |

---

## 5. Pair contracts (locked)

Triggers assume **skill-shot geometry** (§2).  
**Owner:** `owner` = caster who created the participating piece. Damage/mana drains apply to the **foe of that owner** unless marked **terrain (both)**.

Starting balance numbers are **v1 defaults** — tune freely; **behavior contracts** are fixed.

---

### 5.1 Water + Fire → **Boiling pool**

| | |
|--|--|
| **Trigger** | Fire patch **overlaps** water zone (radii touch with small slack). |
| **Effect** | Fire patch **consumed**. Water becomes **boiling** (tag or kind). Interior of pool deals **DoT** while occupied. Rim remains (cover → danger). |
| **v1 DoT** | Foe **4 HP/s**, self **2 HP/s** while in boiling bowl (or mirror via owner-aware callbacks). |
| **Duration** | e.g. min(remaining water TTL, **4s** after boil starts). |
| **Not** | Steam wisp; extinguish-without-danger. |

---

### 5.2 Water + Electric → **Chain splash**

| | |
|--|--|
| **Trigger** | Lightning **impact** intersects a water zone. |
| **Effect** | Primary strike resolves as normal on fighters in strike radius. **Additionally**, all **summons / risen** with XZ inside that **water** radius take splash damage (summon/card HP rules as existing `damageNear`). |
| **v1 splash** | Use existing summon damage scale; default **5** card-HP if unspecified. |
| **Purpose** | Punish parking units in pools. |
| **Not** | Conduct (bonus stun/mana on fighter from water). |

---

### 5.3 Water + Air → **Waterspout**

| | |
|--|--|
| **Trigger** | Tornado zone overlaps water zone. |
| **Effect** | While overlap (or while waterspout tag active): **air lift mult** over the pool (e.g. **×1.4**). Visual spout optional. Rim stays solid. |
| **Purpose** | Defense + movement; jump the rim, ride vertical. |

---

### 5.4 Water + Death → **Bog**

| | |
|--|--|
| **Trigger** | Death miasma (or death zone) overlaps water. |
| **Effect** | Spawn / convert to explicit **bog** surface: |
| | 1. **Radius = host pool × `bogRadiusMult` (2.5)** — same spill mult as chain splash, centered on **pool center**. (Spec v1 said 2×; shipped matched electric spill at 2.5×.) |
| | 2. **Slow 20%** (`moveMult *= bogSlowMult` **0.8**) for anyone in bog (**terrain: both fighters**). |
| | 3. **Wall decay:** pool rim **loses solidity** over **`bogWallDecaySec` (1.6s)** (then visual-only / non-blocking). |
| **TTL** | Fixed **`bogTtl` (7.5s)** after fuse (not parent-linked). |
| **Not** | Water-only slow outside bog. |

---

### 5.5 Water + Void → **Pressure seal** (plant-time only)

| | |
|--|--|
| **Reaction name** | `pressure_seal` — **plant / host-water tag**, not a continuous dual-path geometry fuse like suction/BH. |
| **Trigger** | Void shaft **planted overlapping** a water zone (center or catch disc intersects pool) at plant time. |
| **Effects** | |
| | **1. Pressure seal** — for void TTL, host pool **rim sealed** (no jump through wall in or out). On void end, seal **releases**. While locked, system re-seals rim each frame. |
| | **2. Portal scales to pool** — void catch / disc radius matches **host pool playable radius** so the prison *is* the bowl. |
| | **3. Waterfall cylinder** — while locked in this sealed shaft, vertical water column VFX; **mana drain** `waterfallManaPerSec` (**0.5 mana/s**) on the locked foe. |
| **Dry void** | No water overlap at plant → default radius, no seal, no waterfall drain. |
| **Not** | A frame-refresh “pair reaction” like suction_gate; HP execute; auto-track into pool. Do not invent a second continuous pressure-seal detect path. |

---

### 5.6 Fire + Electric → **Detonate patch**

| | |
|--|--|
| **Trigger** | Lightning impact within **fire patch radius + slack** of a patch. |
| **Effect** | 1. Patch **consumed**. 2. Burst HP at **patch center** (v1 **8–12**). 3. **Linear knockback:** if a body is in blast radius, knock along `normalize(victimXZ − strikeXZ)`; if colinear fail, away from patch center. |
| **Not** | Fizzle (summon-only overload without detonation). |

---

### 5.7 Fire + Air → **Smoke screen**

| | |
|--|--|
| **Trigger** | Fire patch overlaps tornado (replaces old firestorm instant blast as the pair identity). |
| **Phases** | **1. Updraft (~0.55s):** smoke climbs. **2. Dome:** tent around tornado — **radius = tornado × `smokeRadiusMult` (3.9)**, **height = max(tornadoR × `smokeHeightFromTornado` (3.3), `smokeMinHeight` (6.75m))**. TTL **`smokeDomeTtl` (8s)**; parent TTL floor on fuse start only (`crossRefreshSec`). Patch **consumed**. |
| **Visibility** | **Outside dome:** FOW dims rival mesh / nearly blind. **Inside:** murky but playable; local player gets radiant outline for readability. Must **enter the smoke** to fight fairly. |
| **Layer** | Smoke volume query + present/awareness — not combat DoT soup. |

### Cross duration rule (all pairs)

On fuse **START** (rising edge only), participating parent zones and products floor remaining TTL to **`crossRefreshSec` (~5.5s)** (or the product's own TTL, e.g. bog/smoke).  
**While the fuse stays active, do not re-floor every frame** — that made multi-cross fields immortal.  
Re-overlap after parents separate counts as a new rising edge.

---

### 5.8 Fire + Death → **Smolder + Phoenix fail**

| | |
|--|--|
| **Trigger (immediate)** | Fire patch **overlaps** death miasma → `smolder_grave`. |
| **Effect (immediate)** | Death zone tagged **smoldering**; ash residue + ember/miasma VFX; risen in miasma **ignite** (burst + burn DoT). Toast **Smoldering grave!**. |
| **Trigger (phoenix)** | Risen **dies** while in fire/ash, **burning**, or **smoldering** miasma. |
| **Effect (phoenix)** | 1. **Ash** residue. 2. **Respawn once**: **2× move**, **2× damage**, **½ lifespan**. 3. `phoenixUsed` — no second phoenix. |
| **Not** | Infinite revive loops; silent fire∩death with no feedback. |

---

### 5.9 Fire + Void → **Blackbody**

| | |
|--|--|
| **Trigger (setup)** | Fire patch **near** planted void shaft (radius × `blackbodyFireNearMult`) → `blackbody_charge`. |
| **Effect (setup)** | Toast **Blackbody charged!** + ember/void loop VFX on shaft (readable even before catch). |
| **Trigger (drain)** | Target is in **void_loop** **and** fire under foe **or** fire/ash near shaft (or burn status). |
| **Effect (drain)** | Each frame: `fireDps = burn + max(patchAtFoe, nearShaftFire)`. Extra HP = fireDps × dt. Toast **Blackbody drain!** once. |
| **If not on fire** | No blackbody drain — void stays pure CC (charge VFX may linger). |
| **Not** | Independent void damage table; execute. |

---

### 5.10 Electric + Air → **Storm derail**

| | |
|--|--|
| **Trigger** | Lightning skill-shot **hits a living tornado** volume. |
| **Effect** | 1. Tornado **grows** (radius up). 2. Tornado **goes off rails** — short **mobile** hazard path (wander / biased roam — motion model chosen in implement PR). 3. Anyone **inside the tornado at the strike frame** is **carried/stuck** until derail **settles**. 4. Settle: soft dump (weaker than void); duration short (**~2–3.5s** derail). |
| **Not** | Permanent free roaming tornado; auto-chasing cloud into tornado. |

---

### 5.11 Electric + Death → **Shocked dead**

| | |
|--|--|
| **Trigger** | Lightning strike affects radius containing a **risen**, or strike tags risen in radius. |
| **Effect** | Risen gains `shockStun = 0.5 × lightning stun` (e.g. 0.7 → **0.35s**) on its melee hits for **rest of its life** (or fixed **4s** window — prefer **rest of life** for readability). |
| **Not** | Fighter stun extension from death alone. |

---

### 5.12 Electric + Void → **Discharge exit**

| | |
|--|--|
| **Trigger** | Void lock **ends**, and during the lock window at least one **electric impact** landed within **portalRadius × 2** of the shaft (even if body was missed). |
| **Effect** | Radial shock at victim feet: **HP chip + short stun** (weaker than full bolt). Radius ~ portal radius × **1.5**. |
| **Not** | Free discharge on every void end without electric setup. |

---

### 5.13 Air + Death → **Crow storm** (hunt, not aura)

| | |
|--|--|
| **Trigger** | Tornado overlaps death miasma / active death zone (local or cross-owner death). |
| **Effect (shipped)** | **Swain-style raven hunt** — not a continuous HP/s aura. |
| | 1. Fuse arms **orbiting crow flock** on the air column. |
| | 2. Foe enters tornado volume → crows **peel off and home** (`crowHuntSpeed`). |
| | 3. On touch (`crowHitRadius`): peck **`crowHitHp` (2)** + **`crowHitMana` (1)** once per crow per engagement; caster steals `crowStealHpFrac` / `crowStealManaFrac`. |
| | 4. After foe leaves column, hunt leash **`crowHuntLeashSec` (3.8s)** so unspent birds may still dive. |
| **Legacy** | `crowHpPerSec` / `crowManaPerSec` are **unused** once hunt pecks own the drain — do not reintroduce column aura as SSOT. |
| **Not** | Replacing fling/lift; 2 HP/s passive aura while standing in air∩death. |

---

### 5.14 Air + Void → **Suction gate** (continuous tag)

| | |
|--|--|
| **Trigger** | Tornado near planted void shaft: `r = air.radius + void.radius × suctionCatchMult (1.5) + zoneOverlapSlack`. |
| **Effect (foe)** | Void **catch radius** × **`suctionCatchMult` (1.5)** + soft **XZ pull** (`suctionPull`). **Event horizon** at `catchR × blackHoleEventHorizonFrac` — once entered, foe cannot run out until gate drops (XZ clamp, same latch as BH). No loft-fling / soft lift only in feeder tornado. **Shaft still does not chase.** |
| **Effect (caster)** | Full **tornado loft + fling** still work — escape / no-follow tool while the foe is vacuumed. |
| **Cleared** | When air leaves. BH-armed shafts refuse classic suction layering. Horizon latch clears when gate drops. |
| **Continuous owner** | Solo/duel via `refreshContinuousVoidFromZones` + `voidProximity` (ARCH-004). |
| **Not** | Black hole singularity / limb_crunch / ≤15% execute. That’s Death+Void. |

---

### 5.15 Death + Void → **Black hole**

| | |
|--|--|
| **Trigger** | Death miasma near planted void shaft: `r = (waterPoolRadius × blackHoleRadiusMult) + death.radius × 0.35 + slack` → outer **8.75** (pool r 3.5 × 2.5). |
| **Consume** | Death zone is eaten; standing stones in the well are consumed; dual portal cards → singularity pop-in. Once armed, well lasts remaining void TTL. |
| **Outer radius** | `waterPoolRadius × blackHoleRadiusMult` → **8.75**. |
| **Pull** | XZ suction toward singularity; stronger closer (`blackHolePullAtEdge` / `AtHorizon` / `AtCore`). |
| **Event horizon** | At **`blackHoleEventHorizonFrac` (0.75)** of outer R: once entered, **cannot run out** until the well ends. |
| **Floor VFX** | Singularity FX (`blackHoleVfx`) — not freefall portal cards. |
| **Catch** | Near core → **`limb_crunch`** lock (squash thrash — **not** void_loop Y-wrap). **`blackHoleCatchDmg` (15)** catch tax. |
| **Low HP finish** | While BH locked, if foe HP **≤ `executeHpFrac` (0.15)** → **`blackHoleExecuteDmg` (14)** flat (separate from catch). Toast: “Event horizon!”. |
| **Continuous owner (debt)** | Same dual path as suction (CAS local vs Cross). **ARCH-004** unifies. |
| **Not** | Restoring void track-to-foe; Air+Void suction gate; void freefall pose; stacking classic suction on BH shaft. |

---

## 6. Pair matrix (quick index)

|  | Water | Fire | Electric | Air | Death | Void |
|--|-------|------|----------|-----|-------|------|
| **Water** | — | Boiling pool | Chain splash | Waterspout | Bog (2.5×) | Pressure seal *(plant)* |
| **Fire** | ↩ | — | Detonate patch | Smoke screen (×3.9) | Smolder + phoenix | Blackbody |
| **Electric** | ↩ | ↩ | — | Storm derail | Shocked dead | Discharge exit |
| **Air** | ↩ | ↩ | ↩ | — | Crow **hunt** | Suction gate |
| **Death** | ↩ | ↩ | ↩ | ↩ | — | Black hole (15+14 crunch) |
| **Void** | ↩ | ↩ | ↩ | ↩ | ↩ | — |

Pairs are order-independent.

---

## 7. Architecture (implementation law)

### 7.1 Do not

- Grow `FieldZoneSystem` / per-spell systems with 15 nested pair `if`s.
- Reintroduce auto-chase “just for combo reliability.”
- Put smoke visibility logic inside damage ticks.
- Give multiple pairs execute-like finishes.

### 7.2 Do

```
Field world (zones, projectiles, units, void shaft)
  → detectors (zone∩zone, impact, unit death, void lifecycle)
  → pure resolve(table) → Reaction[]
  → apply handlers (one per Reaction.kind)
```

Layout (shipped):

```
src/field/interplay/
  types.ts      # Reaction discriminated union
  detect.ts     # pure candidates from snapshots
  apply.ts      # side effects via InterplayApplyHost
  balance.ts    # v1 numbers (aligned to §5 contracts)
  CrossFieldInterplay.ts  # merged detect + dual apply (interim dual world)
  interplayVfx.ts
  *.test.ts
```

**Continuous pairs** (`crow_storm`, suction, blackbody): tags / frame refresh — not one-shot apply spam.  
**Cross-owner:** detect on union geometry; each system applies owned ids; walls/fire DPS/phoenix/seal query partner via wire hooks.

### 7.3 Reaction kinds (canonical names)

```
boil_pool
chain_splash
waterspout
bog
pressure_seal          # plant-time water∩void: scale + seal + waterfall mana (not continuous dual path)
detonate_patch
smoke_dome
smolder_grave          # fire∩death immediate
phoenix_fail           # risen death lifecycle
blackbody_charge       # fire near void setup
blackbody              # continuous drain VFX while charged/locked+fire
storm_derail
shocked_dead
discharge_exit
crow_storm
suction_gate
black_hole             # death∩void singularity (consume death)
cursed_execute         # legacy / non-BH void catch + curse
```

Continuous effects (`blackbody`, `crow_storm`, `waterspout`, waterfall mana) may be **tags on zones/locks** refreshed by detect each frame rather than one-shot reactions.

### 7.4 File size

Any PR that pushes a field file past **~1000 lines** to host ecology must **split first**. Prefer new `interplay/*` modules.

### 7.5 Dual caster

Player and rival both plant owned field pieces. Detectors run on the **union** of world geometry. Owner flips damage/mana via existing caster-centric callbacks.

---

## 8. Event sources (what to listen for)

| Source | Emits / samples |
|--------|-----------------|
| Zone overlap | water∩fire, water∩air, water∩death, fire∩air, air∩death, air∩void, water∩void plant |
| Projectile impact | lightning, fireball impact point + radius queries |
| Unit death | risen death → phoenix query |
| Void lifecycle | onCatch, per-frame while locked, onEnd |
| Status | curse present, burn DPS, fire patch DPS on body |

---

## 9. Phased delivery

| Phase | Deliverable | Exit criteria |
|-------|-------------|----------------|
| **PR0** | Skill-shot foundation (§2) | No raincloud/void chase; fireball aim-true; tests |
| **PR1** | Interplay bus scaffold | detect → reaction → apply; one migration |
| **PR2** | Water family | boil, chain splash, waterspout, bog |
| **PR3** | Fire family | detonate, smoke dome, phoenix |
| **PR4** | Void / electric / air finishers | pressure seal, blackbody, storm derail, shocked dead, discharge, crow, suction, cursed execute |
| **PR5** | AI + UX | Rival aims skill shots; toasts/SFX; balance pass |

---

## 10. Acceptance tests (behavioral)

Minimum pure or integration checks:

1. Void plant off pool → default radius; on pool → scaled + seal active.
2. Void lock without fire DPS → blackbody damage **0**.
3. Void lock with burn/patch DPS → extra HP ≈ fire tick over same dt.
4. Lightning impact in water with 2 summons in pool → both damaged (chain splash).
5. Lightning impact on tornado with player inside → player carried until settle; tornado moves.
6. Cursed + void + 10% HP → dead; cursed + void + 50% HP → not execute; void + 10% without curse → not execute.
7. Risen dies in fire → one phoenix unit with 2×/2×/½; second death → no phoenix.
8. Raincloud / void **never** reduce distance to foe without aim change (no chase).

---

## 11. Removed / superseded legacy

| Old behavior | Status |
|--------------|--------|
| Steam wisp (water+fire) | **Superseded** by Boiling pool |
| Conduct (electric+water) | **Removed** → Chain splash |
| Fizzle (electric+fire) | **Removed** → Detonate patch |
| Firestorm blast (air+fire) | **Superseded** by Smoke screen |
| Void XZ track / raincloud chase | **Forbidden** (§2) |
| Water inherent slow | **Removed**; slow is **Bog** only |
| Rival class bolts | **Removed** (AI uses class abilities); out of ecology scope but related to ability parity |

---

## 12. Open implementer choices (non-blocking)

Document decisions in the PR that chooses them:

1. ~~Bog TTL: fixed 6s vs parent-linked.~~ **Shipped:** fixed `bogTtl` 7.5s.  
2. Storm derail path: random walk vs fixed spiral vs bias to cast forward.  
3. Smoke outside: silhouette vs heavy fog (recommend silhouette + no aim assist).  
4. Phoenix trigger: fire patch only vs burn only vs either — **shipped:** fire/ash/smolder/burn paths.  
5. Portal scale clamp when pool &lt; default void radius.  
6. ~~Waterfall mana rate final number.~~ **Shipped:** `waterfallManaPerSec` 0.5.  
7. Whether boil DoT counts as fire for blackbody (default **no** until tagged).  
8. **ARCH-004:** continuous suction/BH single geometry owner (snap + voidProximity).

---

## 13. One-line cheat sheet

| Pair | One-liner |
|------|-----------|
| Water+Fire | Cover becomes a **hot bowl** |
| Water+Electric | Strike the pool → **summons cook** |
| Water+Air | Pool + twister = **waterspout lift** |
| Water+Death | **Bog**: 2.5× radius, 20% slow, rim dies |
| Water+Void | **Seal** the bowl at plant; shaft **fits the pool**; waterfall **drains mana** |
| Fire+Electric | Strike patch → **boom + line knock** |
| Fire+Air | Smoke **up** the twister, **dome** (×3.9) — fight inside |
| Fire+Death | Dead risen → **ash + phoenix** (2×/2×/½ once) |
| Fire+Void | On fire in the hole → **blackbody mirrors fire HP** |
| Electric+Air | Strike tornado → **derail carry** until settle |
| Electric+Death | Risen melee **½ lightning stun** |
| Electric+Void | Setup lightning near shaft → **discharge on exit** |
| Air+Death | Overlap → **crow hunt pecks** (not aura) |
| Air+Void | Air near shaft → **suction catch** (no chase) |
| Death+Void | Death near shaft → **black hole** (15 catch + limb_crunch + ≤15% / 14 finish) |

---

*End of INTERPLAY_SPEC.md*
