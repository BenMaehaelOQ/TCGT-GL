# Card Summoner — Clean-Room Port Plan

> **Parity test, not a refactor.** Study behavior in `~/card-summon-game/`. Implement a totally new codebase under `~/Projects/Card-Summoner/`. **Do not copy a single line of source** from the old project. Assets and data tables may be transferred or re-authored from the same design numbers; code must be original.

**Source of truth (behavior):** play + inspect `~/card-summon-game/`  
**Playable fighter packs:** `~/Projects/Card-Summoner/meshy-fighters-latest-20260710/`  
(Note: path is `fighters` / `20260710` — not the typo `meshy-fighers-latest-20260710s`.)

**Design north star:** King of the Spire — field geometry combat, delayed rituals, telegraphed pressure, mana-as-posture, reading the ground as the primary skill.

**Shipped inventory:** living notes are in `CHANGELOG.md` (current **v0.41.1**). §14 below is the historical **v0.13.1** snapshot (2026-07-13).

---

## 0. Rules of engagement

| Allowed | Forbidden |
|---------|-----------|
| Transfer GLBs, textures, card art, JSON *data values* | Copying TypeScript/JS/CSS/HTML structure or logic |
| Re-state constants (durations, costs, ranges) as design tables | Porting modules “with names changed” |
| Fresh architecture, file layout, APIs | Importing old `src/` or pasting functions |
| Vitest contracts that assert *behavior* | Snapshotting old implementation internals |
| Side-by-side playtesting for feel parity | “Just refactor main.ts” |

**Parity means:** a skilled player cannot tell which build is which from gameplay feel and outcomes, given the same seed, deck subset, and fighter roster — *not* that ASTs match.

---

## 1. Product identity (what ships)

A browser **3D wizard duel**: third-person arena, 3-card hand, ground **rituals** that summon creature allies, **mana economy** (regen + drain + disrupt), **class field abilities** that reshape the ground, **telegraphed enemy pressure**, first-to-3 rounds.

**Stack proposal (new build):**

- Vite + TypeScript + Three.js (same platform class; rewrite clean)
- Vitest for pure logic (combat math, range bands, anim graph, element table)
- Local static assets only at runtime (no chain / wallet / remote model fetch)
- Optional later: Rapier, Colyseus — **out of scope for v1 parity**

---

## 2. Asset inventory (transfer, don’t invent)

### 2.1 Playable fighters (authoritative package)

Path: `meshy-fighters-latest-20260710/`

| Slug | Role | Contents |
|------|------|----------|
| `pepe` | Playable | `model.glb`, full `anims/`, `originals/`, multi-slot spell casts |
| `mumu` | CPU / rival | same suite |
| `dark_mage` | Playable | same suite |
| `water_wizard` | Playable (+ optional ally) | same suite; cloth only for *ally* summons in old game |

**Canonical clip set (all four):**  
idle, walk, run, runFast, casualWalk, attack, spellCast, jump, jumpOver, fall, diveLand, airDodge, rollDodge, crouchIdle, crouchWalkFwd, crouchWalkBack,  
plus **fastFall shipped but poison — never bind at runtime**.

**Pepe extras:** spell-cast-3 / 6 / 8 for ritual slot flavors.

**Layout contract for the new game:**

```
public/models/fighters/<slug>/
  model.glb
  anims/*.glb          # meshless rotation packs
  anims/stride.json    # walk/run/runFast m/s at timeScale 1
```

`originals/` stay offline / tools-only. Never share clips across slugs.

### 2.2 Summons (GLB transfer from old public assets)

**Locked:** copy model packs only from old `public/models/fighters/` for **acolyte, imp, air_elemental**.  
**water_wizard** comes from the playable package when possible.  
**Demo deck** = only these four; no unmodeled cards in the draw pool, so missing-model fizzle is a non-issue in normal play. Still implement fix-free refund if a load fails mid-ritual.

### 2.3 Data tables (re-author schemas, keep numbers)

Copy *values* from old `public/data/` into new schemas:

| File | Role |
|------|------|
| `cardData.json` | Creature pool (WavesTCG dump consumer) |
| `summonModels.json` | card name slug → GLB + anim map + capabilities |
| `enemyModel.json` / playable roster | fighter glb + animFiles + clips |
| `classAbilities.json` | 5 classes, costs, CDs, spell params |
| `classBalance.json` | counters + matchups |
| `elementInteractions.json` | pair reactions |
| `gear.json` | geometric vocabulary items |
| `abilityModels.json` | ability props (gravestone, pools, etc.) |
| terrain / surface manifests | dungeon dressing |

