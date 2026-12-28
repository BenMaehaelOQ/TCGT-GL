# Minion Runtime + Zombie Brain Plan

**Date:** 2026-07-12  
**Status:** Cornerstone landed (M0–M4 + M6 role map) — 2026-07-12  
**Related:** `AI_BRAIN_NOTES.md` (rival + reuse lessons), `summonPolicy.ts`, `SummonSystem.ts`, `GraveSystem.ts`

**Goal:** Make concurrent minions the default product surface for the full deck — not “3 demo units with copy-paste AI,” and not “clone rival mage brain onto every zombie.”

**Non-goals:** Rival ability parity, pathfind per minion, `FighterBody` per unit, stuffing IQ into `GraveSystem` / `SummonSystem`.

---

## Anchor constraints (today)

| Constraint | Where |
|------------|--------|
| Cap `FEEL.maxSummonsPerSide = 3` (+ async reserve on manifest) | `feel.ts`, `SummonSystem` |
| Pure policy exists (~72 LOC) | `src/summon/summonPolicy.ts` |
| Two hosts, two dialects | `SummonSystem` (deck) vs `GraveSystem` risen (clip/hold) |
| Zombie card + risen share packs | `summonModels.json` |
| Full catalog ~292; playable roster gated | `DEMO_ROSTER` in `deck.ts` |

---

## Code-judo thesis

The full deck fails if you scale **hosts** and **if-chains**. It works if you scale **one shallow unit runtime + data roles**.

```text
WRONG scale path
  GraveSystem zombie ifs
  + SummonSystem card ifs
  + per-card special cases
  + N × rival-like controllers
  → O(cards × systems) spaghetti, N × heavy bodies

RIGHT scale path
  pure minionBrain(sit) → MinionIntent
  one MinionRuntime ticks N units
  presentation port (rig / playClip+animHold)
  card → archetype/role data (not code branches)
  frame sit built ONCE, then per-unit decide
```

**Zombie brain is the first archetype** on that runtime — not a one-off.

---

## Target architecture

```text
                    ┌──────────────────────────┐
                    │  FrameSit (built once)   │
                    │  fighters, unit lists,   │
                    │  spatial buckets, caps   │
                    └────────────┬─────────────┘
                                 │
              ┌──────────────────┼──────────────────┐
              ▼                  ▼                  ▼
        minionBrain         minionBrain        minionBrain
        (pure, N calls)     …                  …
              │                  │                  │
              └──────────────────┼──────────────────┘
                                 ▼
                    ┌──────────────────────────┐
                    │  MinionRuntime.execute   │
                    │  move / attack / hold    │
                    │  damage requests         │
                    └────────────┬─────────────┘
                                 │
              ┌──────────────────┼──────────────────┐
              ▼                  ▼                  ▼
         DeckSummonPort     RisenPort          (later roles)
         CharacterRig       playClip/animHold
```

| Piece | Lives | Notes |
|--------|--------|--------|
| `minionBrain.ts` | `src/summon/` | Pure: sit → intent. Table-tested. |
| `minionRoles.ts` / card role | data + thin map | `zombie`, `swarm`, `bruiser`, … — behavior knobs, not classes |
| `MinionRuntime` | `src/summon/` | Owns living units, caps, tick order, damage queue |
| `SummonSystem` | thin façade or merge | Manifest + deck tether + port to runtime |
| `GraveSystem` | store + field tags only | Rise/shock/phoenix; **no chase/attack IQ** |
| Presentation ports | per body type | Never unify via `driveLocoVisual` for minions |

**Do not** merge risen and deck into one fat `RisenPill | ActiveSummon` god type on day one. Unify on **intent + runtime tick**, with adapters:

```ts
interface MinionHandle {
  id: string;
  owner: SummonOwner;
  x, y, z, facing: number;
  hp, maxHp: number;
  attackCd: number;
  role: MinionRoleId;
  // presentation
  animHold: number;
  flags: { spawning, dying, shocked, burning, fizzling };
}
```

