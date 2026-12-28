# MAIN_SHAVE_PLAN — Decompose `main.ts` god-object

**Repo:** Card-Summoner  
**Date:** 2026-07-11  
**Target:** `main.ts` under ~250 lines (composition + tick only)  
**Baseline at plan write:** ~1390 lines  
**Status (v0.4.9):** **Steps 1–10 done** — Step 9 complete: field subsystems + spawn helpers; façade ~233 lines  
**Pattern:** `TableBoot`, `FighterLoader`, `MatchChrome`, `CastGate`, `ritualHandoff`, `MatchEpoch`

This is the **single** shave plan (merged from the short status doc and full architecture write-up).

---

## At a glance

| Step | Module | Owns | Status |
|------|--------|------|--------|
| 0 | Contract / smoke | parity while moving | Done |
| 1 | `MatchFeedback` | toast, hurt flash, status | **Done** |
| 2 | `DungeonSession` | dungeon map, arena mesh, rebuild + fan-out | **Done** |
| 3 | `MeleeSystem` | F melee + cancel channel | **Done** |
| 4 | `PlayerCastController` | Q/E + ritual 1–3 + ability callbacks | **Done** |
| 5 | `GameplayInputRouter` | keydown/keyup → intents | **Done** |
| 6 | `CombatLoop` + damage helpers | live combat frame | **Done** |
| 7 | `MatchHudPresenter` | HUD / minimap / hand / status paint | **Done** |
| 8 | `GameSession` | lifecycle; slim `main` | **Done** |
| 9 | `ClassAbilitySystem` split | ability god-file | **Done** — Runtime + Zone/Fireball/Cloud/Grave systems |
| 10 | Optional depth | intents, events, tests, enter extract | **Done** |

### Rules

- Each step: tests + typecheck green; `wc -l src/main.ts` goes down.
- No new god-bag that re-hosts 40 `let`s and a 400-line tick.
- Prefer push-down onto existing systems over anonymous utils.

### Success metrics

| Metric | Pre-shave | Goal | v0.4.6 actual |
|--------|-----------|------|----------------|
| `main.ts` lines | ~1390 | **&lt; 250** | **~76** |
| Combat policy in `main` | Yes | **No** | **No** |
| Input routing in `main` | Yes | **No** | **No** |
| HUD assembly in `main` | Yes | **No** | **No** |
| New god-file | — | **Forbidden** (CombatLoop &lt; ~400) | CombatLoop ~257; GameSession ~701 (watch) |

---

## North star (what “done” looks like)

| Layer | Owns | Does **not** own |
|--------|------|------------------|
| `main.ts` (~150–250 lines) | DOM grab, construct session, `tick()`, HMR | Combat math, cast policy, AI wiring |
| `GameSession` | Lifecycle: select ↔ playing, pause, soft-reset, enter | Per-system update details |
| `CombatLoop` | One frame of live combat (ordered systems) | Input, char-select, boot |
| `GameplayInput` | Key routing → intents | Side effects inline in listeners |
| Presenters | HUD / minimap / hand / status paint | Mutating combat state |

**Code-judo rule:** every extract must **delete** closed-over `let`s and dual paths, not invent a `Game` bag that still has 40 fields and a 400-line `tick`.

**Hard stop:** if a PR moves code but `main` stays >1k with the same branches, reject it and reframe.

---

## What actually lived in `main` (pre-shave map)

Rough ownership clusters (for extract order):

1. **Bootstrap / wiring** — DOM, scene, systems construct, TableBoot host (~200)
2. **Session lifecycle** — enter, char select return, pause, soft-reset, dungeon rebuild (~200)
3. **Cast / ritual / melee intents** — `tryBegin*`, `tryMelee`, ability callbacks (~250)
4. **Input listeners** — keydown/keyup order soup (~100)
5. **Combat tick** — player/enemy/status/tether/telegraph/summon (~250)
6. **Match chrome paint** — HUD flags, hand panel, minimap, status string (~150)
7. **Misc** — toast, hurt flash, tutorial, test drains, map fog (~100)

---

## Principles for every step

1. **One seam per PR** — shippable, tests green, playable after each.
2. **Deps in, effects out** — constructors take interfaces; no reaching into module-level `let player`.
3. **Prefer push-down** — logic belongs on the system that already owns the data (`EnemyController`, `SummonSystem`, etc.), not a new “manager.”
4. **Snapshot for UI** — paint from a readonly frame object; don’t re-query half of combat for strings.
5. **Don’t extract `ClassAbilitySystem` first** — still a second god file (~1.5k). Shave `main` first so ability extract has a clean caller.

