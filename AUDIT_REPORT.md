# Full-repo audit — approval round

**Date:** 2026-07-11  
**Repo:** Card-Summoner (`v0.4.3` lineage)  
**Scope:** Entire codebase — combat, match, boot, UI, input  
**Tests at audit:** 70 green  

**Verdict: not ship-clean.** Core loop is playable, but several economy / pause / boot races are real bugs. Below is a fix list ordered for an approval pass.

`main.ts` is still **~1343 lines** (god-object). Structural debt is real; bugs first.

---

## Blockers (fix next)

| # | Issue | Where | What breaks |
|---|--------|--------|-------------|
| **B1** | **Class abilities cast with no mana gate** | `ClassAbilitySystem` begin/release | Empty mana → hold Q → release still spawns water/fire/etc. `drainMana` clamps to 0; effect still lands. |
| **B2** | **Cast / ritual while paused** | `main` key handlers | `paused` freezes sim; Q/E/1–3 still fire. Melee is gated; casts aren’t. |
| **B3** | **Async ritual handoff after reset** | `main` ritual `onComplete` | `commitRitual` + `await manifest` with no gen token. Soft-reset/round clear can still spawn a ghost summon when GLB finishes. |
| **B4** | **Confirm load can hang forever** | `main` `setOnConfirm` | First load has 8s timeout; **retry has none**. `enteringMatch` stuck → Space dead. |
| **B5** | **TableBoot watchdog re-locks seal** | `TableBoot.run` | Watchdog unlocks, then later `setReady(false)` / gear/deck can still mutate after enter or re-disable the seal mid-race. |

### B1 detail — Class abilities cast with no mana check

**Files:** `src/field/ClassAbilitySystem.ts` (`begin` / `release*` / `castDeath`), `src/main.ts` `tryBeginAbility`

`begin` never looks at mana. Every `releaseWater/Air/Fire/Electric` and `castDeath` call `onDrainPlayerMana(cost)` then still spawn the effect. `Combatant.drainMana` silently clamps to available mana (can drain `0`) and the spell still lands.

**Repro:** Empty mana bar → hold Q (water) → release → pool appears, 0 MP spent (HP cost still applies for water). Same for death press, fireball, tornado, raincloud.

**Fix direction:** Gate `begin` with `mana >= baseCost` (or predicted min cost). On `release`, compute final cost, abort + cancel if `mana < cost` (or partial-cast policy), only then drain and spawn. Wire player mana into `AbilityCallbacks` or pass it into `begin`/`release`.

### B2 detail — Ability cast / release while paused

**File:** `src/main.ts` (`tryBeginAbility`, `tryBeginRitual`, keyup release, keydown 1–3/Q/E)

Combat sim freezes when `paused`, but cast inputs only check `match.isLive()`, not `!paused`. Keyup still calls `tryReleaseAbility`. Melee correctly uses `if (!paused)`.

**Repro:** Mid-fight P → hold Q → release Q → water/fire/etc. still fire while the world is frozen.

**Fix direction:** Early-return on `paused` in begin/release/ritual/draw paths (same as melee). Optionally cancel open channels on pause.

### B3 detail — Async ritual handoff after reset

**Files:** `src/main.ts` ritual callbacks; `src/summon/SummonSystem.ts` `manifest`

`onComplete` commits the hand, then `await summons.manifest(...)`. No generation token. Soft-reset / round start runs `summons.clear()` + pool reset; a late `manifest` still pushes a summon into the new round. Enemy path has the same race after `drainMana`.

**Repro:** Channel a high-latency summon (slow GLB). At handoff, Shift+R soft reset or win a round into reset. When load finishes, a “ghost” summon appears.

**Fix direction:** Manifest token / match-generation id; abort + full refund if token stale. Or keep refund state until manifest settles and clear cancels in-flight manifests.

### B4 detail — Confirm fighter load hang

**File:** `src/main.ts` `charSelect.setOnConfirm`

First attempt races load with 8s timeout; retry has no timeout. On hang, `enteringMatch` stays `true` and further Space/Enter is ignored.

**Fix direction:** Timeout both attempts; always clear `enteringMatch` in `finally`; allow cancel/pick-another while loading.

### B5 detail — TableBoot watchdog races continued boot

**File:** `src/boot/TableBoot.ts`

At `watchdogMs` (8s) `unlock()` runs, but `run()` keeps awaiting gear/deck/etc. After unlock:

- `setReady(false)` can **re-lock the enter seal** if class load finishes late
- `applyGearCatalog` / `setHandPool` can mutate gear + hand **after the player has already entered**
- User can Space in during “Ready” while deck is still empty, then hand fills mid-match

**Fix direction:** Abort token / `cancelled` flag once unlocked; skip post-unlock host mutations, or don’t unlock until all steps finish and only use watchdog as a hard fail that *stops* the pipeline. Never call `setReady(false)` after any unlock.

