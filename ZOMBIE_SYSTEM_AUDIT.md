# Zombie Implementation — Formal Functionality & Visual Pipeline Audit

> **STALE (2026-07-12).** Describes a one-host experiment that was nuked, then dual-host thrash.  
> **Canonical plan:** `docs/ZOMBIE_MASTER.md`. Failure log: `docs/ZOMBIE_LEARNINGS.md`.

**Date:** 2026-07-12  
**Scope:** Card ritual zombie **and** death-class (ability) grave / phoenix rise  
**Compare to:** `MINION_RUNTIME_PLAN.md`, `AI_BRAIN_NOTES.md`, live `SummonSystem` / `GraveSystem` / `CharacterRig`  
**Trigger reports:** Arise mid-clip when mesh appears; phoenix timing wrong; too slow; wall-suicide; one-shot before first hit  

**Verdict (no sugar):** One combat host was the right judo move, but it **unified a broken presence pipeline**. The unit still pays a full GLB suite tax before it exists, starts the wrong clip pose, clamps hold shorter than authored one-shots, has paper HP, and walks straight into walls. Plan progress is real on **brain/contract**; product failure is **spawn → visible → fight**.

### P0 ship (2026-07-12 evening)

| Fix | Status |
|-----|--------|
| Pure anim strip (~52MB → ~392KB) | **Shipped** (`anims:strip`) |
| Atomic Arise (no Idle pre-roll, blend 0, t=0) | **Shipped** |
| Hold = full clip | **Shipped** |
| Stone/ash until mesh ready | **Shipped** |
| Arise i-frames (`spawnInvulnT`) | **Shipped** |
| Economy floors (HP 12 / ATK floors) | **Shipped** |
| Wall stuck lateral detour | **Shipped** |
| Phoenix delay 1.15s + ash after mesh | **Shipped** |
| Universal path-aware chase | **Shipped** — `minionPath` reuses `dungeonPath` (same layer as enemy `resolveAim`), walk-only; no EnemyLocomotion import |
| Hit-on-frame damage | **Skipped** — needs per-clip impact metadata across packs; intent-time chip stays |
| Split SummonSystem for LOC | **Skipped** unless a real deck-expansion seam appears (path went into `minionPath` because all roles need it) |

**Pathing anti-spaghetti rule:** share `dungeonPath` primitives with the rival; do **not** fork EnemyLocomotion (jump/dodge/gait/FighterBody) onto minions.

---

## 1. Two product entry paths (same host now)

```text
CARD / RITUAL
  Hand 1–3 → RitualSystem channel → settlePlayerHandoff
    → SummonSystem.manifest({ source: 'ritual', card, modelDef })
    → CharacterRig.load(full suite)  ← BLOCKING BEFORE MESH
    → root.add → Idle (inside load) → Arise (host) → animHold → brain

ABILITY / GRAVE
  Q/E death → stones (riseDelay 2.5s) → stone disposed immediately
    → GraveSystem.riseViaSummonHost
    → SummonSystem.manifestGraveZombie → same manifest()
    → SAME load tax + Arise path

PHOENIX
  grave death + burning rules → pendingPhoenix delay 2.0s
    → clear ash → riseViaSummonHost AGAIN (full load path)
    → Arise again
```

**Structural win vs plan:** grave no longer runs a second AI tick.  
**Structural miss vs plan:** runtime still does **not** own storage; `SummonSystem` is a 1k+ LOC god host (plan: thin façade + presentation port). `MinionRuntime` is a decide/spatial coordinator, not the unit owner the plan described.

---

## 2. Measured assets & timings (truth table)

### 2.1 Authored clip lengths (zombie packs on disk)

| Clip | File size | Duration (GLB) | Host hold used |
|------|-----------|----------------|----------------|
| **Arise** | ~7.4 MB | **1.87 s** | `min(1.65, dur)` → **1.65 s** (early release) |
| Attack | ~7.5 MB | **2.83 s** | `min(0.65, dur)` → **0.65 s** (stomps mid-attack) |
| ZombieScream | ~7.5 MB | **2.83 s** | ~0.65 s via same helper |
| Electrocution | ~7.5 MB | **4.70 s** | first tag ~0.7 s hold |
| Dead | ~7.5 MB | **3.00 s** | fizzle scale-out 0.85 s |
| Walk / Idle | ~7.5 MB | 4.1 / 4.0 s | loco loops |