---

## Step-by-step plan

### Step 0 — Freeze the contract (½ day, no behavior change)

**Goal:** know what “parity” means while moving code.

- List public-ish entry points: enter match, soft-reset, pause, cast Q/E, ritual 1–3, melee, round end.
- Add/keep smoke: `npm test`, `npm run typecheck`, manual 60s play loop after each step.
- Optional: tiny `__cs` debug surface stays in `main` only until session owns it.

**Exit:** you can reject any PR that changes feel without a named reason.

---

### Step 1 — `MatchFeedback` (toast / hurt / status) (~80 lines out)

**Why first:** pure plumbing, zero combat policy, unblocks every later module.

**Create:** `src/ui/MatchFeedback.ts`

```ts
// toast(msg), flashHurt(), setStatus(msg)
// owns combatToastT decay if you want — or leave decay in session tick
```

**Move:** `toast`, `flashHurt`, `setStatus`, toast timer state.

**main becomes:** `feedback.toast(...)`.

**Exit:** `main` −50–80 lines; no gameplay change.

**Shipped as:** `src/ui/MatchFeedback.ts`

---

### Step 2 — `DungeonSession` (arena ownership) (~60–90 lines)

**Why:** dungeon rebuild is a closed world concern leaking into match reset.

**Create:** `src/world/DungeonSession.ts`

Owns: `dungeon`, `arenaRoot`, `rebuild(seed)`, `seedFromUrl/parseSeedInput` glue.

API:

```ts
class DungeonSession {
  get map(): DungeonMap
  rebuild(seed?: number): void  // dispose mesh, generate, rebuild mesh
  onChange(fn: (d: DungeonMap) => void): void  // fan-out once
}
```

**Push-down:** on rebuild, session notifies registered systems (rituals, summons, abilities, enemy, minimap, player) instead of `main` listing 8 setters.

**Exit:** `rebuildDungeon` gone from `main`; soft-reset only says `dungeon.rebuild` + match reset.

**Shipped as:** `src/world/DungeonSession.ts`

---

### Step 3 — `MeleeSystem` (tryMelee extraction) (~100 lines)

**Why:** large pure combat intent with clear inputs; good template for later intents.

**Create:** `src/combat/MeleeSystem.ts`

```ts
trySwing(ctx: {
  player, enemy, rituals, enemyRituals, summons,
  playerPool, enemyPool, match, feedback, chase
}): void
```

Constants (`MELEE_RANGE`, CD, siphon) live here.

**Do not** leave CD on a free `let meleeCd` in `main` — own it inside `MeleeSystem`.

**Exit:** key router calls `melee.trySwing()`; tests optional for cone/range helpers if you extract pure math.

**Shipped as:** `src/combat/MeleeSystem.ts`

---

### Step 4 — `PlayerCastController` (ability + ritual begin/release) (~200 lines)

**Why:** this is the remaining “policy in main” cluster; `CastGate` already exists.

**Create:** `src/combat/PlayerCastController.ts` (name free — keep it next to CastGate)

Owns:

- `abilityHeldSlot`
- `tryBeginAbility` / `tryReleaseAbility` / `tryBeginRitual`
- `abilityCallbacks()` factory (or `AbilityBridge` with pool/status/match hooks)
- `abilityTarget()` (needs camera forward + player pos)
- cast anim start/stop helpers

Depends on: `CastGate`, hand, rituals, abilities, pools, gear, summons, epoch/handoff (already extracted).

**Wire ritual callbacks once in constructor**, not in `main` module scope.

**Exit:** `main` has no Q/E/1–3 cast logic — only “forward key to cast controller.”

**Shipped as:** `src/combat/PlayerCastController.ts`

---

### Step 5 — `GameplayInputRouter` (delete listener spaghetti) (~100 lines)

**Why:** third capture path (char select / pause / bubble) needs one ordered owner.

**Create:** `src/input/GameplayInputRouter.ts`

Single `attach(window)` with documented order:

1. Pause rebind capture  
2. Pause toggle (allowed phases)  
3. If `combatInputBlocked` → stop  
4. Dev model swap / ritual / cast / melee / R / N / M / test drains  

**Code-judo:** intents only (ideal form):

