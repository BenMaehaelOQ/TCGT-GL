# ZOMBIE_MASTER — Dev Plan (single host, pure anims, path-capable)

**Branch baseline:** dual-host combat at `c0ef55f` + later work.  
**Audience:** implementers. Do not re-run the failed dual-host “parity” stack.

### Progress (2026-07-12)

| Phase | Status |
|-------|--------|
| 0 Docs | **Done** — this file |
| 1 Pure strip | **Done** — `PURE_TRACK_SLUGS` + `--pure`; zombie re-stripped; Attack rot = original |
| 2 MinionRuntime storage | **Done** — single `MinionUnit[]` with `source: ritual \| grave`; façades only |
| Electric body crackle | Capsule base (pretty) + posed skinned shell when available; until death; `src/field/shock/RISEN_CRACKLE_PORT.md` |
| Minion load | `suite: 'minion'`; rare clips via `ensureClip`; warm uses `MINION_SPAWN_ANIM_KEYS`; no setTimeout upgrades |
| Fire body cloak | `dressBurnedRisen` surface crawl (shock parity) until death |
| Fire body ember | **Restored** on runtime burn tick |
| 3 Mound + stone presence | **Shared** — `plantMinionSpawnPresence` for card + spell; dispose on plant/abort |
| 4 Pathfinding | **Done helper** — `minionPathChase.ts` wired deck + grave |
| 5 Grave tags-only | **Open** |
| 6 Economy / scream | **Partial** — canScream simple on; short holds already |
| 7 Cleanup | **Open** |

---

## 1. Context — why this exists

Card zombies and spell (grave) zombies are the **same species**. Dual hosts (`SummonSystem` storage + `GraveSystem` risen AI) forced continuous “parity engineering”: two loco paths, two attack paths, stuck Arise, float beesline, etc.

**Code judo:** one storage owner (`MinionRuntime`), two thin entry points (ritual orchestrator + grave field tags). Not two brains that must be kept in sync.

Product vertical slice (both entry points):

> dirt mound + (optional) stone → crawl-out Arise → feet on floor → path-aware walk → short attack chip (+ simple scream optional)

---

## 2. Answers (must drive the plan)

### 2.1 Why does `strip-originals-to-anims.mjs` fuck with bones / pins / anchors?

**Intended job (what you want):** drop mesh/textures; emit **pure animation tracks** named for `model.glb` joints so the runtime skins the model’s bones + materials. Size + cache bust. Done.

**What it actually does today** (historical playable-fighter pipeline, not zombie-specific):

| Policy | Why it was added | Applies to zombie? |
|--------|------------------|--------------------|
| Drop non-Hips **translations** | Foreign packs ship bone lengths; applying them stretches the model skeleton | Reasonable if packs differ; **zombie pack joints match model** |
| Drop / re-anchor **Hips T** | Loco travel must be controller-owned (player/enemy `FighterBody`); raw hips XZ double-moves | Valid for **playable** walk/run. For **minions**, beesline/path already owns XZ — drop is OK **if** relative bob is preserved or Y plant is correct |
| Idle **f0-anchor** rotations to model rest | Char-select / idle when pack bind ≠ model bind | Only if `bindMatches` fails |
| Combat **pack-rest remap** rotations | Attack/roll when pack rest ≠ model rest | **Triggered when pack bind ≠ model** — can rewrite Attack hips R |
| Plant idle joints to rest | Standing pose for select | Idle-like only |

**Zombie audit fact:** model skin joints and every stripped clip target the **same 24 bone names**, exact match, no mixamo prefixes. Retarget at runtime is a no-op. Original attack **had** Hips T; strip **dropped T** and **remapped R** (combat pack-rest). That is not “wrong bone structure” — it is **the strip rewriting authored motion**.

**Verdict:** For bind-matched packs like zombie, strip should be **dumb**: mesh out, tracks in, optional time normalize to t0=0, write `anims/*.glb`. No combat remap, no idle plant, no “smart” hips policy unless a measured bind mismatch forces it. Playable pepe/WW packs that fail `bindMatches` may still need a **flagged** remap mode — not the default for zombie.

### 2.2 Is runtime `clipPrep` totally over-engineered, or critical elsewhere?

**Critical for other systems — yes, partially.**

`CharacterRig` is shared by **playable fighters + summons**. `prepareClip` exists so:

- Pepe/WW **spell casts** don’t bob hips into the floor (SPELL_REANCHOR)
- **Roll / dive / jump** hips policies match controller travel
- REST_PIN keeps loco/combat from double-hopping when packs still carry Hips T