Hosts project their storage into `MinionHandle` (or runtime owns storage and hosts only spawn/dispose).

**Preferred end state:** runtime owns combat units; GraveSystem spawns into runtime with `source: 'grave'`; SummonSystem spawns with `source: 'ritual'`. Field tags (shock) call runtime `applyTag(id, 'shock')`.

---

## Multi-concurrent as the cornerstone

Everything below is sized for **dozens of units**, not “3 works.”

### Cap & economy (product + sim)

| Concern | Plan |
|---------|------|
| Soft cap | Raise `maxSummonsPerSide` in phases (3 → 6 → 12) behind FEEL |
| Hard cap | Absolute safety (e.g. 16/side) to protect frame budget |
| Reserve | Keep current async reserve pattern; generalize to runtime |
| Tether | Already scales drain × unit count — rebalance when cap rises |
| Deck spam | Optional: cost tiers / board tax when near cap (data later) |
| Risen vs deck | Decide **one board budget**: either shared cap or separate `maxRisen` + `maxSummons` with a combined soft ceiling |

**Recommendation:** shared **board population** budget per side:

```ts
boardCount = deckSummons + risen (non-dying)
canSpawn if boardCount + reserved < FEEL.maxMinionsPerSide
```

Full deck without a shared budget double-dips army size (grave + rituals).

### FrameSit built once per frame (critical)

Today `SummonSystem.update` rebuilds foe lists **inside the per-summon loop** (filter living × N). That is O(N²) shape already.

```ts
// once
const sit = buildMinionFrameSit({
  playerPos, enemyPos,
  units: runtime.snapshotHandles(), // both sides
  dt, time,
});
// O(N)
for (const u of living) {
  const intent = decideMinion(u, sit);
  execute(u, intent, sit);
}
```

`buildMinionFrameSit` responsibilities:

- living unit arrays by owner
- optional grid/hash for nearest-foe (when N > ~8)
- fighter positions
- global time for stagger seeds

### Spatial query (when N grows)

| N per side | Approach |
|------------|----------|
| ≤ 6 | Linear nearest is fine |
| 7–16 | Uniform grid (cell ~ engage radius) or simple bucket |
| 16+ | Same grid + **staggered brain** (below) |

Do **not** pathfind. `stepTowardXZ` + floor sample only.

### Staggered brain (optional phase, design now)

Presentation every frame; **decide** every frame for attackers in range, every 2–3 frames for far units:

```ts
const phase = (hash(id) + frameIndex) % STAGGER;
if (far && phase !== 0) reuseLastIntent(u);
```

Keep last intent on the handle. Prevents 24 identical re-targets thrashing.

### Presentation budget

- One-shots via `animHold` (already correct for risen)
- Deck summons: explicit hold window (partially via attackCd hack) → **formalize `animHold` on all minions**
- Don’t call `rig.play('Walking')` if already Walking
- Mixer update every frame OK; avoid clip restart thrash

### Load / memory

- Shared packs via `summonModels.json` (already)
- Geometry cache in rig load path — verify no per-spawn full decode if already cached
- Cap concurrent `manifest` loads (e.g. max 2 in-flight GLBs) so full-hand rituals don’t hitch

### Damage aggregation

Keep fighter damage queued per frame (`pendingFighterDmg` pattern) so CombatLoop applies once. Unit-vs-unit can stay immediate but go through one helper so curse/mults don’t fork.

---

## Zombie brain contract (pure)

```ts
type MinionIntent =
  | { type: 'hold' }                    // anim / spawn / death lock
  | { type: 'idle' }
  | { type: 'chase'; x: number; z: number; targetId?: string }
  | { type: 'attack'; target: MinionAttackTarget }
  | { type: 'die' };                    // host starts death clip

// later roles may add:
// | { type: 'scream' } | { type: 'special'; id: string }
```

**Priority (zombie default):**