```ts
type Intent =
  | { type: 'pause_toggle' }
  | { type: 'cast_begin'; slot: 0|1 }
  | { type: 'ritual'; slot: 0|1|2 }
  | { type: 'melee' }
  | { type: 'soft_reset' }
  // ...
```

Router maps `KeyboardEvent` → host/controller methods. That kills “if Digit1 then tryBeginRitual” trees growing forever.

**Exit:** `main` has no raw `window.addEventListener('keydown')` combat logic.

**Shipped as:** `src/input/GameplayInputRouter.ts`

---

### Step 6 — `CombatLoop` (the big one — audit’s “next extract”) (~250–350 lines)

**Why:** this is the real god-object core. Everything else is scaffolding.

**Create:** `src/match/CombatLoop.ts` (or `src/combat/CombatLoop.ts`)

```ts
class CombatLoop {
  update(dt: number): { hasPlayer: boolean }
}
```

**Live frame order** (keep explicit, document once — do not scatter):

1. Player loco  
2. Hand auto-draw  
3. Ward + shield VFX  
4. Rituals (player/enemy interrupt)  
5. Class abilities + cast anim ownership  
6. Status + burn DoT → HP zero  
7. Player move mult (water zone × status)  
8. Air fling / lift  
9. Enemy AI + projectiles + visual  
10. Telegraphs  
11. Summons tether + attack  
12. Pool regen  
13. Final HP-zero checks  

**Code-judo opportunities inside this step (do them while extracting):**

| Smell (pre-shave) | Cleaner model |
|-------------------|---------------|
| HP-zero checked in 5 places | one damage path that notifies match once |
| Enemy AI result unpacked in main | callbacks / structured events |
| Summon damage ×4 magic numbers | named FEEL constants or methods on SummonSystem |
| `applyEnemyHit` free function | method on CombatLoop / damage helper |

**Paused/select/respawn:** only idle mixer + ward off + camera — tiny branch, not a second copy of combat.

**Exit:** `tick()` in main is:

```ts
session.frame(dt);
app.renderer.render(...);
```

**Shipped as:** `src/match/CombatLoop.ts`

---

### Step 7 — `MatchHudPresenter` (paint only) (~150 lines)

**Why:** HUD string assembly is noise next to sim.

**Create:** `src/ui/MatchHudPresenter.ts`

```ts
present(frame: HudPresentInput): void
// writes: GameHUD, MiniMap, HandPanel, #status
```

**Frame inputs** built by session **after** sim:

- pools, scores, phase, paused  
- loadout defs, cooldowns, channel  
- summon counts, map pips, fog reveal  
- hand slots + ritual progress  

**Code-judo:** stop recomputing `getClassDef` / flags mid-paint if frame already has them.

**Exit:** `if (entered) { huge hud block }` gone from main.

**Shipped as:** `src/ui/MatchHudPresenter.ts`

---

### Step 8 — `GameSession` composition root (~200–300 lines leave main)

**Why:** bind Steps 1–7 so `main` stops owning 30 `let`s.

**Create:** `src/app/GameSession.ts`

Owns:

- systems construction
- `entered` / `enteringMatch` / `paused`
- `matchEpoch`, `match`, pools  
- `enterFromCharSelect`, `returnToCharSelect`, `softReset`, `setPaused` / `forceUnpause`  
- `frame(dt)` → combat loop + presenter + toast decay  
- TableBoot host methods as session methods  

**main.ts end state:**

```ts
const session = new GameSession({ ... });
function tick() {
  requestAnimationFrame(tick);
  session.frame(clock.getDelta());
  renderer.render(scene, camera);
}
tick();
```

**Target:** `main.ts` **&lt; 250 lines**, ideally **&lt; 180**.

**Shipped as:** `src/app/GameSession.ts` + thin `src/main.ts` (~76 lines)

---

### Step 9 — Second god-file: `ClassAbilitySystem` (after main is thin)

**Do not start this before Step 6–8.** Callers must be stable.

Split by responsibility (separate PR series):

| Module | Content |
|--------|---------|
| `AbilityLoadout` | Q/E select, CD, channel state machine |
| `FieldZones` | water/air/fire/death zones + tick |
| `Projectiles` | fireballs |
| `Raincloud` / `Grave` | electric + death specials |
| `AbilityCatalog` | JSON load + `getClassDef` |

**Facade:** keep `ClassAbilitySystem` as a thin façade so `PlayerCastController` doesn’t thrash.