### 2.4 Other media

- Card arts under card-images  
- Ability GLBs, terrain GLBs, arena surface textures  
- UI icons  

No code from `src/` or `index.html` wiring.

---

## 3. Functional parity surface

### 3.1 Session flow

1. **Boot / loading** — rotating flavor, load data + arena + warm rigs (non-blocking after first paint).  
2. **Character select** — pick player model + Q/E class loadout; mirror pick CPU model + CPU loadout; both preview rigs.  
3. **Enter arena** — overlay dismiss (click / key); optional pointer lock.  
4. **Match** — first to **3** rounds.  
5. **Round end** — ~0.6s pause → **3s** respawn countdown → soft reset.  
6. **Match end** — winner toast; new match / char select.  
7. **Pause** — freeze sim; rebind keys (cookie after confirm); resume / new match / char select.

**Defeat:** **both sides** lose the round on **HP ≤ 0**. Mana is a cast / sustain resource only (not a round-loss condition).

### 3.2 Movement (feel-critical)

| Param | Value |
|-------|------:|
| Base move | 7.5 u/s |
| Sprint mult | ×1.45 |
| Crouch mult | ×0.48 |
| Jump speed | ~13.0 (≈ 9.2√2) |
| Gravity | 28 |
| Fast-fall gravity | ×2.6 (crouch past apex) |
| Ground roll | 13.5 u/s × 0.5s + 0.35s CD |
| Air dodge | 11 u/s × 0.45s + 0.6s CD |
| Double-tap window | 280ms (must release between) |
| Channeling move | ×0.45; no jump/roll start |
| Ledge vault | ~0.93s when step drop in range |

Camera-relative WASD; face move dir; idle face camera forward. Wall slide + walkable floor clamp from dungeon height samples.

### 3.3 Hand + ritual + summon

**Hand:** 3 slots; auto-draw every **7s** (fill empty or replace random); force draw **R**.

**Ritual (player):**

1. Affordable slot + <3 player summons + free channel.  
2. Spend mana now; card flies to feet.  
3. Circle radius **1.35** (gear/tile mods); duration **2.1s** × range/tile/class mods.  
4. Complete → **handoff** while model loads → manifest at site.  
5. Interrupt → **full refund** + shatter VFX.

**Duration mults:** far (>8m) ×1.25; brawl (<3m) ×1.5; water shrine / class-on-element / ritual tiles as design table.

**Interrupt sources:** opponent in circle; circle collapse rules; enemy melee/AoE; lightning stun on enemy ritual; player melee near enemy circle.

**Late channel (0.6–0.9 progress, in core):** +0.3 mana/s zone regen. Brawl contest: enemy move ×0.52 while player channels.

**Summon sustain:**

| Rule | Value |
|------|------:|
| Cap / side | 3 |
| Spawn hold | 3.15s |
| Grace before tether | 2.625s |
| Tether drain | 0.28 mana/s |
| Fizzle | owner mana < card cost after grace |
| Attack cadence | every 2.2s if dist < 4 |
| Attack drain | max(0.3, attack×0.15) |

### 3.4 Economy

| | Player | Enemy |
|--|-------:|------:|
| Max mana | 10 | 12 |
| Regen /s | 0.65 | 0.22 |
| Max HP | 100 | 100 |

**Mana Jam (Z):** brawl only; cost 1; drain enemy 1.5; CD 3s.

**Melee (F):** range ≤3.2, cone; siphon mana + HP chip + knockback + **0.5s ward** (warded hits ×0.4 dmg, half ward consume).

### 3.5 Class abilities (data-driven)

Target ≈ **5.5m** along camera forward. **C** (or Q/E loadout). Digits 4–8 select class. Channel hold/release per type.

| Class | Ability | Cost | CD | Core behavior |
|-------|---------|-----:|---:|---------------|
| Water | Water Pool | 3→6 by channel | 6s | Zone r3.5, 8s; slow 5–15%; rim blocks projectiles; one-shot mana restore on entry; HP cost 10 on place |
| Fire | Fireball | 2.5→5 | 1.5s | Charge 0–2s; HP 5→15→30; ground patch; fire element |
| Electric | Raincloud | 3 | 5s | 1s cast; cloud 4–6s; strikes 1.2–1.5s; stun 0.7s; +3 HP if target in water |
| Air | Tornado | 3.5×channel | 7s | Zone r2.5, 6s; pull; chip mana; fling exit; haste; dispels fire patches |
| Death | Gravestone | 4 | 10s | Zone 2s rise → zombie ally if cap free; curse pulse |