```text
dying → hold(anim)
spawn/arise hold
shock stun / electrocution hold
attack if in range + cd ready
chase preferred target
idle
```

**Target policy (shared, extend `pickSummonTarget`):**

1. Nearest foe **minion** in engage band
2. Else rival fighter
3. Optional role bias: zombie prefers low-HP foe minion (swarm finish)

**Inputs (`MinionSit`):**

```ts
{
  self: MinionHandleView;
  fighterFoe: XzY;
  foeUnits: readonly UnitRef[];  // from FrameSit, prefiltered
  role: ZombieRoleParams;        // ranges, dmg mult, engage
  rng: () => number;             // only if needed
}
```

No Three, no GraveSystem types, no card JSON blobs inside decide.

### Role params (data, not code)

```ts
// minionRoles.ts or FEEL.minionRoles.zombie
{
  id: 'zombie',
  moveSpeed: 2.8,          // slightly under generic summon
  engageRadius: 9,
  attackRange: 2.2,
  attackCd: 2.0,
  preferFoeUnits: true,
  ariseHoldUsesClip: true,
  clips: {
    idle: 'Idle', walk: 'Walking', attack: 'Attack',
    arise: 'Arise', dead: 'Dead', shock: 'Electrocution',
    scream: 'ZombieScream' // optional later
  }
}
```

Imp / acolyte / air_elemental map to other roles later (`swarm`, `skirmisher`, …) with same brain + different params. **Full deck = more rows in the role table + models, not more tick systems.**

---

## Presentation ports

### Risen (already close)

```text
intent.hold / arise  → animHold already set on spawn
intent.chase         → setLoco(moving) if animHold <= 0
intent.attack        → playClip('Attack') + animHold
intent.die           → playClip('Dead') + dying
field shock          → playClip('Electrocution') + animHold  (tag, not brain)
```

### Deck summon

Formalize the same hold model on `ActiveSummon`:

- `animHold` field
- spawn hold = role/clip or `FEEL.summonSpawnHold`
- attack sets hold from `clipDuration('Attack')`
- loco only if `animHold <= 0`

Do **not** route minions through `driveLocoVisual` (needs `FighterBody` + loco graph). Pattern match only.

---

## Layers (rival vs minion)

| Layer | Rival (mage) | Minion (zombie / deck) |
|-------|--------------|-------------------------|
| Body / loco | `FighterBody` + pathfind | Root / pill + `chaseXZ` |
| Chase policy | `pickChaseTarget` + jump graph | `pickSummonTarget` / minion brain |
| Combat brain | `enemyBrain` (deep) | `minionBrain` (shallow) |
| Verbs | melee / ability / ritual / ward | chase / attack / hold / die |
| Presentation | `driveLocoVisual` | `playClip` + `animHold` + `setLoco` |
| Field plants | CAS + callbacks | None (unless future role) |

**Budget rule of thumb:**

```text
1 rival brain  = deep (abilities, path, body)
N minions      = shallow (target, range, attack CD, clip hold)
Field          = tags (shock/burn/death), not AI
```

---

## Phased PR plan

### PR-M0 — Contract freeze (doc + types only)

**Ship:** this doc + `MinionIntent` / `MinionRoleId` types (optional early).

**DoD:** Both agents agree: shared cap model, risen vs deck budget, no rival stack on minions.

---

### PR-M1 — Pure `minionBrain` + expand `summonPolicy`

**Files:** `src/summon/minionBrain.ts`, `minionBrain.test.ts`, extend `summonPolicy.ts`

**Scope:**

- `decideMinion(sit) → MinionIntent`
- Target pick stays pure; add optional “prefer wounded unit”
- Role params injected (zombie defaults)
- **No** GraveSystem / SummonSystem behavior change yet (or wire summon only behind flag)

**DoD:** Table tests: spawn hold, attack range, prefer foe unit, no attack while hold, die short-circuit.

**Bar:** Zero GLB, zero Three in brain file.

---

### PR-M2 — Deck path: brain-driven SummonSystem (behavior parity)