**P0 visual contract break:** hold windows are **arbitrary clamps**, not “play until one-shot finishes.” Brain starts chase/attack while the mixer is still in Arise/Attack/Scream. That reads as “animation is halfway / broken,” especially after a hitch.

### 2.2 Cold load tax (every new `CharacterRig`)

Per spawn, `CharacterRig.load` pulls:

| Asset | ~Size |
|-------|-------|
| `model.glb` | 7.4 MB |
| 7 anim packs (arise, attack, dead, electrocution, idle, scream, walk) | ~52 MB |
| **Total network/decode surface** | **~60 MB** before unit is pushable |

`glbCache` dedupes **by URL** after first success — second zombie is cheaper, **first ritual or first grave is a hitch**.  
Manifest still waits for **full suite** (`bindAnimFiles` all keys) before `root.add`. There is no:

- mesh-first + Idle  
- then Arise when ready  
- then background-bind Attack/Scream  

Plan called out concurrent load caps and cache; **it did not ship a staged presence pipeline**. Cap alone does not fix “stone gone, empty ground, then pop.”

### 2.3 Timeline budgets (ability path)

| Phase | Time | Visible? |
|-------|------|----------|
| Gravestone channel | `riseDelay` **2.5 s** (classAbilities) | Stone yes |
| Stone dispose → GLB suite load | **hundreds of ms–seconds** cold | **Nothing** |
| Arise hold (clamped) | **1.65 s** | Mesh yes, **not fighting** |
| Optional scream band | +0.65 s hold | Still not melee |
| Attack CD after rise | grave starts `attackCd: 0.35` | |
| **Min time stone→first swing** | **≈ 2.5 + load + 1.65 + …** | Often dead by then |

### 2.4 Phoenix timeline

| Phase | Time |
|-------|------|
| Death fizzle / Dead clip (partial) | ~0.85 s host fizzle |
| `phoenixRiseDelaySec` | **2.0 s** (ash pile) |
| Full `manifest` load again | cache hit or not — still clone + retarget |
| Arise clamp | 1.65 s |
| **Total re-body** | **~4+ s** of not dealing damage |

Ash is **cleared before** the new mesh is ready → second empty hole. That is the phoenix timing mismatch.

---

## 3. Visual pipeline — where Arise goes wrong

### 3.1 Order of operations in `SummonSystem.manifest` (live)

```text
1. await rig.load(full)     // ends by applyClip(Idle) + mixer.update(0)
2. rig.root.position / facing
3. this.root.add(rig.root)  // MESH CAN BE VISIBLE ON IDLE POSE
4. applyClip(Arise, blend 0.06, oneShot)
5. animHold = clamp(ariseDur, 0.55..1.65)
6. optional applyShock → Electrocution stomps Arise entirely
```

**Bugs this creates:**

1. **Idle → Arise crossfade**  
   Load plants Idle. Arise fades in (`intoOneShot` / blend 0.06). First visible frames are **not Arise t=0** — they are Idle/bind + partial Arise. Matches “arise is halfway through startup.”

2. **Hold clamp ≠ clip length**  
   Arise 1.87s, hold 1.65s → brain frees loco ~0.22s early (minor alone; pattern is systemic).

3. **Shock on birth**  
   Charged stone → `initialShockStun` → `applyShock` **replaces** Arise with Electrocution. Product may want that, but it is a **second rise animation** with no design: hold ~0.7s vs 4.7s clip → electrocution also “halfway” then walk.

4. **Post-load hitch**  
   Last anim decode blocks main thread; first `rig.update(dt)` after yield can be a fat `dt`, advancing mixer + decrementing `animHold` together → skip into mid-clip.

5. **Grave: stone removed before load**  
   Presence continuity broken. Player sees “rise finished” (stone gone) then waits, then mesh mid-blend.

### 3.2 What the plan said vs what shipped

| Plan (`MINION_RUNTIME_PLAN`) | Shipped |
|------------------------------|---------|
| Presentation port: arise → set `animHold` from clip | Hold **clamped** to FEEL magic numbers |
| `animHold` formalized on all minions | Yes |
| Don’t thrash loco over one-shots | **Violated** when hold < clip |
| Load: concurrent cap, cache | Cap 3 + URL cache; **no staged spawn** |
| Grave = tags only, no chase IQ | **Yes** (good) |
| Runtime owns units; hosts spawn | **No** — SummonSystem owns everything + VFX |
| No pathfind | Honored — **and nothing compensates** |

---

## 4. Functionality pipeline — why they feel useless

### 4.1 Damage / survivability math (live FEEL)