**Balance counters:** water extinguishes fire; electric conducts in water; fire 2× rising grave; death resists electric stun; rock-paper matchups.

### 3.6 Element interactions (field ecology)

| Pair | Result |
|------|--------|
| water+fire | Steam Wisp ally (if cap) |
| electric+water | Pulse stun + mana drain |
| air+fire | Knockback + mana drain |
| death+water | Bog slow |
| electric+fire | Nearby summon fizzle damage |
| arcane+* (ritual) | Zone TTL +3s |
| gear-unlocked arcane+fire | Rune Ember ally |

### 3.7 Enemy AI + telegraphs

- Chase player; prefer ritual site when closer within 2m.  
- Melee: drain + knockback + ward; interrupts rituals.  
- Telegraphs only mid-range; **i-frames while rolling**; clean dodge outside zone → **+0.5 mana**.  
- States: hunting (player ritual) / pressured (≥2 summons) / normal.  
- Patterns: Mana Rake (cone), Shock Ring (donut), Ritual Hunt (circle on ritual), Double Tap (follow-up).  
- Own rituals + class ability rotation with longer CDs and softened damage via callbacks.

### 3.8 Arena

- Seeded procedural dungeon (`?seed=`).  
- ~52×41 cells × 2.4m; multi-room halls/chambers; water & fire shrines; ritual tiles; pillars; walkable clamp.  
- Player spawn water side, CPU fire side.

### 3.9 Animation (shared vocabulary)

**Priority:** roll → vault → attack → ability cast → preview idle → air → ritual loop → rest → loco.

**Air:** jump scrub → fall past apex → DiveLand if fast-falling → AirDodge if fling/air-dodge latch.

**Clip prep principles (reimplement, don’t paste):** strip scale + non-Hips position; re-anchor hips bob; force-strip hips travel on combat/roll/vault; never bind fastFall/fling.

**Mixer principles:** exclusive active key; no idle weight leaks; one-shots vs loco crossfades; scrub Jump; stretch AirDodge to time-to-landing.

### 3.10 Defaults bindings

WASD, Space jump, Shift sprint, **X** crouch/fast-fall, F melee, C class cast, 4–8 classes, G gear, Z mana jam, R draw, P pause, 1–3 ritual slots, double-tap dodge.

---

## 4. Target architecture (new codebase)

God-object free. Each system owns a clear boundary. Names are suggestions — invent your own, just don’t import the old ones.

```
src/
  app/                 # boot, loop, scene shell, input bridge
  match/               # MatchState, round/score, soft/hard reset
  world/               # dungeon gen, arena mesh, walkable queries, zones
  actor/               # player + enemy controllers, combatants
  combat/              # melee, wards, status, telegraphs, director
  field/               # class abilities, zone registry, element interactions
  ritual/              # channel, handoff, interrupt, modifiers
  summons/             # manifest, sustain, tether, chase AI
  hand/                # deck draw, slots, mana jam
  anim/                # pure graph + mixer + clip prep (no gameplay imports upward)
  model/               # GLB load, skeleton clone, scale normalize, manifests
  ui/                  # HUD, char select, pause, tutorial, hand stage
  data/                # typed loaders for JSON (validate schemas)
  vfx/                 # particles + hit feedback
```

**Hard dependency rule:** `anim/` and pure combat math must not import Three scene graphs where avoidable; keep graph pure for unit tests.

**Match director** wires systems; it does not implement them.

### 4.1 Suggested module responsibilities

| Module | Owns |
|--------|------|
| Match | phases, scores, first-to-3, soft reset hooks |
| World | seed, geometry, floor Y, wall probes, shrine zones |
| Player | input → velocity, dodge, jump, channel gates |
| Enemy | chase, melee, CD timers; attack kit pure data |
| CombatDirector | telegraphs, enemy rituals, interrupt wiring |
| Ritual | one active channel per owner, handoff, zone hold |
| Summons | instances, tether, fizzle, attack tick |
| Field / Abilities | water/fire/electric/air/death actors + cooldowns |
| ElementResolver | pair overlap outcomes (data table) |
| Hand | 3 slots, draw clock, spend/refund |
| Anim | graph request + mixer apply only |
| Model pipeline | one load path for all rigged entities |

---

## 5. Implementation phases (parity milestones)

Each phase ends with a **playable checkpoint** and a **parity checklist**. Do not start the next phase until the checklist passes.

### Phase A — Skeleton + fighters in a box

**Build:** empty lit stage, load 4 playables from `meshy-fighters-latest-20260710`, char-select-style swap, idle/walk/run/runFast.