**Files:** `SummonSystem.ts` only thins; brain called from update

**Scope:**

- Build FrameSit once per update
- Replace inline chase/attack branches with decide → execute
- Introduce `animHold` on `ActiveSummon`
- Keep tether / cap / reserve / epoch as-is

**DoD:** Existing summon combat feel unchanged; tests for policy still green; optional integration test with fake units.

**Structural rule:** If `SummonSystem` crosses ~550–600 after this, extract `minionExecute.ts` **before** adding roles.

---

### PR-M3 — Risen path: stop IQ in GraveSystem

**Files:** `GraveSystem.ts` (delete chase/attack loop), runtime adapter or shared tick entry

**Scope:**

- On rise, register unit with MinionRuntime (or summon system as host) with `role: zombie`, `source: grave`
- GraveSystem keeps: stones, TTL rise, shock tag, burn/phoenix, dispose hooks
- Field `tagShock` → runtime/presentation electrocution hold
- Death → intent.die / dead clip already on unit

**DoD:** Risen chase/attack behavior matches current dumb defaults via brain; GraveSystem line count **drops**; no new risen-only target math.

**This is the critical anti-spaghetti PR.** If risen and deck still diverge after M3, full deck will fork forever.

---

### PR-M4 — Unified board cap + multi-spawn hardening

**Scope:**

- `FEEL.maxMinionsPerSide` (shared) or explicit dual caps + combined soft cap
- `canManifest` / grave rise both check same budget
- Concurrent load queue (max in-flight GLBs)
- Raise demo cap 3 → 6 with tether retune
- Stress test: spawn max each side, no over-cap, no epoch ghosts

**DoD:** Cannot exceed cap via ritual+grave race; late load aborts cleanly (already mostly true — extend to risen).

---

### PR-M5 — Multi-unit performance pass (N=12 class)

**Scope only when M3–M4 stable:**

- Spatial buckets for foe query
- Optional brain stagger for far units
- Clip restart guards
- Profile: CombatLoop frame with 12+12 minions

**DoD:** Document budget (e.g. &lt; X ms minion tick in dev profile); no pathfind.

---

### PR-M6 — Full deck data pipeline (product cornerstone)

**Not brain IQ — content scale:**

| Track | Work |
|--------|------|
| Models | `summonModels.json` rows + GLB packs per playable slug |
| Roster | Grow `DEMO_ROSTER` / replace with “has model” filter from catalog |
| Roles | Map `type` / slug → `MinionRoleId` (default `zombie` or `generic`) |
| Cards without models | Stay unplayable or ritual-fail-refund (already fix-free ethos) |
| Hand / draw | Full catalog only when models+roles exist |

**Brain stays dumb.** Deck width is data.

Suggested role set for first full-deck pass:

| Role | Behavior delta |
|------|----------------|
| `generic` | Current summon policy |
| `zombie` | Slightly slower, unit-prefer, arise/shock clips |
| `swarm` | Faster, weaker, shorter engage |
| `bruiser` | Slower, harder hit, longer CD |

Anything that needs projectiles/auras is a **later role**, not M1–M3.

---

### PR-M7 — Optional intelligence (after board is solid)

Only if play needs it:

- Focus fire (lowest HP foe unit)
- Spread targets when 3+ allies pile same target (anti-clump)
- ZombieScream on first sight / pack buff (presentation + tiny sit flag)

Still pure brain rows — not GraveSystem specials.

---

## Tick ownership (CombatLoop)

Today: `phasePools` → `summons.update` + risen inside CAS/field tick.

**Target:**

- Field still owns grave stones / rise **spawn events**
- **One** minion runtime tick in pools phase (or field end) for all living minions
- Avoid double-ticking risen (grave update + runtime)

Atomic rule: spawn registration and first tick must not leave a unit in two lists.

---

## Testing strategy

