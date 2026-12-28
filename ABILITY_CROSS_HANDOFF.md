# Ability crosses — state of the world (handoff)

**Tests:** `src/field` — **84/84 green**  
**Spec:** `INTERPLAY_SPEC.md` (SSOT)  
**Core layout:** `src/field/interplay/*` + `zoneEcology` / `crowStorm` + systems under `src/field/*`

---

## Architecture (what we have)

```
classAbilities.json → spellTypes.parseSpell → ClassAbilitySystem
  cast: begin/release → spawn by spell.system
  zones/fire/raincloud/grave/void each tick
  detect (pure) → Reaction[] → apply (side effects)
  CrossFieldInterplay: merge player+rival snaps, detect once, dual-apply
```

| Layer | Role |
|--------|------|
| `detect.ts` | Zone pairs + lightning strikes (pure) |
| `apply.ts` | One-shot mutations via `InterplayApplyHost` |
| `balance.ts` / `crossRefresh.ts` | Numbers + rising-edge TTL floor |
| `CrossFieldInterplay` | Cross-owner merge + suction refresh |
| Continuous | Crow flock, void blackbody/waterfall, smoke surface VFX |

**TTL rule (important):** refresh only on **fuse start** (`crossRefreshSec ≈ 5.5s`). No per-frame re-floor (that made multi-cross immortal). Multi-cross allowed; clocks still expire.

**Pair isolation:** zone pairs never emit strike kinds; strikes never emit zone-pair kinds. Guarded by `pairIsolation.test.ts`.

---

## Pair matrix (shipped behavior)

| Pair | Trigger | Effect | Notes |
|------|---------|--------|--------|
| Water+Fire | zone | Boil | Rising-edge TTL |
| Water+Electric | strike | Chain splash | |
| Water+Air | zone | Waterspout | |
| Water+Death | zone | Bog | |
| Water+Void | plant | Pressure seal + waterfall | |
| Fire+Electric | strike | Detonate | |
| Fire+Air | zone | Smoke dome | Opaque FOW, size ~3.9× tornado r |
| Fire+Death | zone | Smolder (+ phoenix on risen death) | |
| Fire+Void | near shaft | Blackbody charge / drain when locked | |
| **Electric+Air** | **strike only** | **Storm derail** | **≠ crow** |
| Electric+Death | strike | Shocked dead | |
| Electric+Void | void end | Discharge | |
| **Air+Death** | **zone only** | **Crow storm** | Flock + chip; no derail |
| Air+Void | near void | Suction gate | Rising-edge TTL |
| Death+Void | near void | Black hole (consume death/stones + ≤15% execute) | Rising-edge TTL |

---

## Visuals shipped this thread

- **Tornado:** cone + rotating helix tubes (`abilityVisuals.makeVortexCone`)
- **Crow:** orbiting low-poly birds on air∩death (`crowFlock.ts`) — not risen pills
- **Smoke:** upright hemisphere (fixed axis bug), opaque, surface smoke peel; size after −25%: mult **3.9** / height **3.3** / minH **6.75**
- **Player in smoke:** screen-space **Sobel silhouette outline** (`RadiantOutline.ts`) — mask → blur → edge → composite after main render (`main.ts`)
- **Shocked dead (Electric+Death):** stones = dark storm cloud at field radius + micro-stun; risen = **surface crackle** on capsule (Ben-approved 2026-07-12) — see below

Outline path: visually approved after several wrong approaches (capsule, full-mesh BackSide, fresnel, inverted hull fill). Later smoothed with low-res mask + separable blur + RT prealloc to cut high-poly jaggies and entry hitch.

### Shocked dead surface crackle → 10K zombie port (DO NOT LOSE THIS LOOK)

**Status:** pill capsule looks fucking amazing (Ben, 2026-07-12). Leave the algorithm; only swap the surface oracle when the real mesh lands.

**Code:** `src/field/shockedDead.ts` — `rebuildBodyNetwork` / `surfaceWalk` / `projectToCapsule` (big banner comment at the surface-crackle section).

**The look (invariants):**
1. Crackle **crawls a shell** — never radial yellow rods out of the torso.
2. **Thin** additive cylinder strokes (~0.01–0.018 radius). Thick = rods again.
3. Short jagged hops, reproject every step; rebuild ~15×/sec so it re-paths.
4. **Tip forks** (1–3) + bridges between nearby tips + occasional torso belt.
5. Soft core only; **no ground field on risen** (cloud/field is gravestone-only).