```text
fighterChip = max(summonAttackMin, card.attack × 0.15) × dmgMult × summonAttackHpMult(4)
```

| Source | card.attack | ≈ fighter HP per hit | Unit HP |
|--------|-------------|----------------------|---------|
| Deck **Zombie** card | **1** | **~1.3** | **3** |
| Grave synthetic | **15** | **~9.9** | **4** |

Deck zombie is a **non-entity** into a 100 HP fighter. Grave chips, but **4 HP** dies to one decent melee/cleave/bolt.  
Role `dmgMult: 1.1` and `moveSpeed: 4.6` cannot fix glass HP + card ATK 1.

Plan’s example zombie row used `moveSpeed: 2.8`, `attackCd: 2.0` — we **sped and shortened CD** without rebalancing **HP / damage / invuln window**. Tempo knobs turned without economy knobs.

### 4.2 Time-to-first-damage (ritual zombie, ideal LOS)

```text
load (cold) + Arise hold 1.65 + (optional scream 0.65 if mid-band)
  + close distance at 4.6 u/s + attack windup hold 0.65
```

Any rival with a brain shoots or melees the 3–4 HP body during Arise. **One-shot before damage** is not bad luck — it is the designed window.

### 4.3 Walls (expected from plan, unmitigated)

Plan non-goal: **no pathfind**. Live: `stepTowardXZ` + `slideMove`.  

Result: straight line to fighter → **slide along walls** → look stupid → never enter `attackRange` → TTL / tether / HP run out.  

Compensations **not** built:

- spawn only with LOS / open nav  
- short engage (teleport lunge)  
- wall-stuck timeout → retarget / die clean  
- i-frames during Arise  

So “running into walls” is plan-compliant and still **product-broken**.

### 4.4 Scream / attack presentation vs brain

Brain can scream when `attackRange * 1.35 < dist ≤ engage * 0.75`, then hold ~0.65s of a **2.83s** scream.  
Attack same: **2.83s** clip, **0.65s** hold, then `playLoco(Walking)` stomps the swing.

Functionally the damage may apply on intent tick (instant chip), but **visually** the zombie is a slide-show of interrupted one-shots — reads as “slow and stupid.”

---

## 5. Plan scorecard (honest)

| Plan piece | Status | Notes |
|------------|--------|-------|
| Pure `minionBrain` | **Done** | Table-tested; good |
| Role table | **Done** | zombie row exists; numbers not product-tuned |
| Shared board cap | **Done** | one host count |
| FrameSit / spatial / stagger | **Partial** | runtime coordinator; not storage owner |
| One host combat | **Done** | grave → `manifestGraveZombie` |
| Grave tags only | **Mostly** | fire DoT still grave tick; shock on host |
| Presentation port | **Miss** | inlined in SummonSystem; no port abstraction |
| Thin SummonSystem | **Miss** | **~1071 LOC** — over 1k smell |
| Load / memory discipline | **Miss** | 7× multi‑MB anims per species; full bind before appear |
| Full deck scale | **Paper** | caps raised; zombie still demo-quality combat |

**Where it went wrong (root causes, in order):**

1. **Treated “one host” as parity** while the **presence pipeline** (stone/mesh continuity, staged load, hold=clip) stayed wrong for both entries.  
2. **Played CharacterRig like a playable fighter** (full suite before Idle plant) instead of a **minion spawn graph** (placeholder → Arise → loco → combat packs).  
3. **FEEL clamps on holds** fought **authored Meshy clip lengths** (1.87 / 2.83 / 4.7).  
4. **Card stats never entered the minion combat economy** (ATK 1 / HP 3 vs mult stack designed for larger numbers).  
5. **Accepted no-pathfind without spawn/i-frame/engage design**, so wall-slide is the default life.  
6. **Phoenix bolted as “delay + call manifest again”** with no ash↔body handoff and no preload.  
7. **Docs claimed shared species** early; audits chased dual-host; host merge landed **after** wrong muscle memory was already in FEEL clamps + fat packs.

---

## 6. Functional map (both paths) — single matrix

