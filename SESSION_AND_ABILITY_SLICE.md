# Session & ability slice plan

**Source:** code-review of `MAIN_SHAVE_PLAN` implementation (2026-07-11).  
**Repo:** Card-Summoner  

This document is the report that produced **Track A** (GameSession slice) and **Track B** (ability field systems). Execution status is noted at the bottom.

---

## Part 1 — Audit: was MAIN_SHAVE_PLAN implemented properly?

### Verdict (at review time)

| Question | Answer |
|----------|--------|
| Main shave (Steps 1–8) properly done? | **Yes** — `main.ts` ~76 lines |
| Full plan complete? | **No** — Step 9 incomplete; Step 10 partial quality |
| Safe for KotS features? | Yes for combat/economy; ability system still a maintainability risk |

Tests were green; typecheck clean. Success metrics for **`main.ts`** were met. That does **not** mean the whole plan was finished.

### Scorecard

| Step | Plan claim | Reality | Grade |
|------|------------|---------|-------|
| **1** MatchFeedback | toast/status/hurt | Done | **Pass** |
| **2** DungeonSession | map + rebuild fan-out | Done | **Pass** |
| **3** MeleeSystem | owns CD + swing | Done | **Pass** |
| **4** PlayerCastController | Q/E + ritual + handoff | Done | **Pass** |
| **5** Input router | keys → controllers | GameIntent map/dispatch | **Pass** |
| **6** CombatLoop | ordered live frame | ~290 lines | **Pass** (magic numbers remain) |
| **7** MatchHudPresenter | paint only | Done | **Pass** |
| **8** GameSession + slim main | composition root | Done; **session still fat** | **Pass*** |
| **9** Ability split | catalog, zones, projectiles, cloud, grave | Was partial at review | See status |
| **10** Depth | intents, events, tests, enter | Mostly done | **Mostly pass** |

### Structural problems flagged at review (resolved in v0.4.8–0.4.11)

1. **Step 9 unfinished** → façade ~233 lines; systems own ticks (**Done**).  
2. **GameSession gravity well** → Track A + TableBoot host extract (~475) (**Done**; stretch &lt;350 deferred).  
3. **CombatEvents as adapter** → event-native AI; adapter deleted (**Done** v0.4.11).  
4. **Half-finished purity** → immutable loadout + FEEL mults (**Done**); dual readiness left as-is.  
5. **Stale metrics** → updated in this doc + CHANGELOG.

### What was solid

- `main` bootstrap-only; dependency graph matches plan intent.  
- Economy integrity (mana gate, epoch, canManifest, commit-after-manifest) still present.  
- Intent dispatch + matchEnter dual readiness earn their keep.

---

## Part 2 — Next plan (from the same review)

### Principles

1. **Own data where it ticks** — fireball list lives in `FireballSystem`, not mega-façade private arrays.  
2. **Shared runtime context** — one `AbilityRuntime` bag, not 20-arg methods.  
3. **Façade stays thin** — loadout + begin/release dispatch + fan-out `update()`.  
4. **GameSession = factory + lifecycle shell** — do not own every private helper.

---

### Track A — Slice `GameSession` (~667 → ~250–350 target)

#### A1. `createMatchSystems()` factory (`src/app/createMatchSystems.ts`)

Move out of constructor: hand, rituals, summons, telegraphs, abilities, gear, statuses, wardShield, scene.add roots.

```ts
export interface MatchSystems { hand, rituals, enemyRituals, summons, telegraphs,
  abilities, gear, rivalGear, statuses, wardShield }
export function createMatchSystems(scene, dungeon): MatchSystems
```

#### A2. `MatchUiBundle` (`src/app/MatchUiBundle.ts`)

Owns: CharSelect, GameHUD, MiniMap, HandPanel, PauseMenu, MatchChrome, MatchHudPresenter, MatchFeedback wiring.

Session calls `ui.present` / pause show only.

#### A3. `MatchLifecycle` (`src/app/MatchLifecycle.ts`)

Owns: `entered`, `enteringMatch`, `paused`, tutorial, `returnToCharSelect`, `dismissOverlay`, `setPaused` / `forceUnpause`, map fog flags.

**Code-judo:** pause + soft-reset as one state machine (optional follow-up), not five booleans.

#### A4. Session left with

```ts
class GameSession {
  frame(dt) {
    // camera look
    combat.update(dt);
    ui.present(...);
  }
  // thin public API: softReset, rebuildDungeon, tryMelee
}
```

**PR order:** A1 → A2 → A3 (each PR shrinks `GameSession.ts`).

**Risk:** low–med (mostly move).

---

### Track B — Pull fireball / raincloud / grave out of ability façade