---

## Major (strong approve-to-fix)

| # | Issue | Where | What breaks |
|---|--------|--------|-------------|
| **M1** | **Failed model swap disposes live rig first** | `FighterLoader.ensure` | Shift+N load fail → mesh gone, player holds disposed rig. |
| **M2** | **Ritual fail path loses card if hand full** | `main` onComplete after `commitRitual` | Mana refunded; card only restored into empty slot. Full hand → card deleted. |
| **M3** | **Soft-reset mid-ritual steals spend** | `hand.reset` + `rituals.clear` | No interrupt/refund; mana + card gone. |
| **M4** | **Auto-draw during channel fills spent slot** | `HandSystem.draw` | Draw ignores `pendingRefund`; interrupt/refund semantics get messy. |
| **M5** | **Ritual + class channel both allowed** | `tryBeginRitual` | Ability blocks ritual; ritual does **not** block ability. Dual cast mess. |
| **M6** | **`getClassDef` throws if class JSON failed** | tick HUD / cast | Fail-open boot → enter → frame spam throws. CharSelect has `safeDef`; match doesn’t. |
| **M7** | **Pause desync on soft reset** | `resetCombatants` sets `paused=false` without `pauseMenu.hide()` | Overlay open, sim running. |
| **M8** | **Combat keys work under open pause menu** | keydown not gated on `pauseMenu.isOpen` | Same family as B2. |
| **M9** | **Summon cap TOCTOU** | `SummonSystem.manifest` | Check count → await load → push; concurrent graves/rituals can over-cap. |
| **M10** | **Idle→full suite upgrade not under gen lock** | `FighterLoader` | In-place upgrade races hard reload / Shift-swap. |

### M1 detail — Failed model swap

On slug change `FighterLoader` disposes the current rig *before* the new load succeeds. Load failure returns `false` with `this.rig = null` while `PlayerController` still references a disposed rig.

**Fix direction:** Keep old rig until new load succeeds; only swap on success.

### M2–M4 detail — Ritual spend/refund not atomic

Issues stacked:

- `commitRitual()` runs *before* manifest success. Fail path manually restores card only into an empty slot; if hand is full, **card is lost** (mana refunded).
- Auto-draw / R `forceDraw` still run while channeling/handoff and will fill the empty spent slot (draw does not respect `pendingRefund`).
- Soft-reset: `hand.reset()` drops `pendingRefund` and `rituals.clear()` skips `onInterrupt` → **spent mana + spent card, no refund**.

**Fix direction:** Keep refund token until manifest settles; block draw into committed slots; `clear`/`reset` must refund or call interrupt; fail path should restore card even if hand full.

### M5 detail — Dual channels

Ability begin blocks if `rituals.isChanneling`. Ritual begin only checks `rituals.isBusy || hand.isBusy` — not ability channel.

**Fix direction:** Mutual exclusion: ritual begin requires `!abilities.isChanneling && abilityHeldSlot == null`.

### M6 detail — Class JSON fail-open

CharSelect uses `safeDef`; match loop calls bare `getClassDef`. Degraded boot → every frame throw in HUD path.

**Fix direction:** Fallback defs (like CharSelect), or refuse enter while class data missing (`tableBoot` readiness split: “UI ready” vs “combat ready”).

### M7–M8 detail — Pause

`resetCombatants()` forces `paused = false` but never `pauseMenu.hide()`. Capture handler only consumes keys when rebind is listening; while open and not listening, Q/E/1–3 still run.

**Fix direction:** Single owner `setPaused`; if `pauseMenu.isOpen || paused`, early-return in game keydown (except P / Escape / rebind).

### M9 detail — Summon cap

`count()` check, then `await rig.load`, then push. Concurrent manifests can both pass the cap check.

**Fix direction:** Reserve a slot synchronously before load; release reservation on failure.

### M10 detail — Suite upgrade race

In-place `loadRemainingAnims` skips the `gen` / `inFlightPromise` machinery.

**Fix direction:** Treat suite upgrade as inFlight work with gen; coalesce duplicate full upgrades onto one promise.

---

## Minor / UX / layout

