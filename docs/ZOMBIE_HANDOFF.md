# Zombie / Minion Handoff — New Context Window

> **Superseded by `docs/ZOMBIE_MASTER.md`** (single host = MinionRuntime, pure strip, path, mound crawl).  
> Keep this file only as historical dual-host notes.

**Date:** 2026-07-12 (status corrected 2026-07-13 for v0.12.18+)  
**Branch / HEAD:** see git; combat architecture is **single-host MinionRuntime** as of **v0.12.18**  
**Audience:** Fresh agent / engineer. Do **not** re-run the failed thrash policies (§5).

---

## 1. One-paragraph status

Zombie **assets** (model + pure anims) are good. A dual-host thrash era (path BFS every frame, full-clip holds, stone-until-mesh) got **hard-reset** (`c0ef55f`), then **v0.12.18 re-landed** `MinionRuntime` as sole combat storage with façades + path chase + presence — without those thrash policies. Live code: **single host** (`MinionRuntime`; `SummonSystem` / `GraveSystem` orchestrate tags only). Prefer `docs/ZOMBIE_MASTER.md` + `PORT_PLAN.md` §14 for current truth; this file is mostly the failure catalog.

---

## 2. Product surface (two entry paths)

| Path | Player action | Code entry | Host (current) |
|------|---------------|------------|----------------|
| **Ritual / deck** | Hand 1–3 zombie card | `ritualHandoff` → `SummonSystem.manifest` | `SummonSystem` |
| **Grave / death class** | Q/E death spell | stones → `spawnRisenAsync` → GLB or pill | `GraveSystem` + `risenMinionCombat` |
| **Phoenix** | Burn-death of risen | `pendingPhoenix` → re-`spawnRisenPill` | `GraveSystem` |

Both should **look/feel like the same species** (same mesh + role). They do **not** currently share one combat host (see §4).

---

## 3. Assets (sacred — do not delete)

```
public/models/fighters/zombie/model.glb          # ~7.7MB fidelity mesh (Character_output)
public/models/fighters/zombie/anims/
  arise.glb attack.glb dead.glb electrocution.glb idle.glb scream.glb walk.glb
  # stripped pure tracks (~40–80KB each after strip; fat originals in cache)
public/data/summonModels.json                    # zombie + aliases risen/undead
```

| Clip | Authored length (approx) | Notes |
|------|--------------------------|--------|
| Arise | ~1.87s | Spawn stand-up |
| Attack | ~2.83s | Do **not** hold brain for full duration |
| Walk / Idle | ~4s loop | Loco |
| ZombieScream | ~2.83s | Optional later; off until walk/hit good |
| Electrocution | ~4.7s | Shock hit-react |
| Dead | ~3s | Death |

**Strip pipeline (keep):**
```bash
npm run anims:strip -- --model=zombie
# flexible: any slug, auto-discover originals/*.glb
# scripts/strip-originals-to-anims.mjs
# originals: scripts/.meshy-per-model/zombie/originals/ (gitignored, fat)
```

**Mesh policy:** Never remesh/simplify `model.glb`. Never ship `model_rig.glb` as runtime. See `scripts/install-character-model.mjs`, `meshy-zombie-ship-suite.mjs`.

**Hips / floor:** Undead one-shots re-anchor in `src/anim/clipPrep.ts` (`UNDEAD_REANCHOR`: Arise/Dead/ZombieScream/Electrocution). Walk/Attack use REST_PIN. If feet still float, check bind vs strip plant — not more brain.

---

## 4. Architecture: plan vs current vs failed experiment

### Plan (MINION_RUNTIME_PLAN.md) — still the *north star*, not the *done* claim

```
decideMinion(sit) → MinionIntent   # pure, tested
role table (zombie/swarm/…)        # data, not if-chains
MinionRuntime                      # scale coordinator (spatial/stagger) — NOT full storage owner today
SummonSystem                       # ritual manifest + tether
GraveSystem                        # stones / shock / phoenix TAGS only — no IQ (target end state)
```