| Layer | Tests |
|--------|--------|
| Brain | Table-driven intents (M1) |
| Cap | Reserve + concurrent manifest + shared board (M4) |
| Execute | Fake handles: move step, attack cd, hold blocks loco |
| Regression | Summon-vs-summon + fighter pending dmg |
| Stress | 12v12 headless tick loop (no GLB) with stub ports |

No scene required for the cornerstone.

---

## Explicit non-goals / anti-patterns (blockers)

1. **`driveLocoVisual` for zombies** — wrong body model.
2. **Per-minion `EnemyController` / pathfind** — footprint death.
3. **Per-minion `ClassAbilitySystem`** — already one of the heaviest systems.
4. **Growing `GraveSystem` past ~1k with AI** — extract or refuse.
5. **Card-id switch statements** in tick (`if slug === 'zombie'`) — use role data.
6. **Rebuilding foe lists inside the N loop** — FrameSit once.
7. **Rival brain “support” minions** — different product; deep vs shallow stacks stay split.

---

## Suggested ship order

```text
M0 contract
 → M1 pure zombie/generic brain + tests
 → M2 wire SummonSystem (parity)
 → M3 risen uses same brain (delete Grave IQ)
 → M4 shared cap + raise concurrent limit
 → M5 spatial/stagger if profiling hurts
 → M6 roster/models/roles for deck expansion
 → M7 pack tactics only if needed
```

**Cornerstone milestone for “full deck is unblocked”:** **M3 + M4 + M6-data**.  
M1 alone is not enough; dual hosts without shared board will not carry 292 cards.

---

## Work split (multi-agent)

| Agent | Owns |
|--------|------|
| **Risen/clips chat** | Ports stay solid: `playClip` / `animHold` / setLoco; no AI growth in GraveSystem; help M3 registration hooks |
| **Brain / runtime chat** | M1–M2 brain + SummonSystem; M4 caps; runtime extraction |
| **Either** | M3 merge (needs both) — schedule as joint or one agent with free hand on both files |
| **Neither** | Rival ability AI (out of scope) |

---

## Success criteria (product)

1. Player and rival can each sustain **≥6** concurrent minions without soft-lock or over-cap races.
2. Deck zombie and grave risen **feel like the same species** (same brain, same clips where shared).
3. Adding a new deck creature = model pack + role row + roster entry — **not** a new AI file.
4. Minion tick stays shallow: no pathfind, no CAS, no ward.
5. `GraveSystem` / `SummonSystem` do not become dual 1k-line AI dumps.

---

## One-line summary

**Build a multi-unit minion runtime with a pure zombie role brain, one FrameSit per frame, shared board caps, and presentation ports — then grow the deck as data on that runtime.**

That is the full-deck cornerstone. Zombie is the first role, concurrent population is the hard requirement, and rival-style depth is explicitly out of the minion stack.

---

## File map (landed)

| File | Role | Status |
|------|------|--------|
| `MINION_RUNTIME_PLAN.md` | This plan | live |
| `AI_BRAIN_NOTES.md` | Rival lessons + summon reuse notes | live |
| `src/summon/summonPolicy.ts` | Pure target/range/damage + preferWounded | landed |
| `src/summon/minionTypes.ts` | Intent / handle / role id contract | landed |
| `src/summon/minionBrain.ts` | Pure decide | landed |
| `src/summon/minionRoles.ts` | Role params + slug map | landed |
| `src/summon/minionBoard.ts` | Shared board budget helpers | landed |
| `src/summon/minionRuntime.ts` | Deferred — hosts still own storage; IQ + damage unified | later (D4) |
| `src/summon/minionDamageBus.ts` | Cross-host unit HP (D0) | **landed v0.11.47** |
| `src/summon/minionIds.ts` | `summon_*` / `risen_*` ids | **landed v0.11.47** |
| `src/summon/minionFrameSit.ts` | One FrameSit per tick (D2) | **landed v0.11.47** |
| `src/summon/minionExecute.ts` | Shared chase/hold math (D1) | **landed v0.11.47** |
| `src/summon/risenMinionCombat.ts` | Risen execute verbs (D1) | **landed v0.11.47** |
| `src/summon/SummonSystem.ts` | FrameSit + brain + animHold + bus | landed |
| `src/field/GraveSystem.ts` | Stones/tags/rise; brain; bus; &lt;1k | landed |
| `src/app/createMatchSystems.ts` | `wireMinionBoard` bus + peers | landed |
| `public/data/summonModels.json` | Shared GLB packs | live |
| `src/data/feel.ts` | `maxMinionsPerSide: 6`, hard 16 | landed |