**10K poly is free.** Crackle never samples verts. Cost is ~100 segs + math.

**When pill → real zombie GLB:**
| Step | What | When to stop |
|------|------|----------------|
| A | Retune `CAP_R` / `CAP_HALF` + local origin to model bounds | Stocky undead, scale ≈ pill |
| B | **Preferred:** 2–4 bone capsules (torso/head/arms), same walk per bone | Skinned + walk cycle |
| C | Bake ~80–150 bind-pose surface pts once; NN walk + same forks/bridges | Need mesh silhouette |
| D | **Avoid** per-frame 10K mesh sample/raycast | Resource trap, not needed |

Keep the graph shape (walks → forks → bridges → belt). Only replace `projectToCapsule` / `randomSurfacePoint` / normals.

---

## Pending / open issues (priority)

### P0 — product / feel

1. **Outline entry cost** — still a possible hitch (extra player mask + 2 blur + edge). Blur/prealloc helped; not fully dead. Next: profile, maybe skip blur on low GPU, or steady low-res always-on RT.
2. **Smoke FOW vs camera** — player outline composites on top; enemy still opacity-dimmed. Confirm both feel fair when *both* inside dome.
3. **Playtest multi-cross TTL** — death+air then fire: confirm smolder/smoke/crow all expire on real clocks (unit tests cover rising-edge; integration is manual).

### P1 — architecture debt

4. **Dual field worlds** — player + rival `ClassAbilitySystem` + merge layer. Works; long-term **one `FieldWorld` + owner tags** deletes partner/skipLocal/half-apply spaghetti.
5. **`FieldZoneSystem` ~708** / **`zoneEcology` ~304** / **`crowStorm` ~128** — ecology extracted off the 1k cliff (2026-07-11 cleanup).
6. **`pressure_seal_setup`** — **deleted** (void plant handles seal inline).
7. **Shared air state** — one tornado can hold crow flock *and* `derailT` if bolt hits during crow. Correct multi-fuse, easy to misread in play.

### P2 — polish / content

8. **Crow flock** — procedural birds OK; still not “crows” if you want mesh/VFX upgrade later.
9. **Balance vs `INTERPLAY_SPEC`** — mostly aligned; smoke size iterated beyond original 1.2–1.5× wording (spec partially updated).
10. **Legacy `elementInteractions`** — gutted to fireball damage + arcane label; keep it that way.
11. **Git** — huge uncommitted tree (not just crosses). Don’t assume crosses are isolated commits.

---

## Hard invariants (don’t break)

| Invariant | Where |
|-----------|--------|
| Crow ≠ storm derail | `detectZonePairs` vs `detectStrike`; `derailT` only in `beginStormDerail` |
| TTL floor only rising edge | No continuous `refreshZoneTtl` in crow/smoke re-detect |
| Smoke dome Y-up | Unrotated group; disc alone rotated |
| Outline is screen-space edge | Not mesh clone / fresnel / hull fill |
| Pair routing tests | `pairIsolation`, `mixerMatrix`, `ttlRisingEdge` |

---

## Key files (next agent)

```
INTERPLAY_SPEC.md
ABILITY_CROSS_HANDOFF.md          # this file
src/field/interplay/{detect,apply,balance,crossRefresh,CrossFieldInterplay,fieldSnap,makeApplyHost,types}.ts
src/field/{ClassAbilitySystem,FieldZoneSystem,zoneEcology,crowStorm,smokeDome,crowFlock,smolderGrave,VoidPortalSystem}.ts
src/vfx/RadiantOutline.ts
src/main.ts                       # outline composite after render
src/match/CombatLoop.ts           # isInsideSmoke → setSmokeOutline
src/field/interplay/*Isolation*.test.ts, ttlRisingEdge.test.ts, crowStorm.test.ts
```

---

## Suggested next session (small)

1. Profile smoke entry + outline for remaining hitch.
2. Optional: `FieldWorld` design spike (don’t mix with polish).
3. Commit **ability/cross slice** alone if possible — working tree is mixed with dungeon/AI/etc.

---

## Bottom line

Cross ecology is playable and pair-isolated; multi-cross TTL is fixed in principle; smoke + outline visuals are in the right family; remaining work is perf/architecture cleanup and playtest confirmation, not greenfield design.

---

*Written for context handoff — 2026-07-11 session.*
