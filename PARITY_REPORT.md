# Parity report — Card-Summoner v0.5.0 vs reference

**Date:** 2026-07-11  
**New build:** `~/Projects/Card-Summoner` @ package **0.5.0**  
**Reference:** `~/card-summon-game` (behavior only — no code copy)  
**Plan:** `PORT_PLAN.md` §3 functional surface · §10 FEEL table · §11 definition of done  

**Purpose of this doc:** cherry-pick targets for a **new code-review / fix PR queue**. Ranked by gameplay impact, not file line count.

**Out of scope (explicit):** Mana Jam / `KeyZ` — not required for parity.

---

## Owner decisions (2026-07-11) — locked

| Item | Decision |
|------|----------|
| **P0.1** Win condition | **Keep HP-based round loss** for both sides (intentional divergence from old mana-drain loss) |
| **P0.2** Side-by-side feel | **Skip** — new build preferred |
| **P1.1** Ritual contest ×0.52 | **Scrapped** |
| **P1.2** Channel mana vs time | **Ship** — cost scales with hold time, **rounded to whole mana** (`channelManaCost`) |
| **P1.3** Water pool wall | **Shipped** — solid rim, jump over/into, blocks fireballs/bolts |
| **P1.4** classBalance.json | **Scrapped** — modular systems preferred |
| **P1.5** Element numbers | **Keep current** |
| **P1.6** Arcane zone TTL +3s | **Scrapped** |
| **P2.x** | **Ignore** |

### Plain-language notes (for the confusing items)

**P1.1 Ritual contest slow:** In the old game, while *you* are channeling a ritual and the fight is in brawl range, the *rival’s move speed is multiplied by 0.52* (nearly half speed) so they can’t freely walk into your circle. Not a player debuff — it soft-locks the AI during your cast.

**P1.2 Late-channel regen:** In the old game, when a ritual is ~60–90% complete and you’re still in the circle core, you get **+0.3 mana per second** on top of normal regen — a small payoff for holding the channel under pressure.

**P1.6 Arcane zone TTL +3s:** Old ecology: if a field zone (e.g. fire patch) overlaps an **active ritual circle** (“arcane”), that zone’s remaining lifetime was extended by **+3 seconds**. Separate from **Rune Ember** (gear unlock arcane+fire → ally wisp). We already have Rune Ember; the +3s TTL extend is optional flavor.

**P1.4 classBalance.json:** Old game used a JSON table to buff/nerf spell damage and stun based on class matchup (water vs fire, etc.). Our systems already own damage per ability + element table. A global balance matrix would re-centralize what you just modularized. **Skip unless** you want rock-paper matchups as a product feature.

---

## Verdict

| Layer | Status |
|-------|--------|
| Scaffold / architecture | **Ahead of plan** — clean systems, expandability hygiene |
| FEEL constants (move/ritual/mana pools) | **Mostly matched** |
| Core loops (select → duel → abilities → telegraphs) | **Present** |
| Identity-critical win conditions | **Diverged** — see P0 |
| Field ecology / ritual nuance | **Partial** |
| Arena dressing / vault locomotion | **Thin vs reference** |
| Manual side-by-side feel (§11) | **Still open** |

**Bottom line:** The port is playable and structurally healthy, but a skilled player **can** tell the builds apart on **round loss rules**, several **ritual/ability edge systems**, and **arena density**. Treat the lists below as review tickets, not a rewrite.

---

## How to use this for code-review

Each item is a **standalone cherry-pick unit**:

1. Pick a priority band (P0 → P3).  
2. One PR per unit (or tight pair).  
3. Acceptance = bullet under **Done when**.  
4. Do **not** reopen architecture shave unless a unit forces it.

---

## P0 — Identity / win-condition (review first)

### P0.1 Player round loss = mana empty (not HP)

| | |
|--|--|
| **Plan §3.1** | Player loses round on **mana ≤ 0** (except mid-ritual / channeling). Enemy loses on **HP ≤ 0**. |
| **Reference** | `main.ts` calls `onPlayerManaZero()` when `playerMana <= 0 && !channeling && !ritualPending`. Enemy: `onEnemyHpZero()`. |
| **New** | `MatchState` only has `onPlayerHpZero` / `onEnemyHpZero`. `Combatant.isManaDefeated()` exists but is **not** wired to match end. Comment claims “HP-only rounds.” |
| **Impact** | Core design (mana-as-posture). Tether / drain / telegraphs change meaning if mana never ends the round. |
| **Files** | `src/match/MatchState.ts`, `src/match/CombatLoop.ts`, ritual handoff / cast paths (exceptions), HUD toast copy |
| **Done when** | Player mana hits 0 outside protected channel/handoff → round loss. Enemy still HP-driven (match reference). Tests for both. |