#### Target layout

```
src/field/
  AbilityCatalog.ts          # catalog
  AbilityLoadout.ts          # channel/CD
  abilityTypes.ts
  abilityVisuals.ts
  fieldZoneQueries.ts
  AbilityRuntime.ts          # shared ctx
  FieldZoneSystem.ts         # zones + wisps + ecology + water/air spawn
  FireballSystem.ts          # fireballs + spawn
  RaincloudSystem.ts         # electric cloud
  GraveSystem.ts             # death grave
  ClassAbilitySystem.ts      # thin façade
```

#### B0. `AbilityRuntime`

Shared: `root`, `cbs`, `dungeon`, `gear`, `summons`, `dispose`, `snapFloor`, prop cache.

#### B1. `FieldZoneSystem`

Zones, wisps, tick ecology, dispel; later `spawnWaterPool` / `spawnTornado`.

#### B2. `FireballSystem`

Projectiles + impact patches → zones; `spawn(def, target, frac)`.

#### B3. `RaincloudSystem`

Cloud spawn + strike tick.

#### B4. `GraveSystem`

Gravestone + risen ally.

#### B5. Thin façade

`begin` / `release` / `update` only — mana gate + route to systems.

**Hard exit (review):** façade **&lt; ~400 lines** (stretch **&lt; 250** after spawn helpers move).

---

### Recommended PR sequence (original)

| PR | Work | Risk |
|----|------|------|
| 1 | A1 createMatchSystems | Low |
| 2 | A2 MatchUiBundle | Low |
| 3 | B0 + B1 FieldZoneSystem | Med |
| 4 | B2 FireballSystem | Med |
| 5 | B3 RaincloudSystem | Med |
| 6 | B4 Grave + thin façade | Med |
| 7 | A3 MatchLifecycle | Med |
| 8 | Enemy AI returns events only | Low–med |
| 9 | FEEL mults + input map tests | Low |

---

### Code-judo preferences (from review)

1. One `AbilityRuntime` — kill dispose/snapFloor/cbs duplication.  
2. Zones as ground-truth for field contents; raincloud only *reads* zones.  
3. Enemy AI → events only; delete adapter once native.  
4. Pause as enum longer-term.  
5. Immutable loadout snapshot (not live mutable array).

---

## Execution status (updated as work lands)

| Item | Version | Status |
|------|---------|--------|
| MAIN_SHAVE Steps 1–8 | v0.4.6 | **Done** |
| Step 9 partial (catalog/loadout/queries) | v0.4.7 | Superseded |
| Track B — field systems | v0.4.8 | **Done** |
| Track B — spawn helpers on systems | v0.4.9 | **Done** · façade ~233 lines |
| Track A — GameSession slice | v0.4.10 | **Done** |
| **Enemy AI event-native** | **v0.4.11** | **Done** · `update()` → `CombatEvent[]`; adapter deleted |
| **FEEL damage mults + input map tests** | **v0.4.11** | **Done** |
| **Immutable loadout snapshot** | **v0.4.11** | **Done** |
| Further GameSession thin | v0.4.11 | **Done** · ~475 lines + `createTableBootHost` (stretch &lt;350 deferred) |
| Review follow-up (bugs/FEEL/tests) | **v0.4.12** | **Done** · atomic deck · pay-on-success · FEEL scale at apply · honest tests |

### Track A delivered (v0.4.10)

| Module | Role |
|--------|------|
| `src/app/createMatchSystems.ts` | Combat systems factory + dungeon bind + gear sync |
| `src/app/MatchUiBundle.ts` | Char select + match chrome |
| `src/app/MatchLifecycle.ts` | Entered / paused / tutorial / overlay / fog flags |
| `src/app/GameSession.ts` | Thin shell: wire + frame + enemy/boot |

### PR 8–9 delivered (v0.4.11)

| Change | Detail |
|--------|--------|
| `EnemyController.update` | Returns `CombatEvent[]` only (HP already FEEL-scaled) |
| `eventsFromEnemyAi` | **Deleted** — CombatLoop applies events directly |
| FEEL mults | `enemyBoltHpMult`, `telegraphHpMult`, `summonAttackHpMult`, melee/cleave constants in `feel.ts` |
| `GameplayInputRouter` tests | `mapKeyDown` + dispatch coverage |
| `AbilityLoadout.loadout` | Immutable snapshot (not live mutable array) |
| `createTableBootHost` | Boot host wiring pulled out of session |

See also: `MAIN_SHAVE_PLAN.md` (original main.ts shave), `CHANGELOG.md`.

---

_Canonical path for this report: `SESSION_AND_ABILITY_SLICE.md` at repo root._