**Over-engineered for zombies — yes.**

Layering **strip remap + runtime REST_PIN + UNDEAD_REANCHOR + zombie Attack quat reanchor** is double/triple rewriting. Bone names were already correct. Attack tilt was authored/stripped hips R, not wrong targets.

**Policy going forward:**

1. **Strip:** pure tracks for zombie (and any pack where bind≈model).  
2. **Runtime:** one boring default for minions — plant feet (Hips T rest or identity if already plantable); **no** undead-special quat science until a playtest proves need.  
3. **Do not delete** pepe/WW clipPrep policies blindly — gate by fighter suite / slug, not by bolting zombie exceptions into global sets forever.

### 2.3 Ownership answer (your correction)

| Layer | Owns | Does not own |
|-------|------|--------------|
| **MinionRuntime** | Unit storage, tick, decide, execute move/attack, tags (shock), board counts | Card deck UI, ritual channel VFX, stone props, death zones |
| **SummonSystem** | Ritual/deck **orchestration**: hand → reserve → `runtime.spawn({source:'ritual'})`, tether drain report, manifest URL resolve | Combat unit array / AI |
| **GraveSystem** | Stones, dirt mound, miasma, phoenix schedule, shock field on stones; calls `runtime.spawn({source:'grave'})` | Chase, attack, setLoco, second unit list |

SummonSystem will grow toward **300+ cards** as a **content orchestrator**, not as a second combat host. Putting storage there guarantees a painful extract later. **MinionRuntime owns storage from day one.**

---

## 3. Target architecture

```text
                    FrameSit (fighters, unit snaps, dungeon ref)
                              │
                              ▼
                     MinionRuntime.tick
                     ─ storage: MinionUnit[]
                     ─ decideMinion (pure)
                     ─ execute: path OR beesline + slideMove
                     ─ presentation: CharacterRig / playClip / short holds
                              │
           ┌──────────────────┼──────────────────┐
           ▼                  ▼                  ▼
    SummonSystem         GraveSystem          (later roles)
    ritual handoff       stones / mound /
    deck tether tax      miasma / phoenix
    spawn(source:ritual) spawn(source:grave)
                         applyTag(shock)
```

**Reuse (do not reinvent):**

| Piece | Path |
|-------|------|
| Pure brain | `src/summon/minionBrain.ts` |
| Roles / knobs | `src/summon/minionRoles.ts` |
| Move/hold helpers | `src/summon/minionExecute.ts` (`planMinionChaseStep`, `playMinionLoco`, hold clamps) |
| Damage bus | `src/summon/minionDamageBus.ts` |
| Spatial stagger | `src/summon/minionSpatial.ts`, `minionStagger.ts` |
| Board cap | `src/summon/minionBoard.ts` |
| Manifest URLs | `src/summon/summonManifest.ts` |
| Grid path | `src/world/dungeonPath.ts` — `pathfindWalk`, `advanceWaypointIndex`, `canDirectStep` |
| Slide | `src/world/walkable.ts` — `slideMove`, `sampleFloorHeightSmooth` |
| Wire bus | `src/app/createMatchSystems.ts` |
| Enemy **patterns only** | `src/actor/EnemyLocomotion.ts` — goal key, rising-edge repath, stuck timer — **never** import class / FighterBody / dodge/jump/gait |

---

## 4. Frozen product rules

1. **Presence:** stone (spell) and/or dirt mound stay until mesh ready; zombie **crawls out of mound** (Arise). Card summon uses the **same mound + crawl** language (no invisible pop).  
2. **Dispose:** after successful plant (or hard abort), dispose mound/stone **synchronously** — never “keep until onComplete or leak forever.” Gen-token abort must dispose props if spawn cancelled.  
3. **Holds:** attack brain hold ≤0.55s; arise ≤1.0s (clip may finish visually under loco interrupt).  
4. **One storage host:** MinionRuntime only.  
5. **Path:** minions pathfind with `dungeonPath` primitives; repath on **rising edge** / goal change / stuck timer — **not** every stuck frame (facing thrash).  
6. **Scream:** simple once-per-life mid-band yell if clip exists; short hold (≤0.55); off-by-default on role if noisy, one flag.  
7. **No** full-clip freezes, **no** EnemyLocomotion port, **no** second AI dialect.  
8. **Playtest gate** between major steps.

---

## 5. Dev plan (ordered)

### Phase 0 — Docs + baseline lock

- [ ] Write `docs/ZOMBIE_MASTER.md` (this plan).  
- [ ] Mark `docs/ZOMBIE_SYSTEM_AUDIT.md` stale; keep `ZOMBIE_LEARNINGS.md` as failure log.  
- [ ] Confirm assets sacred: `public/models/fighters/zombie/model.glb` + `anims/*`.