**Status (v0.4.8):** **Done.**

| Module | Path |
|--------|------|
| Catalog | `AbilityCatalog.ts` |
| Types | `abilityTypes.ts` |
| Loadout / channel / CD | `AbilityLoadout.ts` |
| Visuals | `abilityVisuals.ts` |
| Zone queries | `fieldZoneQueries.ts` |
| Runtime | `AbilityRuntime.ts` |
| Zones + wisps + ecology | `FieldZoneSystem.ts` |
| Fireballs | `FireballSystem.ts` |
| Raincloud | `RaincloudSystem.ts` |
| Grave | `GraveSystem.ts` |
| Façade | `ClassAbilitySystem.ts` (~233 lines) |

Façade is loadout + mana gate + begin/release dispatch only. All mesh spawn is in systems.

---

### Step 10 — Optional depth (only if Step 8 is solid)

- **Single input capture pipeline** documented (CharSelect capture vs pause vs gameplay) — order tests.
- **CombatLoop unit tests** with fake player/enemy (burn → HP zero, tether drain).
- **EnemyController** returns structured `CombatEvents` instead of fat AI result object.
- Kill remaining dual readiness (`tableBoot.isReady` vs combat-ready) if still fuzzy.
- **Split `GameSession`** (~700 lines) — enter/boot vs frame orchestration if it starts growing again.

**Status (v0.4.7):** **Done** for the listed items:

- Typed `GameIntent` + map/dispatch in `GameplayInputRouter`
- `CombatEvents` + event-native `EnemyController.update` + `CombatLoop.applyCombatEvents` (adapter removed v0.4.11)
- Tests: AbilityLoadout, fieldZoneQueries, CombatEvents, CombatLoop.events
- Enter flow extracted to `app/matchEnter.ts` (dual readiness: table ready + `isCatalogLoaded`)
- GameSession thinner (~667 lines); further split still optional

---

## Recommended PR sequence (ship order)

| PR | Step | Approx Δ main | Risk |
|----|------|----------------|------|
| 1 | 0 + 1 Feedback | −70 | Low |
| 2 | 2 DungeonSession | −80 | Low |
| 3 | 3 MeleeSystem | −100 | Low–med |
| 4 | 4 CastController | −200 | Med |
| 5 | 5 InputRouter | −100 | Med (input order) |
| 6 | 6 CombatLoop + damage path | −300 | **High** — playtest hard |
| 7 | 7 HudPresenter | −150 | Low |
| 8 | 8 GameSession + slim main | −300 + rewire | Med |
| 9+ | 9 Ability split | n/a (field/) | High |

**Do not** merge 4+5+6 in one PR if doing incrementally. CombatLoop alone is enough to break feel.  
*(v0.4.6 shipped Steps 1–8 in one architecture pass; playtest still recommended.)*

---

## Anti-patterns (reject these “extracts”)

1. **`class Game { everything }`** with the same `tick()` body — file rename, not architecture.  
2. **Passing 25-arg context objects** into every function — group into `CombatWorld` / `MatchSides` instead.  
3. **Extracting HUD before CombatLoop** then threading 40 getters — paint wants a frame snapshot.  
4. **“Utils.ts” dumping tryMelee + toast + rebuild** — no ownership.  
5. **Growing `main` during extracts** — every PR must print `wc -l src/main.ts` going **down**.

---

## Target dependency graph

```
main
  └─ GameSession
       ├─ TableBoot / FighterLoader / CharSelect / MatchChrome / PauseMenu
       ├─ DungeonSession
       ├─ GameplayInputRouter ──► intents
       │     ├─ PlayerCastController ──► CastGate, ritualHandoff, abilities
       │     └─ MeleeSystem
       ├─ CombatLoop
       │     ├─ player / enemy / statuses / telegraphs / summons / rituals
       │     └─ applyEnemyHit ──► MatchState + MatchFeedback
       └─ MatchHudPresenter ──► GameHUD, MiniMap, HandPanel
```

---

## What to do first (historical)

**PR1 = Step 1 + 2** (feedback + dungeon). Boring, safe, teaches the “owned subsystem + fan-out” pattern without touching combat feel. Then **Melee → Cast → Input → CombatLoop** in that order so the dangerous extract (`CombatLoop`) has thin callers.

---

_Canonical plan path: `MAIN_SHAVE_PLAN.md` at repo root. Steps 1–8 shipped in v0.4.6; Step 9+ open._