**Preferred end state (plan):** one combat storage owner; grave spawns with `source: 'grave'`; deck with `source: 'ritual'`; field tags call applyTag.

**Plan non-goals:** rival ability stack, pathfind per minion, FighterBody per unit.

### Current (v0.12.18+ — single host re-land)

```
MinionRuntime         # sole MinionUnit[] storage; tick, decide, path, tags
SummonSystem          # ritual façade → runtime.spawnRitual + tether report
GraveSystem           # stones / phoenix / shock field tags → runtime.spawnGrave
createMatchSystems    # wireMinionBoard (damage bus + caps on runtime)
minionPathChase       # shared path-aware chase
minionPresence        # shared mound/stone plant
```

~777 LOC GraveSystem (tags-heavy), ~158 LOC SummonSystem façade, ~1.3k MinionRuntime.

### Failed experiment (do not revive wholesale)

Commits roughly `bb88d0f` … `032507f` / path commits: one-host `manifestGraveZombie`, `minionPath` BFS, full-clip holds, stone-until-mesh, staged load, invuln floors, enemy-aim port. **Product outcome:** slower freezes, facing thrash, stuck plates/clouds, worse than beesline. **Nuked.**

---

## 5. Failure catalog (must not repeat)

| Failure | Symptom | Rule |
|---------|---------|------|
| Full-clip animHold | Unit frozen 2–3s per attack/scream | Hold ≤0.55 attack, ≤1.0 arise until impact frames exist |
| pathfindWalk + repath every stuck frame | Left/right facing strobe ~frame rate | No BFS until beesline proven; repath rising-edge only if ever |
| Port EnemyLocomotion patterns without body | Dumber than beesline | Share `dungeonPath` primitives only if needed; never import EnemyLocomotion |
| Keep stone until mesh + onComplete dispose | **Stuck grave plate** | Dispose stone **before** async load |
| Lazy PunchyLoop attach after zone TTL | **Stuck miasma cloud** | Attach only if `zones.getZone(id)` still live + mesh parented |
| Audits as shipping | Docs green, product red | One vertical slice + playtest per PR |
| “Shared brain” = import decideMinion only | Two execute stacks still diverge | Unify storage/execute only when presence pipeline works |

---

## 6. What still works / keep

| Item | Path / note |
|------|-------------|
| Zombie mesh + stripped anims | `public/models/fighters/zombie/` |
| Anim strip CLI | `npm run anims:strip` |
| Shock as **timer** (not latch) | Brain `flags.shocked` + countdown — was permanent hold once |
| Damage bus + board cap wiring | `createMatchSystems.wireMinionBoard` |
| Pure `decideMinion` + tests | `src/summon/minionBrain.ts` |
| Role slug map zombie/risen/undead | `minionRoles.ts` |
| No mid-match Shift+digit model swap | `GameplayInputRouter` — Shift is sprint |
| PunchyLoop zone-alive guard | `GraveSystem.spawn` death miasma |
| Undead hips re-anchor | `clipPrep.ts` UNDEAD_REANCHOR |
| Learnings | this file + `docs/ZOMBIE_LEARNINGS.md` |

---

## 7. Key files map

| File | Role now |
|------|----------|
| `src/summon/SummonSystem.ts` | Deck ritual summons |
| `src/field/GraveSystem.ts` | Stones, miasma, risen AI, phoenix, shock dress |
| `src/summon/risenMinionCombat.ts` | Risen chase/attack execute |
| `src/summon/minionBrain.ts` | Pure sit → intent |
| `src/summon/minionRoles.ts` | Zombie role knobs |
| `src/summon/minionRuntime.ts` | Spatial/stagger/decide helper |
| `src/summon/summonManifest.ts` | GLB + anim URLs |
| `src/anim/clipPrep.ts` | Hips policy for clips |
| `src/model/CharacterRig.ts` | Load/play clips |
| `src/world/dungeonPath.ts` | Grid path (rival uses heavily; minions should not until proven) |
| `src/app/createMatchSystems.ts` | Wire bus + board peers |
| `docs/ZOMBIE_LEARNINGS.md` | Failure log |
| `MINION_RUNTIME_PLAN.md` | Original scale architecture (status claims outdated) |
| `ZOMBIE_SYSTEM_AUDIT.md` | **Stale** — describes one-host era; prefer this handoff |