---

### Phase 1 — Pure strip for zombie (asset truth)

**Goal:** strip stops rewriting bind-matched packs.

1. Add a **pure / bind-matched path** to `scripts/strip-originals-to-anims.mjs`:
   - Always: drop mesh, materials, textures, scale tracks.  
   - If `bindMatches(packRest, modelRest)` (zombie does): **keep rotations verbatim**; Hips T: either keep relative bob re-based to model hips Y **or** drop XZ-only with clear flag — **no combat pack-rest remap**.  
   - If bind fails: existing remap stays for pepe/WW (flag in log).  
2. Re-run: `npm run anims:strip -- --model=zombie`.  
3. Diff attack: expect Hips policy documented; no surprise R remap when bind≈.  
4. Optional DEV visualizer: play clips on model with **identity** `prepareClip` to validate.

**Gate:** attack/walk/arise look correct on model with zero runtime undead specials.  
**Do not** add more runtime anchors to “fix” a bad strip.

---

### Phase 2 — MinionRuntime owns units (single host one-shot)

**Goal:** one storage + tick before grave or path complexity piles on.

1. Expand `MinionRuntime` from coordinator → **owner**:
   - `units: MinionUnit[]` with `source: 'ritual' | 'grave'`, rig, hp, cds, animHold, flags, path state.  
   - `spawn(req)`, `despawn`, `clear(gen)`, `tick(dt, world)`, `applyTag(id, tag, payload)`, living counts by owner.  
2. `SummonSystem` becomes thin:
   - Resolve model, board reserve, call `runtime.spawn({ source:'ritual', card, pos, … })`.  
   - Report tether drain; no chase/attack loops.  
3. Move execute into runtime (or pure helpers called only from runtime):
   - Arise, `playMinionLoco`, attack, short holds — **one path**.  
4. Wire `createMatchSystems` damage bus to runtime unit ids only.  
5. Delete dual presentation dialects (`risenMinionCombat` chase/attack **after** grave wired).

**Gate:** ritual card zombie only — mound/crawl → walk → chip — via MinionRuntime. SummonSystem has no unit array.

**File size:** do not grow SummonSystem; grow runtime in focused modules if >~400 LOC (`minionSpawn.ts`, `minionPathChase.ts`).

---

### Phase 3 — Presence: mound + stone + crawl-out (both sources)

**Goal:** shared spawn VFX language; stone/mound not orphaned.

1. Shared `spawnPresence` (or runtime spawn stage):
   - Plant dirt mound at feet (and spell: keep/show gravestone).  
   - Async load rig; **props stay up** during load.  
   - On ready: Arise blend 0, short hold, floor sample + `groundToFloor`.  
   - On plant success: dispose stone + mound.  
   - On abort (gen/clear): dispose props + rig; never leave plate/cloud.  
2. Miasma: TTL + PunchyLoop only if zone still live (existing guard).  
3. Card and spell call the **same** presence helper with `source` only changing stone yes/no and stats.

**Gate:** no stuck plates/clouds; crawl reads for both; feet plant.

---

### Phase 4 — Pathfinding (now, not “later”)

**Goal:** minions navigate real maps without enemy spaghetti or facing strobe.

1. New thin module e.g. `src/summon/minionPathChase.ts` (not `EnemyLocomotion`):
   - `pathfindWalk` / `advanceWaypointIndex` / `canDirectStep` from `dungeonPath`.  
   - Goal key sticky; repath on goal change, period CD, **stuck rising edge** (timer), not every frame.  
   - Yaw from displacement or next waypoint — clamp flip rate if needed.  
   - Fallback beesline + `slideMove` when path null (open ground).  
2. Store per-unit: waypoints, index, goalKey, repathCd, stuckT.  
3. Presentation: `playMinionLoco(moving)` only when `animHold<=0`; never gate on stuck `activeClip === 'Arise'`.  
4. Unit tests: path advances; repath not every frame; beesline fallback.

**Gate:** zombie walks around walls to rival; no left/right strobe; still chips in melee.

**Hard ban:** import `EnemyLocomotion`, jump/dodge/gait, `forceRepath` every stuck frame.

---

### Phase 5 — Grave tags-only + phoenix

**Goal:** spell entry = field system + `runtime.spawn`.