### Adding a new card-summon model

1. Drop GLB pack under `public/models/fighters/<slug>/`
2. Add row in `public/data/summonModels.json`
3. Map role in `minionRoles.ts` (`SLUG_ROLE` / `setSlugRole`) — default `generic`
4. Append `{ name, slug }` to `DEMO_ROSTER` in `deck.ts` (or gate on `hasSummonModel`)
5. No new AI file. Brain stays dumb.

---

## Audit — landed M0–M4 + M6 (2026-07-12)

Formal review against this plan + code-quality bar. Suite: **427 tests green**, `tsc` clean.

### Verdict

**Approve with blockers before N grows / full deck ships.**

The cornerstone is real: pure brain, role table, shared board budget, both hosts call `decideMinion`, expansion is data. That matches the plan’s “right scale path.”

What is **not** done yet is full multi-unit correctness (cross-host damage) and structural cleanup (GraveSystem past 1k, dual execute, FrameSit not fully once). IQ is unified; **combat resolution and storage are still forked.**

### What they got right

| Claim | Evidence | Grade |
|--------|----------|--------|
| Pure brain | `minionBrain.ts` ~106 LOC, no Three, clear priority | A |
| Contract types | `minionTypes` intent/handle/source/role | A |
| Role data | `minionRoles` + slug map; no tick `if (slug)` | A |
| Shared board math | `canSpawnOnBoard` pure + tests | A |
| Deck path | `animHold`, brain decide, role from slug, reserve + re-check after await | A− |
| Risen path | Chase if-chain removed; stones/shock/phoenix stay on Grave | A− |
| Wire | `wireMinionBoard` both graves ↔ summons | A |
| Caps | soft 6 / hard 16 / tether 0.22 | A |
| Tests | brain hold/attack/chase/wounded + board | B+ (thin on hosts) |

### Structural findings (priority order)

#### P0 — Cross-host unit combat is broken / incomplete

**Deck → risen:** `SummonSystem.executeAttack` only searches `living` deck summons. Target id `risen_N` never matches → **silent whiff** (no fighter fallback either).

**Risen → deck:** Works via `damageFoeDeckUnit` when id starts with `summon_`.

**Risen → risen:** Explicit fallthrough to `onDamageFoeHp` (fighter) — **wrong target**. Comment admits “later.”

**Code judo:** One damage port, not host-private lists:

```ts
// conceptual board peer
damageUnit(id: string, dmg: number): boolean  // summon_* | risen_*
// or runtime-owned registry keyed by MinionUnitRef.id
```

Until this ships, “same species” is anim/AI only — **not combat board**.

#### P1 — `GraveSystem` is 1005 LOC (crosses 1k)

Plan + review bar: don’t grow past 1k without extract. File still owns stones, phoenix, shock dress, rise load, **and** execute chase/attack.

**Remedy before M5/M7 feature work:**

- Extract `risenCombat.ts` or `minionExecute.ts` (shared step/attack helpers)
- Or register risen into a thin `MinionRuntime` and delete tick combat from Grave

#### P1 — Dual execute paths (plan debt called out)

| | Deck | Risen |
|--|------|--------|
| Chase | `stepChase` + slideMove | `executeRisenChase` (no slide) |
| Attack | card ATK × FEEL | `r.attackDmg` constant |
| Unit dmg | local list | peer callback + fallthrough |
| Clip hold | animHold from Attack | playClip + animHold |