### P0.2 Manual side-by-side feel pass (non-code gate)

| | |
|--|--|
| **Plan §11** | Still open. |
| **Checklist** | Same seed · movement (roll i-frames, sprint, crouch ward) · ritual interrupt refund · fireball charge curve · tornado fling · raincloud in water · steam fusion · dodge +0.5 MP · first-to-3. |
| **Done when** | Notes written (pass/fail per item). Failures become P1 tickets. |

---

## P1 — Gameplay parity gaps (high value)

### P1.1 Ritual contest: enemy slow while player channels

| | |
|--|--|
| **Plan §3.3** | Brawl contest: enemy move ×**0.52** while player channels. |
| **Reference** | `RitualSystem.RITUAL_CONTEST_ENEMY_SLOW = 0.52` |
| **New** | No contest slow found under `src/ritual`. |
| **Done when** | Enemy in/near contested brawl ritual is slowed while player channels; unit or loop test. |

### P1.2 Late-channel zone regen

| | |
|--|--|
| **Plan §3.3** | Late channel (≈0.6–0.9 progress, in core): **+0.3 mana/s** zone regen. |
| **Reference** | Wired in old main ritual tick (`zoneRegenBonus`). |
| **New** | Not found on ritual/player regen path. |
| **Done when** | Player gains documented late-channel regen only in window + core; no double-dip with normal regen. |

### P1.3 Water pool projectile wall

| | |
|--|--|
| **Plan §3.5** | Water pool **rim blocks projectiles**. |
| **Reference** | `combat/PoolProjectileWall.ts` + `wallInnerFrac: 0.85` in class JSON. |
| **New** | No wall helper; fireball/enemy bolts ignore pool rim. JSON has no `wallInnerFrac`. |
| **Done when** | Projectiles blocked/reflected per design at rim; tests port *behavior* of old pure math (re-implemented). |

### P1.4 Class balance table (matchup mults)

| | |
|--|--|
| **Plan §2.3 / §3.5** | `classBalance.json` counters / damage & stun adjust. |
| **Reference** | `ClassBalanceResolver` on spell damage + stun. |
| **New** | File **absent**; no resolver. |
| **Done when** | Data file + pure adjust helpers + applied on player/enemy ability damage/stun paths. |

### P1.5 Element interaction **numbers** audit

| | |
|--|--|
| **Plan** | Element table re-authored; values should feel like reference. |
| **Reference examples** | Electric+water: manaDrain **4.5**, duration **2.2**, radius **3.5**. |
| **New** | Hardcoded in `elementInteractions.ts` — e.g. conduct `bonusMana: 0.8`, stun `0.25` (much softer). |
| **Impact** | Ecology reads “same labels,” different fight. |
| **Done when** | Side-by-side table (old JSON vs new constants) signed off; numbers updated or intentional deltas documented. |

### P1.6 Arcane + zone TTL (+3s on ritual fusion)

| | |
|--|--|
| **Plan §3.6** | arcane+\* → zone TTL +3s. |
| **Reference** | `arcane_amplify` / zone_extend. |
| **New** | Arcane+fire → Rune Ember only; no general +3s TTL amplify found. |
| **Done when** | Ritual-arcane overlap extends zone TTL per design. |

---

## P2 — Completeness / polish parity

### P2.1 Ledge vault locomotion

| | |
|--|--|
| **Plan §3.2** | Ledge vault ~0.93s when step drop in range. |
| **Reference** | Vault flags on summon/char models; arena ledge helpers. |
| **New** | No player vault; “vault” is only a dungeon **room kind**. |
| **Done when** | Optional for v1.5 — either implement or mark plan “deferred” with reason. |

### P2.2 Terrain / surface dressing

| | |
|--|--|
| **Reference** | `public/models/terrain`, surface textures, plinths, shrine props. |
| **New** | `public/models/{fighters,abilities}` only. Dungeon is geometry + tiles, thinner look. |
| **Done when** | Critical shrine/ritual props present or plan accepts sparse arena. |

### P2.3 Mid-match class hotkeys 4–8

| | |
|--|--|
| **Plan §3.5** | Digits 4–8 select class (legacy). |
| **New** | Loadout locked at char select; Shift+1–4 is **model** swap, not class. |
| **Done when** | Either reintroduce mid-match class swap **or** update plan: “loadout lock-in is intentional.” |

### P2.4 Enemy defeat only HP (confirm vs player mana)

Already covered under P0.1 — keep enemy HP-only; do not invent enemy mana-loss win unless reference changes.

### P2.5 Water / mana restore magnitudes