1. `tickStones`: when rise timer done → keep stone until presence completes (Phase 3), then spawn via runtime.  
2. Remove risen list AI from `GraveSystem` (~execute block).  
3. Shock: stone field stays in Grave; living unit → `runtime.applyTag(id, 'shock', stun)` (timer, not latch).  
4. Phoenix: on grave-source death + burn rules → schedule → `runtime.spawn({ source:'grave', phoenix:true })`.  
5. Delete dead `RisenPill` combat paths / `risenMinionCombat` execute if unused.

**Gate:** Q/E death → stone + mound → crawl → path walk → chip; same as card feel.

---

### Phase 6 — Economy / data (source knobs, not code forks)

| Field | ritual | grave |
|-------|--------|--------|
| HP/ATK | card | role floors / grave constants |
| TTL | tether/mana | timed TTL |
| Phoenix | no | yes flag |
| Board | shared cap | shared cap |

Scream: `role.canScream` + once flag; hold ≤0.55; no engage architecture.

**Gate:** both sources share tick; only data differs.

---

### Phase 7 — Cleanup

- [ ] Gut dual-host peer snapshot spaghetti once one list exists.  
- [ ] Remove zombie-only clipPrep quat hacks if Phase 1 pure strip fixed tilt.  
- [ ] Tests: brain, execute holds, path repath, board cap, presence dispose.  
- [ ] Update handoff docs to point at `ZOMBIE_MASTER.md`.

---

## 6. Critical files

| File | Action |
|------|--------|
| `docs/ZOMBIE_MASTER.md` | **Create** (this plan) |
| `scripts/strip-originals-to-anims.mjs` | Pure path when bind≈; stop combat remap on zombie |
| `src/summon/minionRuntime.ts` | Own storage + tick |
| `src/summon/minionPathChase.ts` | **New** — path chase |
| `src/summon/minionExecute.ts` | Holds, loco, chase step (keep boring) |
| `src/summon/minionBrain.ts` | Unchanged pure decide (+ scream flag) |
| `src/summon/minionRoles.ts` | Zombie knobs, canScream simple |
| `src/summon/SummonSystem.ts` | Thin ritual orchestrator |
| `src/field/GraveSystem.ts` | Tags + props only; drop risen AI |
| `src/summon/risenMinionCombat.ts` | Delete or empty after migrate |
| `src/anim/clipPrep.ts` | Minion-minimal; keep pepe policies |
| `src/model/CharacterRig.ts` | Load/play; no zombie one-offs if strip pure |
| `src/app/createMatchSystems.ts` | Wire runtime as board owner |
| `src/world/dungeonPath.ts` | Reuse only |

---

## 7. Failure catalog (do not repeat)

| Failure | Rule |
|---------|------|
| Dual execute stacks | One runtime only |
| Full-clip holds | ≤0.55 attack / ≤1.0 arise |
| Repath every stuck frame | Rising edge + CD |
| Keep stone forever on failed load | Gen + sync dispose on abort |
| Lazy VFX after zone TTL | Attach only if zone live |
| Strip + runtime double remap | Fix strip; runtime thin |
| SummonSystem as unit DB | Runtime owns storage day one |
| Port EnemyLocomotion whole | Patterns only |

---

## 8. Verification

**Automated**

- `npx vitest run` on `minionBrain`, `minionExecute`, `minionPathChase`, `minionBoard`, `dungeonPath`  
- `npx tsc --noEmit`  
- Strip dry-run/log for zombie: `remapMode=none` when bind≈  

**Playtest checklist**

1. Card: mound → crawl Arise → path walk → chip (optional short scream).  
2. Spell: stone + mound stay through load → crawl → same combat.  
3. Abort mid-load (leave match / clear): no stuck plate/mound/cloud.  
4. Shock: freeze then walk again.  
5. Walls: path around, no facing strobe.  
6. Both sources: same mesh/clips/anim code path.

---

## 9. Explicitly out of scope (still)

- Hit-on-frame damage metadata  
- FighterBody per minion  
- Rival ability stack on zombies  
- Growing SummonSystem into a second host “temporarily”  
- Multi-day audits without a phase gate

---

## 10. Execution order (agent checklist)

1. Write `docs/ZOMBIE_MASTER.md` from this plan.  
2. Phase 1 strip pure → re-strip zombie → visual check.  
3. Phase 2 MinionRuntime storage + ritual only.  
4. Phase 3 shared mound/stone presence.  
5. Phase 4 pathchase.  
6. Phase 5 grave tags + phoenix.  
7. Phase 6 data knobs + simple scream.  
8. Phase 7 cleanup + tests.

---

_End master plan. Prefer shipping Phase 2+3 over more architecture essays. Path is in-scope; dual host is not._