**Parity:** clips play without mesh explosion; per-slug anim ownership; crouch/fall clips load but not required yet.

### Phase B — Locomotion + camera

**Build:** WASD, sprint, crouch, jump, gravity, double-tap roll + air dodge, third-person chase cam, pointer lock, rebindable keys.

**Parity:** timings/speeds match §3.2 within ~5%; wall slide on a simple box arena first.

### Phase C — Dungeon world

**Build:** seeded layout, walkable floor, shrines, spawns, fog/lighting, soft reset to spawns.

**Parity:** `?seed=` stable layout; shrine tiles exist and are queryable.

### Phase D — Mana economy + match loop

**Build:** HP/mana bars, regen, first-to-3, pause, round end/respawn, defeat rules.

**Parity:** both sides HP-zero lose the round; 0.6s + 3s timing. (Legacy design tables that said player mana-zero are **superseded** — live code is HP-only.)

### Phase E — Hand + ritual + summon

**Build:** 3-slot hand, ritual place/channel/interrupt/handoff, manifest, tether, fizzle, max 3.

**Parity:** full interrupt refund; grace + tether numbers; no invisible summon gap (handoff until ready).

### Phase F — Combat director + telegraphs + melee

**Build:** enemy chase, melee siphon, telegraph patterns + dodge reward, wards, hit-stop/shake.

**Parity:** roll i-frames; clean dodge +0.5 mana; ritual hunt when channeling.

### Phase G — Class abilities + field ecology

**Build:** all five abilities from JSON; element table; gear cycle; status effects (stun/slow/haste/burn/curse).

**Parity:** costs/CDs/damage curves; water↔fire steam ally; conduct lightning.

### Phase H — Polish systems

**Build:** HUD hand stage / 3D cards, tutorial beats, VFX palette, ability prop models, cloth on ally WW only, loading screen, enemy class AI.

**Parity:** side-by-side “blind feel” session vs old build.

#### Parked (do not band-aid mid-H)

| Issue | Notes | When |
|-------|--------|------|
| **Rival mumu “does nothing” up close** | ~~Unfinished mixer~~ **Addressed H-pass:** `attackTimer` + Attack one-shot, face-in-brawl, Running/Idle via `applyClip`, telegraph windup scrub. Remaining polish: full shared loco graph, jump/air if rival ever leaves ground. | Done (basic) · further parity with player graph later |

### Phase I — Summon roster + demo deck productization

**Build:** transfer acolyte/imp/air_elemental GLBs; wire demo deck filter (**3** modeled summons); steam/zombie aliases if abilities need them.

**Parity:** demo deck only (locked §8). **water_wizard is a playable fighter, not a deck card.**

**Done (2026-07-11):**
- Demo roster locked: Acolyte / Imp / Air Elemental (`DEMO_ROSTER` in `deck.ts`)
- `summonModels.json` + aliases (`zombie`/`risen`/`undead` → imp stand-in)
- Steam fusion remains mesh wisp (no fake card)
- Boot surfaces missing summon meshes; death grave uses `resolveSummonSlug`

---

## 6. Test strategy (behavior contracts)

Prefer **pure function tests** over scene tests early.

| Domain | Assert |
|--------|--------|
| RangeBand | duration mults at 2.9 / 5 / 9 m |
| Ritual modifiers | tile + class + range stack |
| Element table | pair → result type |
| Class ability math | fireball charge curve, water cost scale |
| AnimGraph | priority order, air transitions, rest gates |
| MatchState | first-to-3 transitions |
| ClipPrep | no scale tracks, no non-hips pos (fixture GLB or synthetic tracks) |
| Keybindings | cookie round-trip without reserved Escape |

**Manual parity harness:**

1. Fixed seed arena.  
2. Scripted checklist: roll i-frames, ritual interrupt refund, steam fusion, raincloud water conduct, tornado fling, HP-zero round loss both sides.  
3. Optional Playwright later — not day one.

**Do not** port old tests by copy; rewrite specs from this document.

---

## 7. Asset pipeline policy (fighters)