Brain is shared; **verbs are not**. N-scale and M7 will fork twice unless execute is unified.

#### P2 — FrameSit not fully “once”

`SummonSystem.update` builds `byOwner` once, then **per unit** calls:

```ts
...(this.boardPeers?.extraFoeUnits?.(s.owner) ?? [])
```

That re-runs `grave.unitRefs()` N times. Plan required one FrameSit; fix:

```ts
const extraByOwner = { player: peers.extraFoeUnits('player'), enemy: ... };
// inside loop: [...byOwner[foe], ...extraByOwner[s.owner]]
```

Grave already builds `foeUnits` once per `tickRisen` — better.

#### P2 — `spawning` flag conflates spawn with any `animHold`

```ts
spawning: s.age < FEEL.summonSpawnHold || s.animHold > 0
```

Attack hold sets “spawning” true. Harmless today (brain holds on `animHold` first) but muddy for M7 / telemetry. Prefer `spawning: age < spawnHold` only.

#### P2 — Risen speed ignores role table at chase

`executeRisenChase(..., r.moveSpeed, ...)` uses pill field (phoenix mult OK) but role `moveSpeed` is only used for defaults at spawn — OK for phoenix, document as intentional.

#### P3 — Thin host integration tests

Pure brain tests are good. Missing:

- Cap race ritual + rise (both sides)
- Deck hits risen / risen hits deck
- `extraFoeUnits` inclusion in target pick (integration)

#### P3 — No concurrent GLB load queue

M4 called for max in-flight loads. Epoch + reserve exist; **no** global “max 2 manifests loading” yet. Fine until mass ritual spam.

#### P3 — `intent.type === 'die'` never produced by brain

Brain returns `hold` while dying; hosts flip dying before decide. Dead code path on deck `else if die`. Either brain emits `die` once or drop the intent variant until needed.

### Approval bar vs plan

| Plan DoD | Status |
|----------|--------|
| Same brain deck + risen | **Met** |
| Shared cap 6/side | **Met** (wire required — tests alone may not wire) |
| Expand as data | **Met** |
| FrameSit once | **Partial** |
| No dual damage dialect | **Fail** (P0) |
| GraveSystem thin | **Fail** (1k+) |
| One execute layer | **Deferred** (acceptable only if P0 fixed first) |

**Presumptive blockers for “full deck cornerstone complete”:** P0 cross-host damage, P1 Grave size / dual execute before more features.

---

## Deferred roadmap (revised)

Order is intentional: **correctness → structure → scale → IQ**.

### D0 — Cross-host damage registry (unblock full board) — **do first**

**Why first:** M5/M7 and full deck are theater if units can’t hit each other.

**Scope:**

1. Shared id convention (already `summon_*` / `risen_*`) — document as contract.
2. `MinionDamageBus` or board peers:

```ts
interface MinionCombatPorts {
  tryDamageUnit(id: string, raw: number): boolean;
  // optional: resolveUnit(id) → { hp, owner } for tests
}
```

3. Wire both graves + SummonSystem into one registry at `wireMinionBoard`.
4. Deck `executeAttack` unit branch → port (not local list only).
5. Risen attack unit branch → port (risen_* and summon_*); **never** fall through to fighter if kind === 'unit'.
6. Tests: deck↔risen, risen↔risen, miss id no fighter chip.

**Out:** spatial, scream, storage ownership.

**DoD:** scripted 1v1 unit ids deal HP; fighter only when `kind === 'fighter'`.

---

### D1 — Shared execute helpers (delete dual chase/attack)

**Files:** `src/summon/minionExecute.ts` (or similar)

**Scope:**

- Pure-ish move step: `stepMinionXZ` wrapping `stepTowardXZ` + optional slide
- Attack resolve: set CD, anim hold duration, damage via D0 port
- Clip key from `role.clips`
- Both hosts call this; delete `executeRisenChase` / thin `stepChase`

**DoD:** GraveSystem line count well under 1k; SummonSystem not growing.