| # | Issue | Notes |
|---|--------|------|
| **m1** | `#enter-overlay.hidden` is opacity-only | Still full-screen z=5; prefer `display:none` / leave stack. |
| **m2** | Melee always also binds `KeyF` | Rebinding melee away from F still leaves F as melee. |
| **m3** | Mini-map (z6) over left of match HUD (z3) | Layout inset needed. |
| **m4** | Pause only in `playing` phase | Can’t pause during round_end/respawn. |
| **m5** | Enemy knockback ignores `strength` | Fixed slide; callers lie. |
| **m6** | Hand UI uses `hand.isBusy` during handoff | Progress drops while GLB loads. |
| **m7** | PauseMenu panel click listener leak on rebind | `addEventListener` each render, node not replaced. |
| **m8** | FighterPreview ResizeObserver stuck on first host | Rebuild shell → wrong resize target. |
| **m9** | No dispose/HMR teardown for InputMap/camera | Double-bind on hot reload. |
| **m10** | Enemy deck frozen at construct | OK at boot; fragile if deck reassigned. |
| **m11** | `defeatImmune` vestigial for HP-only win rules | Mana no longer ends rounds; flag is half-migrated. |
| **m12** | Enemy knockback / status move mult asymmetry | Rival status move mult not applied. |
| **m13** | Electric release if cloud already exists | Channel cleared, no CD, no refund (niche). |
| **m14** | index.html boot copy is a lie until CharSelect paints | “Click any key to enter” vs seal UX. |
| **m15** | Missing `clearStuck` on return to char select | Held WASD across transition can stick. |

---

## Structural (not “bugs,” but blocks quality approval)

1. **`main.ts` still ~1.3k** — combat tick, input, match orchestration still live there. FighterLoader / TableBoot / MatchChrome were the right cuts; **combat tick** is the next extract.
2. **`ClassAbilitySystem.ts` ~1.5k** — ability + ecology god file; free-cast bugs live in the middle of it.
3. **Dual readiness** — `tableBoot.isReady()` means “unlock attempted,” not “combat data valid.” Split **UI ready** vs **combat ready**, or refuse enter without class JSON.
4. **No single input router** — CharSelect capture + pause capture + bubble gameplay = order-dependent.

---

## What looks solid (don’t thrash)

- HP-only win condition is intentional and consistent
- Demo deck 3-summon lock + WW playable-only
- Fix-free *intent* on ritual (partially implemented; M2/M3 break it)
- Mini-map fog rules + top-left after hand-rail fix
- Suite-level loco upgrade (post idle-enter)
- 70 pure tests green
- TableBoot fail-open intent (timeouts + finally unlock) — right idea; race on continued work is the bug
- CharSelect shell incremental sync
- MatchChrome as single chrome owner — correct pattern

---

## Proposed fix batches (for approval)

### Batch A — Combat integrity (B1, B2, M5, M7, M8)

Mana gate + pause gate on all cast/ritual paths; mutual exclusion ability↔ritual; `setPaused` owns pause UI.

### Batch B — Ritual economy races (B3, M2, M3, M4, M9)

Don’t `commitRitual` until manifest succeeds; gen token on async handoff; soft-reset refunds; reserve summon slots.

### Batch C — Boot / enter reliability (B4, B5, M1, M6, M10)

Abort TableBoot after unlock; dual timeouts + `finally` on confirm; keep old rig until swap succeeds; suite upgrade under inFlight; safe class defs in match.

### Batch D — Polish (m1–m15)

Overlay stack, F-bind, z-index insets, listener leak, RO remount, dispose/HMR.

---

## Recommendation

**Approve A + B + C for the next fix PR** (real player-facing / economy bugs).  
**D** can ship as a follow-up.  
Do **not** start King-of-the-Spire features until A–C land.

---

## MatchState note (HP vs mana)

**Correct for current rules:** round loss is HP-only via `onPlayerHpZero` / `onEnemyHpZero`. Mana drains do not end rounds.  
**Residue risk:** `onPlayerManaZero` still aliases to HP defeat — remove or keep deprecated only.

---

## Suggested fix priority (ordered)

1. Mana gate + pause gate on all cast paths (B1, B2, M8)  
2. Manifest generation / cancel on reset (B3)  
3. Confirm load `finally` + dual timeout (B4)  
4. TableBoot abort after unlock (B5)  
5. FighterLoader swap safety + suite upgrade lock (M1, M10)  
6. Hand/ritual refund atomicity including soft-reset (M2, M3, M4)  
7. Class-data readiness / safe `getClassDef` (M6)  
8. Polish batch D  

---

_Generated from full-repo code-review audit. Report only — no fixes applied in this document’s generation pass._

---

## Execution status (2026-07-11)

**Batches A + B + C + D landed in v0.4.5**, plus structure cleanup:

- `MatchEpoch`, `CastGate`, `ritualHandoff` extracted from `main`
- Single epoch (no dual gen); `count` vs `canManifest`; `tryDrainMana`
- `clear()` hard-teardown only (no `reason === 'reset'` toast filter)
- FighterLoader single job runner
- Batch D polish (overlay, binds, pause phases, knockback, HUD insets, HMR, etc.)

| ID | Status |
|----|--------|
| B1–B5 | Fixed |
| M1–M10 | Fixed |
| m1–m15 | Fixed (batch D) |