1. **originals/** = immutable Meshy downloads (tools only).  
2. **anims/** = stripped packs for runtime.  
3. **model.glb** bind synced from walk pack when regenerating.  
4. Runtime: load model once → clone skeleton → attach prepared clips from external animFiles.  
5. Normalize **armature** height, not arbitrary root scale that breaks skinning.  
6. Never retarget pepe clips onto mumu (etc.).

Tools already live under `meshy-fighters-latest-20260710/_tools/` — keep offline; don’t ship API keys.

---

## 8. Locked decisions

| # | Decision | Call |
|---|----------|------|
| 1 | **Summon models** | **Copy GLBs only** from old `public/models/fighters/{acolyte,imp,air_elemental}` (and water_wizard if not already covered by the playable pack). No old loader/code. Manifest entries re-authored in the new repo. |
| 2 | **Deck** | **Demo deck only** — the three model-backed **summon cards** (acolyte, imp, air_elemental). **water_wizard is playable only, not a card.** Filter `cardData` to demo names/slugs; no full collection dump in play. |
| 3 | **Bugs** | **Fix-free.** Intended design wins over broken old behavior. Examples: missing-model ritual must refund/restore card (old: spend + fizzle, no refund); any other soft-fails that steal mana/cards without feedback get fixed. |
| 4 | **Card3D** | Reimplement from layout constants / data, not paste old `card3d.ts`. |
| 5 | **Defeat (both sides)** | HP-zero only — mana is cast resource, not round loss. |
| 6 | **Physics** | Kinematic v1; Rapier only if vault/slide forces it. |
| 7 | **Multiplayer** | Out of v1 parity. |

### Demo deck roster (summon cards)

| Card / slug | Source pack |
|-------------|-------------|
| acolyte | old repo `fighters/acolyte/` (models only) |
| imp | old repo `fighters/imp/` |
| air_elemental | old repo `fighters/air_elemental/` |

**Playable fighters (not cards):** pepe, mumu, dark_mage, water_wizard — Meshy packs under `meshy-fighters-latest-20260710/`.

### Fix-free bug list (non-exhaustive; expand while porting)

- Ritual complete but no model → **refund mana + restore card**, never silent burn.
- Char-select / boot hangs on awaited GLB load → never block UI unhide on network stall.
- Any path that spends mana then fails with no player-facing reason → fail closed with refund or never charge.

---

## 9. Suggested PR / workstream graph

```
L0 (parallel):
  A1 App shell + Vite + data loaders
  A2 Fighter load + anim graph/mixer (pepe only first)
  A3 MatchState pure + tests
  A4 Input + keybindings

L1:
  B1 Player locomotion + camera
  B2 Enemy locomotion stub
  B3 Dungeon generator + walkable queries

L2:
  C1 Hand + mana economy + HUD bars
  C2 Ritual channel + interrupt + handoff
  C3 Summon field + tether

L3:
  D1 Telegraphs + attack kit
  D2 Melee + wards + hit feedback
  D3 Combat director wiring

L4:
  E1 Class abilities (one at a time: water → fire → electric → air → death)
  E2 Field zones + element table
  E3 Gear + status effects

L5:
  F1 Char select mirror + pause
  F2 VFX + tutorial + polish
  F3 Summon models + full deck policy
  F4 Side-by-side parity pass + constants tune
```

---

## 10. Feel-critical constants (single source table)

Centralize in one `design/constants` or `data/feel.json` so tuning is not scattered:

```
moveSpeed=7.5  sprint=1.45  crouch=0.48
jump≈13  gravity=28  fastFallG=2.6
roll=13.5×0.5+0.35cd  airDodge=11×0.45+0.6cd  doubleTap=0.28
ritualDur=2.1  ritualR=1.35  enemyRitualDur=1.35
playerMana=10@0.65  enemyMana=12@0.22
tether=0.28/s  hold=3.15  grace=2.625  maxSummons=3
rangeBrawl=3  rangeFar=8  ritualMult far=1.25 brawl=1.5
roundsToWin=3  roundEnd=0.6  respawn=3
telegraph dodgeBonusMana=0.5
```

Class numbers live in `classAbilities.json` / balance / interactions — don’t hardcode twice.

---

## 11. Definition of done (parity v1)

- [x] Four playables load from `meshy-fighters-latest-20260710` with full loco/air/combat clips  
- [x] Seeded dungeon, third-person combat, first-to-3  
- [x] Full ritual → summon → tether → fizzle loop with interrupt refund  
- [x] Enemy telegraphs + melee disrupt  
- [x] All five class abilities + element pair table  
- [x] Gear cycle + status effects that matter to combat  
- [x] Pause + rebinds + char select (player + CPU mirror)  
- [x] Zero lines copied from `card-summon-game/src`  
- [ ] Side-by-side feel check: movement, ritual, dodge, fireball charge, tornado fling *(manual)*  
- [x] Unit tests green on pure systems  

---

## 12. What this plan deliberately does **not** include

- On-chain ownership / wallet  
- Colyseus multiplayer  
- Full PvE horde tether ecology at scale  
- Gear progression campaign  
- Copying the spaghetti god-object structure  

Those are post-parity roadmap items aligned with King of the Spire, not the port test.

---

## 13. Immediate next steps

### Done — Phase A (2026-07-10)

- Vite + TS + Three scaffold under `Card-Summoner/`
- Playables symlinked from `meshy-fighters-latest-20260710/`
- Demo summons (acolyte/imp/air_elemental) copied from old public fighters
- Draco loader, clip prep, CharacterRig, lit void + orbit cam
- Smoke: pepe/mumu load full clip suites; Idle/Walk/Run/RunFast switch works
- Dev: `npm run dev` → http://localhost:5174/

### Done — Phase B (2026-07-10)

- `PlayerController`: camera-relative WASD, sprint, crouch, jump, gravity, fast-fall
- Double-tap move → ground roll / air dodge; landing roll from air-dodge/fast-fall
- `ThirdPersonCamera` chase + pointer lock + zoom
- Pure `resolveLocoClip` anim graph + `CharacterRig.applyClip` exclusive mixer
- Rebind map skeleton (`bindings.ts`); cookie UI later
- Larger void arena + enter overlay

### Done — Phase C (2026-07-10)

- Seeded `generateDungeon` (MST rooms, water/fire shrines, ritual, pillars)
- Walkable queries + axis wall slide; floor height smooth sample
- Instanced arena mesh + shrine beacons + spawn rings
- Player spawns water-side; `R` reset, `N` new seed, `?seed=` URL

### Done — Phase D (2026-07-10)

- `MatchState` first-to-3 (round_end 0.6s → respawn 3s)
- `Combatant` HP/mana pools + regen; **both sides HP-zero** (mana = cast resource)
- DOM `GameHUD` bars + score + phase banner
- Rival dummy at fire spawn; `F` melee siphon for interaction
- Soft freeze during round_end / respawn / match_end

### Done — Phase E (2026-07-10)

- Demo deck JSON (acolyte / imp / air_elemental / water_wizard) + arts
- `HandSystem` 3 slots, auto-draw 7s, spend/refund/commit
- `RitualSystem` ground circle, channel 2.1s × range, proximity interrupt, handoff
- `SummonSystem` GLB manifest, spawn hold, tether drain, chase/attack, fizzle
- Fix-free: missing/failed model → mana + card refund
- HUD hand row + summon counts

### Done — Phase F (2026-07-10)

- `EnemyController`: chase player/ritual, melee mana drain, knockback
- `TelegraphSystem`: circle / donut / cone + double-tap; roll i-frames; clean dodge +0.5 MP
- `EnemyAttackKit`: normal / pressured / hunting pattern weights
- Enemy rituals (separate system) → rival summons
- Proximity shatter both ways; player melee breaks enemy circles

### Done — Phase G–H+ (see CHANGELOG / tags v0.1–v0.3.1)

Class abilities, field ecology, char select, gear, minimap, boot unlock.

### Done — Phase I (2026-07-11)

- Demo deck productized (`DEMO_ROSTER` + content gate from `summonModels.json`)
- Summon manifest coverage + aliases (`risen`/`undead` → zombie)
- WW remains playable fighter only (not a hand card)

### Done — Post-I architecture + content (v0.4 → v0.13.1)

Shave, expandability, vertical dungeons, rival AI, void, full element interplay, FieldWorld, minion scale, fire/phoenix VFX, cloak path. **Detail:** `CHANGELOG.md`. **Living inventory:** §14 below.

### Open / next (product, not scaffolding)

| Stream | Status |
|--------|--------|
| Manual side-by-side feel checklist (§11) | Open |
| Full catalog models (292 cards; 4 playable GLBs) | Incremental — content gate |
| Grave tags-only (GraveSystem still owns some lifecycle VFX) | Partial — combat storage is MinionRuntime |
| King of the Spire depth beyond current field read | Ongoing — ground already primary skill |

No old code enters the tree. Behavior comes from this plan + playtesting the reference build + CHANGELOG.

---

## 14. Current implementation inventory — **v0.13.1** (2026-07-13)

> **North-star design (unchanged):** King of the Spire — field geometry combat, delayed rituals, telegraphed pressure, mana-as-posture, reading the ground as the primary skill.  
> **This section is the shipped map.** Design tables in §3 are parity *targets*; FEEL / data may have diverged intentionally — trust `src/data/feel.ts` + JSON for numbers.

**Repo state:** `package.json` **0.13.1** · `main.ts` ~81 LOC · clean-room (no old `src/` copy).

### 14.1 Session + shell

| Piece | Status | Where |
|-------|--------|--------|
| Vite + TS + Three + Draco | Done | scaffold, `public/draco/` |
| Boot flavor / table | Done | `TableBoot`, `createTableBootHost` |
| Character select (dual: you + rival) | Done | `ui/CharSelect` + `ui/select/*` |
| Dual Q/E loadout + optional relic | Done | `AbilityLoadout`, `GearLoadout` |
| Enter match / pause / soft reset / new match | Done | `GameSession`, `MatchLifecycle`, `MatchReset`, `PauseMenu` |
| First-to-3 rounds | Done | `MatchState` |
| Defeat: both sides HP-zero | Done | `MatchState` + `DamageService` / `isHpDefeated` |
| Rebind keys (cookie) | Done | `bindings`, pause rebind |
| Input phases (select / playing / paused / rebind) | Done | `InputPhase` |
| `main.ts` composition only | Done | ~81 lines; session + tick |

### 14.2 Movement + fighters

| Piece | Status | Notes |
|-------|--------|--------|
| Playable roster | Done | pepe, mumu, dark_mage, water_wizard (`fighters.json`) |
| Full loco suite | Done | walk/run/runFast, jump, roll, air dodge, crouch, fast-fall |
| Loco polish | Done v0.12.18 | walk prefers Walking; DM/WW `run`:=`runFast` (no Alert-as-run) |
| Shared `FighterBody` + `MoveIntent` | Done | player + rival same FEEL body |
| `driveLocoVisual` / exclusive mixer | Done | shared resolveLocoClip path |
| Third-person cam + pointer lock | Done | |
| Camera occlusion (wall/pillar ghost) | Done v0.13.1 | LOS cam→player model; `CameraOcclusionSystem` |
| Meshy ship suite + pure strip | Done | `scripts/meshy-fighter-ship-suite.mjs`, `anims:strip` |
| Cloak reweight + hem sim | Done v0.12.19 | dark mage verified; `src/vfx/cloak/` |

### 14.3 World / arena

| Piece | Status | Notes |
|-------|--------|--------|
| Seeded dungeon (`?seed=`) | Done | MST rooms, shrines, pillars, ritual tiles |
| Multi-story terraces | Done v0.6 | stairs/drops, walkable height policy |
| Pathfinding (rival) | Done v0.9 | walk + jump edges, stuck repath |
| Minimap + multi-story chart | Done | top-left; story-aware |
| Soft reset → spawns | Done | atomic `MatchReset` |

### 14.4 Hand, ritual, minions

| Piece | Status | Notes |
|-------|--------|--------|
| 3-slot hand + auto-draw | Done | `HandSystem` |
| Ritual channel + interrupt + refund | Done | `RitualSystem`, `ritualHandoff`, `CastGate` |
| **Content gate** | Done | playable deck = GLBs in `summonModels.json` |
| Catalog | Done | 292 cards in `cardData.json`; art under card-images |
| Shipped summon models | Done | acolyte, imp, air_elemental, **zombie** (+ aliases risen/undead) |
| **`MinionRuntime` sole combat host** | Done v0.12.18 re-land | ritual + grave units one `MinionUnit[]` |
| Façades | Done | `SummonSystem` manifest/tether; `GraveSystem` stones/phoenix/shock tags |
| Pure `decideMinion` + roles | Done | `minionBrain`, `minionRoles` |
| Damage bus / board caps | Done | soft **16** / hard **40** per side; concurrent loads **3** |
| Spatial + stagger | Done | `minionSpatial`, `minionStagger` |
| Path-aware chase | Done | `minionPathChase` + dungeonPath |
| Shared presence (mound/stone) | Done | `minionPresence` |
| Pack tactics | Done | anti-clump, engage scream (role-gated) |
| Progressive minion load | Done | `suite: 'minion'`; rare clips via `ensureClip` |

### 14.5 Combat + rival AI

| Piece | Status | Notes |
|-------|--------|--------|
| Melee (player + rival shared resolve) | Done | `meleeResolve`, `MeleeSystem` |
| Ward channel (R) | Done | absorb charges; dual ward for rival |
| Telegraphs + i-frames on roll | Done | circle/donut/cone; clean dodge mana |
| DamageService single HP sink | Done ARCH | curse, i-frames, execute, defeat |
| BodyLock | Done | stun / void_loop / limb_crunch |
| Pure enemy brain | Done | melee > telegraph > ability > ritual > move |
| Rival gait + path + jumps | Done | shared body; multi-tool pathing |
| Rival aim by spell system | Done | `enemyAim` |
| CombatLoop phase table | Done | preMove → bodies → field → resolve → pools → present |
| CombatEvents / GameIntent | Done | event-native AI hooks |

### 14.6 Class abilities + field ecology

| Class | Spell | Status |
|-------|--------|--------|
| Water | Water pool zone | Done — plant, rim, presence |
| Fire | Fireball + ground patch | Done — charge, patch DPS |
| Electric | Raincloud storm | Done — skill-shot cloud, hex streams, crackle language |
| Air | Tornado zone | Done — pull/fling/haste |
| Death | Gravestone → risen | Done — stones, rise, phoenix path |
| Void | Void portal | Done — freefall lock, suction, black hole fuses |

**FieldWorld (ARCH-018):** single detect/apply for both casters; continuous void refresh; kill dual-CAS cross glue.

**Interplay (15 pair contracts + continuous VFX)** — `INTERPLAY_SPEC` + punchy fal VFX:

boil_pool · chain_splash · waterspout · bog · detonate_patch · smoke_dome · smolder_grave · phoenix · blackbody · storm_derail · shocked_dead · discharge_exit · crow_storm · suction_gate · black_hole · cursed_execute · pressure_seal waterfall

**Risen body VFX:** electric surface crackle (posed shell) · fire fal flame flipbook cloak + updraft · phoenix ash re-rise (`fromAsh`).

### 14.7 Package layout (actual)

```
src/
  app/          # GameSession, matchEnter, createMatchSystems, lifecycle, reset, rival
  match/        # MatchState, Combatant, CombatLoop, MatchEpoch
  world/        # dungeon gen/path/vertical, ArenaMesh, DungeonSession, walkable
  actor/        # PlayerController, EnemyController, FighterBody, pure AI modules
  combat/       # DamageService, Melee, Ward, Telegraph, CastGate, Gear*, Status
  ability/      # catalog, loadout, runtime, ClassAbilitySystem façade, spellTypes
  field/        # zones, grave, void, shock, smolder, interplay, FieldWorld, VFX
  ritual/       # channel + handoff
  summon/       # MinionRuntime, brain/execute/path/board, SummonSystem façade
  hand/         # deck slots
  anim/         # clip prep, loco graph
  model/        # CharacterRig, fighter registry
  ui/           # HUD, CharSelect, Pause, MiniMap, Hand, WavesCard, feedback
  input/        # bindings, GameIntent, GameplayInputRouter, InputPhase
  data/         # FEEL, deck, loaders
  vfx/          # cloak, ward shield, robe cloth
  architecture/ # import boundary tests
```

### 14.8 Content + tooling

| Asset / tool | Status |
|--------------|--------|
| Playable fighter packs | pepe, mumu, dark_mage, water_wizard (meshy suite) |
| Summon packs | acolyte, imp, air_elemental, zombie |
| Ability GLBs | gravestone, water basin, fire orb, tornado/lightning totems (raincloud procedural) |
| fal VFX plates | particles + cross plates under `public/vfx/` |
| Card art catalog | full arts under `public/images/card-images/` |
| Anim strip CLI | `npm run anims:strip` |
| Meshy ship scripts | fighter suite + zombie suite under `scripts/` |

### 14.9 Intentionally not done / do not re-open wrong

| Item | Note |
|------|------|
| Full 292 modeled summons | Content pipeline; gate already works — drop GLB → appears |
| Rapier / Colyseus / chain | Out of scope (plan §1) |
| Dual-cast debug | Removed v0.11.2 |
| Mid-match model swap (Shift+digit) | Removed |
| Dual combat hosts / full-clip holds / repath thrash | Failed experiment; see zombie docs |
| Copy from `~/card-summon-game/` | Still forbidden |

### 14.10 Doc map (who owns what truth)

| Doc | Role |
|-----|------|
| **This file (`PORT_PLAN.md`)** | Design north star + shipped inventory |
| `CHANGELOG.md` | Versioned ship notes (source of “what changed when”) |
| `MINION_RUNTIME_PLAN.md` / `docs/ZOMBIE_MASTER.md` | Minion architecture target + progress |
| `FIELDWORLD_DESIGN.md` / `INTERPLAY_SPEC.md` | Field geometry + pair contracts |
| `ARCHITECTURE_EXECUTION_PLAN.md` | ARCH-001…018 closed through FieldWorld |
| `MAIN_SHAVE_PLAN.md` | main.ts shave (complete) |
| `README.md` | Play controls + short phase pointer |