**Code judo:** This is 80% of “MinionRuntime without storage move.” Don’t wait for full runtime ownership.

---

### D2 — True single FrameSit builder

```ts
// minionFrameSit.ts
buildMinionFrameSit({
  deck: SummonSystem snapshot,
  risenPlayer, risenEnemy,
  fighters,
}): {
  foeUnitsFor(owner): MinionUnitRef[];
  // precomputed once
}
```

Both hosts consume; no per-unit `extraFoeUnits()` calls.

**DoD:** Unit tests that sit is built once per tick (spy) or structure forces precompute.

---

### D3 — M5 Spatial + stagger (N=12 class)

**Trigger:** Profile 12v12 (or 6v6 + risen) when minion tick dominates.

**Scope:**

1. Uniform grid, cell ≈ max engage radius  
2. `queryFoesNear(self, engageR)` from grid  
3. Optional: far units reuse `lastIntent` every K frames (`hash(id)+frame % K`)  
4. Clip restart guards (deck already partial)

**Out:** pathfind, full FighterBody.

**DoD:** Document ms budget; no behavior change at N≤6 within tolerance.

---

### D4 — Full `MinionRuntime` storage (optional architecture)

**Only if** dual host lists keep biting (double tick, double dispose, cap races).

**Scope:**

- Runtime owns array of minion records + presentation ports  
- SummonSystem = ritual manifest + tether economy  
- GraveSystem = stones + rise spawn event into runtime  
- One tick from CombatLoop pools phase  

**Risk:** large migration. Prefer D0–D2 first; **D4 only if still messy**.

**DoD:** Single living list; grave cannot chase without runtime.

---

### D5 — M7 Pack tactics / scream (product IQ)

**Prerequisite:** D0 (board combat real), preferably D1.

| Feature | Sit input | Intent |
|---------|-----------|--------|
| Focus fire | already `preferWounded` | keep / strengthen |
| Anti-clump | ally count on same targetId | pick next wounded / fighter |
| ZombieScream | first engage / pack buff flag | `{ type: 'scream' }` + short hold |
| Pack buff | temporary role dmgMult or FEEL | execute applies aura timer |

Still pure brain rows — **no** GraveSystem specials.

**DoD:** table tests for anti-clump; scream only when clip exists.

---

### D6 — Content pipeline polish (M6 rest)

- Gate hand on `hasSummonModel` instead of only `DEMO_ROSTER` hardcode (optional)
- Concurrent load queue (max 2 GLBs)
- Cap stress test in CI (manifest + rise without wire regression)

---

## Suggested next ship sequence

```text
D0 cross-host damage     ← DONE v0.11.47
 → D1 shared execute     ← DONE v0.11.47 (GraveSystem ~986)
 → D2 FrameSit once      ← DONE v0.11.47
 → D3 M5 if profile hurts
 → D5 M7 pack tactics
 → D4 MinionRuntime only if hosts still hurt
 → D6 content gates
```

### D0–D2 follow-up audit (v0.11.47)

| Item | Result |
|------|--------|
| Deck → risen HP | Bus `risen_*` via grave `damageUnit` |
| Risen → deck HP | Bus `summon_*` via summons `damageUnit` |
| Risen → risen | Bus; **no** fighter fallthrough |
| FrameSit once | `buildMinionFrameSit` + `risenUnitRefs()` once per deck update |
| Grave size | ~986 after `risenMinionCombat` extract |
| Suite | 436 green |

---

## Commit hygiene note

Working tree mixes rival parity, minion work, card art dumps, zombie models. When committing, **slice**:

1. `summon/minion*` + SummonSystem + GraveSystem + createMatchSystems + feel (minion cornerstone)  
2. Rival AI parity (enemyBrain, melee, ward) if still uncommitted  
3. Assets separately  

Do not one-ball 20k lines of arts with brain code.

---

_Canonical path: `MINION_RUNTIME_PLAN.md` at repo root._