| | |
|--|--|
| **Reference JSON** | `manaRestoreMin/Max` 20–50 (percent-style in old scaling). |
| **New** | Hardcoded grant **2.5** mana on water entry (`FieldZoneSystem`). |
| **Done when** | Restore uses spell data + channel frac; matches design curve. |

### P2.6 Ability / ecology pure-logic tests depth

| | |
|--|--|
| **Reference** | Many combat unit tests (fireball charge, tornado fling, pool wall, raincloud, water scaling). |
| **New** | Solid architecture tests; thinner ability *math* coverage. |
| **Done when** | Port-critical curves (fireball 5→30, fling, wall) have pure tests. |

---

## P3 — Nice / post-parity (do not block “feel green”)

| ID | Item | Notes |
|----|------|--------|
| P3.1 | Rival shared full loco graph | Plan already “basic done” |
| P3.2 | Body tilt / cloth on all playables | RobeCloth exists; not full parity |
| P3.3 | `abilityModels.json` registry | Props now on spell `propUrl` — OK if complete |
| P3.4 | Card art density / full Waves dump | Demo roster intentional 3 cards |
| P3.5 | Multiplayer / on-chain | Explicitly out of port |

---

## What already matches (do not re-review as gaps)

Keep these **out** of the next review unless a regression appears:

| Area | Evidence |
|------|----------|
| FEEL move/roll/air/ritual/mana pools/rounds | `src/data/feel.ts` ≈ plan §10 |
| Char select dual loadout + gear + rival | CharSelect + TableBoot |
| Ritual interrupt refund + handoff epoch | `ritualHandoff`, HandSystem tests |
| Five classes + systems | field/* + cast/system dispatch |
| Telegraph kit names | Mana Rake, Shock Ring, Ritual Hunt, Double Tap |
| Melee range 3.2, cast aim ~5.5m | MeleeSystem / PlayerCastController |
| Fireball charge curve 5→30 | `fireballDamage` tests |
| Summon cap 3, attack CD 2.2s | SummonSystem |
| Ritual duration mult far/brawl | `ritualDurationMultiplier` |
| Water slow as fraction 5–15% | `1 - slow` with slow 0.05–0.15 |
| Pause + rebinds | PauseMenu (visual polish v0.5) |
| Clean-room rule | No imports from old `src/` |
| Architecture hygiene | v0.4–0.5 shave + content expand docs |

---

## Suggested review / PR order (cherry-pick queue)

```
PR-A  P0.1  Mana-zero player defeat (+ tests)          [must]
PR-B  P1.1  Ritual contest enemy slow 0.52             [must for ritual feel]
PR-C  P1.2  Late-channel +0.3 MP/s                     [must for ritual feel]
PR-D  P1.3  Pool projectile wall                       [ability feel]
PR-E  P1.5  Element number audit + patch               [ecology feel]
PR-F  P1.4  classBalance.json + resolver               [depth]
PR-G  P1.6  Arcane zone TTL                            [depth]
PR-H  P2.5  Water mana restore from data               [tuning]
PR-I  P0.2  Manual feel harness notes                  [gate]
PR-J  P2.x  Vault / terrain / mid-match class          [explicit accept or defer]
```

**Skip for this queue:** Mana Jam, session trim, lifecycle enum, CombatLoop diet (orthogonal to parity).

---

## §11 definition of done — status

| Item | Status |
|------|--------|
| Four playables full clips | Done |
| Seeded dungeon, first-to-3 | Done (win condition semantics see P0.1) |
| Ritual → summon → tether → interrupt refund | Done |
| Enemy telegraphs + melee disrupt | Done |
| Five class abilities + element table | Done (numbers/softness see P1.5) |
| Gear + statuses | Done (light) |
| Pause + rebinds + char select | Done |
| Zero lines from old src | Done |
| Side-by-side feel check | **Open** |
| Unit tests green | Done (106+) |

---

## Data inventory delta

| Reference `public/data` | New | Action |
|-------------------------|-----|--------|
| classAbilities.json | yes (v3 typed) | keep; add wallInnerFrac if P1.3 |
| gear.json | yes | OK |
| cardData / summonModels | yes | OK |
| elementInteractions.json | **no** (TS table) | either file or document TS as SSOT |
| classBalance.json | **no** | P1.4 |
| abilityModels.json | **no** (propUrl on spells) | OK if complete |
| arenaSurfaceTextures / terrain* | **no** | P2.2 |
| enemyModel.json | fighters.json | OK |

---

## One-line summary for the next code-review prompt

> Review and implement parity queue PR-A → PR-I from `PARITY_REPORT.md`: fix player mana-zero defeat, ritual contest/late-channel, pool projectile wall, element numbers, optional classBalance; exclude Mana Jam; do not architecture-shave.

---

_Canonical path: `PARITY_REPORT.md` at repo root._