---

## 8. Restart plan (ordered — do not skip)

### Slice A — Presence (required first)

1. Ritual zombie: load → **Arise at t=0, blend 0** (no Idle plant) → feet on floor (`groundToFloor` + floor sample).  
2. Short arise hold (≤1.0s).  
3. Grave: dispose stone **before** `spawnRisenAsync`; miasma TTL + loop only if zone live.  
4. Playtest: no stuck plate/cloud; feet plant.

### Slice B — Combat feel (no path)

5. Beesline + `slideMove` only.  
6. Attack hold ≤0.55s; damage on intent OK.  
7. Shock: freeze brain + facing; timer countdown; no path code.  
8. HP/ATK: deck art is weak (e.g. HP 3 / ATK 1) — floor in role only after loco feels alive.  
9. Playtest: rise → walk → chip; not one-shot-only corpses.

### Slice C — One host (only if A+B good)

10. Grave rise calls into **one** storage owner (SummonSystem or MinionRuntime storage) with `source: 'grave'`.  
11. Grave keeps stones/phoenix/shock-on-stone **only**.  
12. Delete risen AI tick fork.  
13. Dispose rules synchronous / gen-safe — never rely on orphaned callbacks for mesh lifetime.

### Slice D — Path (optional, last)

14. Only if beesline fails in real maps.  
15. Reuse `dungeonPath.pathfindWalk` + `advanceWaypointIndex`; mirror **patterns** from `EnemyLocomotion.resolveAim` (goal key, canDirectStep, rising-edge repath) — **not** jump/dodge/gait/FighterBody.  
16. Sticky lookahead hysteresis; never forceRepath every stuck frame.

### Explicitly out of scope until A–B ship

- Full-clip holds “for author fidelity”  
- Scream as engage gate  
- Hit-on-frame damage (needs per-clip impact metadata)  
- Splitting SummonSystem “because >1k LOC” without a deck-expansion seam  
- Another multi-day audit without a playable slice  

---

## 9. Git landmarks

| Commit | Meaning |
|--------|---------|
| `c0ef55f` | **Current combat baseline** — restore dual host; keep assets |
| `3e2d8fd` | Pre-unification: shock timer fix + fire body VFX + audit |
| `c064f90` | Good: pure anim strip (~52MB → ~392KB) |
| `449a99d` | Good: remove mid-match model swap |
| `bb88d0f`…path commits | **Failed experiment** — one host / path / thrash |

---

## 10. Prompt seed for next agent

```text
Repo: Card-Summoner, branch test/high-roi-guards-and-suite-cleanup, HEAD ~c0ef55f.

Read docs/ZOMBIE_HANDOFF.md and docs/ZOMBIE_LEARNINGS.md first.
MINION_RUNTIME_PLAN.md is the long-term architecture; ZOMBIE_SYSTEM_AUDIT.md is stale (one-host era).

Current: dual-host (SummonSystem deck + GraveSystem risen). Assets good at
public/models/fighters/zombie/. Do NOT reintroduce minionPath BFS, full-clip holds,
or stone-until-mesh async dispose.

Your job: Slice A then B only — rise → floor plant → beesline walk → short attack chip.
Playtest before any one-host merge or pathfinding.
```

---

## 11. Success criteria (accept PR)

- [ ] Death cast: stone gone after rise; miasma expires; no orphan cloud  
- [ ] Zombie feet on floor during Arise/walk  
- [ ] Ritual and grave use same mesh/clips  
- [ ] Closes gap and chips without multi-second freezes  
- [ ] Shock freezes then **releases** (walks again)  
- [ ] No left/right facing strobe  
- [ ] No new dual AI stack; if one host, grave is tags-only  

---

_End handoff. Prefer shipping Slice A over rewriting this doc._