| Stage | Ritual card | Grave ability | Shared? | Broken? |
|-------|-------------|---------------|---------|---------|
| Intent to spawn | Hand ritual | Stone timer | No | Stone **2.5s** extra on grave only |
| Model resolve | `getSummonFighterDef(slug)` | forced zombie | Alias OK | |
| GLB load | full suite | full suite | **Yes** | **Too heavy / too late** |
| First pose | Idle then Arise | same | **Yes** | **Idle pre-roll** |
| animHold | clamp Arise | same | **Yes** | **≠ clip** |
| Shock birth | rare | charged stone | Host | Stomps Arise |
| Brain | `decideMinion` | same | **Yes** | OK pure |
| Loco | slideMove | same | **Yes** | Walls |
| Damage | card ATK scale | synthetic 15 | Same formula | **Deck toothless** |
| HP | card 3 | 4 | Low | **One-shot** |
| Death | fizzle | fizzle + phoenix cb | | Phoenix gap |
| Tether | yes | no | Product OK | |

---

## 7. Required fix program (priority, not vibes)

### P0 — Presence pipeline (visual + feel)

1. **Atomic appear:** do not `root.add` until Arise is applied at `time=0`, `blend=0`, no Idle pre-plant for minion spawn.  
2. **Hold = clip:** `animHold = clipDuration(key)` (optional tiny epsilon); delete 1.65 / 0.65 magic for arise/attack/scream or drive from role data.  
3. **Grave continuity:** keep stone (or ash) until `manifest` resolves; swap in one frame. Never empty hole.  
4. **Phoenix:** preload zombie def on first grave cast; on re-rise only clone from cache; keep ash until mesh; shorten delay or overlap Arise with delay end.  
5. **Staged load (code judo):** spawn with `model + Arise (+ Idle/Walk)` only; bind Attack/Scream/Dead/Shock in background; gate those intents until ready.

### P0 — Combat economy

6. **i-frames during Arise** (and maybe 0.25s after): `flags.spawning` already holds brain — also **ignore damage** or heavily mitigate.  
7. **Rebalance:** grave HP ≥ 8–12 or role armor; deck zombie ATK/HP must produce meaningful chip under FEEL scales (or separate minion damage path).  
8. **Wall mitigation without pathfind:** spawn facing open LOS; if stuck (slide progress &lt; ε for N ms) retarget sideways / idle bark / despawn clean — not infinite wall hump.

### P1 — Architecture (plan debt)

9. Extract **minion presentation** + **manifest/load** out of `SummonSystem` so the file drops under 1k and matches “thin host.”  
10. Kill `RisenPill` write-through projection when FieldWorld can read `graveSnaps()` / unit ids only.  
11. **One damage story** for deck vs grave (synthetic card should not be the only way grave hurts).

### P2 — Content pipeline

12. **Anim pack size:** 7.5 MB per clip is absurd for minions — strip to bones-only / shared skeleton tracks; do not ship full mesh per anim.  
13. Prefetch zombie suite at death-class equip / first hand zombie draw.

---

## 8. Explicit answers to the playtest reports

| Report | Root cause |
|--------|------------|
| “Arise halfway when model loads” | Idle planted in `CharacterRig.load` → fade into Arise; hold clamps; possible fat `dt` after ~60 MB suite bind; grave stone already gone so “load” is perceived as mid-rise |
| “Phoenix timing mismatch” | 2s ash delay **then** full manifest load **then** Arise; ash cleared before mesh; second empty gap |
| “Too slow” | 2.5s stone + load + 1.65 Arise + optional scream + close + 0.65 attack hold; cold 60 MB suite |
| “Running into walls” | No pathfind by plan; no LOS spawn / stuck recovery |
| “One-shot before damage” | HP 3–4, long invuln-less Arise, rival DPS high, deck ATK≈1 chip |

---

## 9. Approval bar (this system)

**Not approvable for play** until P0 presence + economy land.  
One-host unify is **necessary and insufficient**. Shipping another “brain tweak” or speed bump without **hold=clip, appear atomic, stone/ash continuity, Arise i-frames, and ATK/HP honesty** will reproduce this audit.

---

## 10. Suggested first PR (smallest that changes feel)

1. Minion spawn: **no Idle pre-roll**; Arise `blend: 0`, `startTime: 0`; `animHold = full clipDuration`.  
2. Attack/scream holds from full clip (or role table), not `min(0.65,…)`.  
3. Grave: dispose stone **only after** manifest returns non-null (or swap).  
4. Damage immunity while `animHold > 0` and active clip is Arise (and optionally Electrocution).  
5. Deck zombie combat numbers pass (HP/ATK or scale exception).

Do **not** open with pathfind. Do **not** grow `SummonSystem` further — extract spawn presentation if the patch touches more than ~80 LOC of manifest/update.

---

_End of formal audit. Plan remains the north star for architecture; this document is the product indictment of the current pipeline._
