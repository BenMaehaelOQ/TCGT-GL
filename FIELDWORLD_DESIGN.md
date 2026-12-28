# FieldWorld Design Spike (ARCH-017)

**Status:** implemented ARCH-018 (v0.11.20) — orchestration + kill list landed; full single-store absorb optional follow-up  
**Depends:** Phase 1–2 done (DamageService, caster/foe callbacks, voidProximity SSOT, void/shock splits, zonePresenceTick)  
**Implements:** ARCH-018  
**Plan rev context:** ARCH-017 ports + kill list so FieldWorld does **not** freeze the god-port

---

## 1. Problem (what dual CAS actually is today)

A match owns **two** full `ClassAbilitySystem` instances:

| Instance | Wired as | Callbacks |
|----------|----------|-----------|
| `abilities` | player caster | `buildCasterCallbacks({ side: 'player' })` |
| `rivalAbilities` | rival caster | `buildCasterCallbacks({ side: 'enemy' })` |

Each CAS owns its own:

- `FieldZoneSystem` (zones + wisps + ecology tick)
- `FireballSystem` / `RaincloudSystem` / `GraveSystem` / `VoidPortalSystem`
- `AbilityRuntime` + loadout/channel
- Partner pointer + `skipLocalInterplay` + foreign* wire hooks

Cross-owner ecology is stitched by:

1. **`CrossFieldInterplay`** — partner each other, own merged zone-pair detect, dual `applyReaction`, continuous void refresh on **both** systems from merged zones  
2. **`partner` / `mergePartnerIntoSnap`** — strike detect (raincloud bolts) merges partner terrain into local snap, then **both** `applyReactions`  
3. **`foreignZones` / `foreignDeath` / `wireForeignWalls`** — void plant, blackbody, grave phoenix/smolder, fireball walls, crow fuse all query “the other CAS”  
4. **CombatLoop** — unions walls / smoke / air lift / slow from **both** systems every frame  

This works. It is also the spaghetti ARCH-018 exists to delete.

### Pain inventory (concrete symbols)

| Symbol / path | Role today | Why it dies |
|---------------|------------|-------------|
| `partner` on CAS | Cross wiring | World has one list; no “other me” |
| `setInterplayPartner` | Symmetric wire | — |
| `setSkipLocalInterplay` | Cross steals pair detect | One detect owner always |
| `skipLocalInterplay` | Local pair suppress | — |
| `mergePartnerIntoSnap` | Strike dual-snap | One world snap |
| `mergeFieldSnaps` (as dual-CAS merge) | Cross detect input | Becomes identity / single builder |
| `foreignZones` / `wireForeignZones` | Partner zone query | World list filtered by kind/pos |
| `foreignDeath` / `setForeignDeath` | Crow fuse partner death | Same — death zones are just zones with owner |
| `wireForeignWalls` | Fireball vs partner walls | Union walls from world |
| Dual `applyReaction` / `partner?.applyReactions` | Each host only knows own ids | One apply host sees all ids |
| Dual `abilities.update` + `rivalAbilities.update` | Two full sim ticks | One field tick; two cast dispatchers |

---

## 2. Target shape

```
CombatLoop (ordered phases — stays)
  └─ field phase
        FieldWorld.tick(dt)
          ├─ systems: zones, fireballs, clouds, graves, voids  (one each)
          ├─ buildWorldSnap()           // zones + risen + voids + foe frames
          ├─ detectZonePairs(snap)      // once
          ├─ detectStrike(...)          // on electric events
          ├─ applyReactions(host, …)    // once; host owns all ids
          └─ refreshContinuousVoid…    // voidProximity (ARCH-004) on all shafts

  cast dispatch (not FieldWorld)
        AbilityCaster × 2  (player + rival)
          loadout / channel / begin / release
          spawn into FieldWorld with owner tag
```

**One world. Two casters. Zero partners.**

```
src/field/
  FieldWorld.ts              # lists + tick + snap + detect/apply orchestration
  FieldZoneSystem.ts         # (evolve) stores zones with owner; no foreign*
  GraveSystem.ts             # risen/stones with owner
  VoidPortalSystem.ts        # shafts with owner (or multi-shaft list)
  FireballSystem.ts / RaincloudSystem.ts
  interplay/                 # keep; pure detect/apply stay pure
  …

src/ability/
  AbilityCaster.ts           # rename/split of ClassAbilitySystem: loadout+cast only
  AbilityCatalog / Loadout / Runtime / spellTypes / abilityTypes
  ClassAbilitySystem.ts      # thin façade → AbilityCaster during migration, then delete dual
```

Naming: **`FieldWorld`** is the sim owner. **`AbilityCaster`** (or kept name `ClassAbilitySystem` thinned) is cast dispatch only.

---

## 3. Entity model — lists + `owner`

### 3.1 Owner id

```ts
/** Who planted this field entity. Not CombatantId confusion: this is caster identity. */
export type FieldOwner = 'player' | 'rival';
```

Map to combat damage via caster callbacks / DamageService (already side-keyed). Owner is for **geometry ownership and apply routing**, not for inventing a third side.

### 3.2 Unified lists (SSOT)

| List | Element | Required fields |
|------|---------|-----------------|
| `zones` | `ActiveZone` | existing + **`owner: FieldOwner`** |
| `risen` | `RisenPill` | existing + **`owner`** |
| `voids` | `ActiveVoid` (or portal snap) | existing + **`owner`** (multi-shaft first-class) |
| `fireballs` / `clouds` / gravestones | same pattern | **`owner`** |

**Id space:** globally unique within the world (one counter on FieldWorld). Today each CAS has private counters — merge would collide; 018 must use one allocator.

### 3.3 Snap

`FieldSnap` stays the detect input. Builders become:

```ts
FieldWorld.buildSnap(opts?: { foeFrom: FieldOwner }): FieldSnap
```

- **Zone pairs:** full union geometry; foe frame optional / unused (already “ignore foe frame” for pairs in Cross).  
- **Strikes / lifecycle:** foe frame is the **target of the striking caster** (from that caster’s callbacks), not a merge of two foe frames.  
- `voidShafts: VoidSnap[]` is the real list; singular `voidShaft` is deprecated alias (max one for legacy tests → migrate tests to array).

`mergePartnerIntoSnap` / dual `mergeFieldSnaps` for two CAS **die**. Optional pure `concatSnaps` only if tests need fixture composition — not production dual-world glue.

### 3.4 Continuous void (ARCH-004 stays)

Geometry helpers in `voidProximity` remain SSOT. FieldWorld:

1. Builds union zone snaps once  
2. For **each** active void shaft, calls suction/BH refresh with that shaft’s geom + union zones  

No Cross private math. No per-CAS “partner zones” wire.

---

## 4. One detect / one apply

### 4.1 Detect

| Event | Today | FieldWorld |
|-------|-------|------------|
| Zone pairs | Cross (duel) **or** local CAS (solo) via skipLocal | **Always** FieldWorld once per tick |
| Strike (bolt) | Local CAS merges partner, dual apply | FieldWorld `onStrike(strike, castingOwner)` → detect once → apply once |
| Continuous crow | Per-CAS `setForeignDeath` + tickCrowStorm | World death zones in one list; crow fuse sees all death without foreign* |
| Continuous suction/BH | Cross merged zones **or** solo local | World voidProximity on each shaft |

### 4.2 Apply host

Today `makeApplyHost` binds **one** CAS’s zones/grave/void + **that** CAS’s `AbilityCallbacks`. Dual apply works because each host returns false for foreign ids.

FieldWorld host:

```ts
interface WorldApplyHost extends InterplayApplyHost {
  // getZone/getRisen/getVoid resolve global ids
  // Damage / stun / knock route through the *relevant caster’s* ports
}
```

**Damage routing rule (decided):**

- Reactions that chip **foe of the fuse** use the **owner of the damaging zone** as caster context when unambiguous (e.g. fire patch DPS → owner’s foe).  
- Symmetric fuses (bog, steam, smoke): use **world-neutral** effects (mutate zones only) or the **primary zone’s owner** as toast/damage context.  
- Lifecycle (cursed execute, phoenix): keep current detect tags; damage goes through `DamageService` with source tags, not through “partner half-apply.”

**Do not** reintroduce invert soup inside FieldWorld. Prefer:

```ts
world.portFor(owner: FieldOwner): { cbs: AbilityCallbacks; body: BodyMotionPorts }
```

Apply host closes over `portFor` when a reaction needs a caster-facing effect.

### 4.3 VFX

`InterplayVfx` mounts on FieldWorld (one bus). CrossFieldInterplay class **deleted** after migration; its `tick`/`dispatch`/`resolvePos` collapse into FieldWorld.

---

## 5. Ports after dual CAS dies

### 5.1 DamageService (already done — ARCH-007)

Lives in `combat/`. FieldWorld **never** mutates HP pools. Paths:

- `AbilityCallbacks.onDamageFoeHp` / `onDamageCasterHp` / `onExecuteFoe` → already DamageService via `buildCasterCallbacks`  
- Future field DoT ticks that need a side: call through `portFor(owner).cbs` or a thin `FieldDamagePort` that only wraps DamageService + side  

**Forbidden in 018:** `combatant.damageHp` from field code.

### 5.2 Body motion ports (ARCH-012 / 021)

Already factored as `BodyMotionPorts` in `buildCasterCallbacks`:

- lock / fling / knock / place  

FieldWorld does not own bodies. Caster map holds:

```ts
casters: {
  player: { loadout, cbs, body, castAim, … },
  rival:  { loadout, cbs, body, castAim, … },
}
```

Stun stays body-lock (no parallel stun API).

### 5.3 AbilityCallbacks freeze (ARCH-020 — still law)

FieldWorld **must not** grow the god-port. Split homes:

| Concern | Home |
|---------|------|
| HP / mana drain / execute | DamageService (+ mana on Combatant via existing cbs) |
| Motion | BodyMotionPorts / FighterBody |
| Queries (pos, mana, curse, burn) | read surface on cbs **or** match query bag — no new optional cbs without home |
| Toast | presentation port (existing `toast`) |

If apply needs a new effect in 018, add it to the correct port — not a drive-by `AbilityCallbacks` field.

### 5.4 Caster callback map (target)

```ts
// Conceptual — names flexible in 018
interface FieldCasterPorts {
  owner: FieldOwner;
  cbs: AbilityCallbacks;       // caster/foe relative to this owner
  body: BodyMotionPorts;
  loadout: AbilityLoadout;     // or AbilityCaster
  begin/release/updateChannel  // cast dispatch only
}

class FieldWorld {
  private casters: Record<FieldOwner, FieldCasterPorts>;
  // … lists …
  portFor(o: FieldOwner): FieldCasterPorts;
}
```

**Wiring today (createMatchSystems + MatchRival):** two CAS + Cross.  
**Wiring after 018:** one FieldWorld; two AbilityCasters registered with owner; CombatLoop calls `fieldWorld.tick` + each caster’s channel tick (or FieldWorld ticks channels if we keep channel clock next to cast — prefer caster owns channel).

---

## 6. What ClassAbilitySystem becomes

| Responsibility | Today | After 018 |
|----------------|-------|-----------|
| Loadout Q/E + CD + channel | CAS | **AbilityCaster** |
| begin / release / spell dispatch | CAS | **AbilityCaster** → spawns into world with `owner` |
| Zone/fireball/grave/void sim | CAS owns systems | **FieldWorld** owns systems |
| Interplay detect/apply | CAS local + Cross dual | **FieldWorld** only |
| Partner / foreign / skipLocal | CAS | **Deleted** |
| buildFieldSnap | CAS | FieldWorld |
| playerSlowMult / smoke / walls queries | Union of two CAS in CombatLoop | FieldWorld query API once |

CAS file may remain as a **deprecated façade** for one release that delegates to AbilityCaster + FieldWorld registration — but dual instances must not both own zone lists.

---

## 7. Migration plan (ARCH-018 implementation order)

Do **not** big-bang delete dual CAS in one untestable step. Suggested slices:

### Slice A — Id + owner on entities (behavior-neutral)

1. Add `owner` to zones/risen/void at spawn (from which CAS planted).  
2. Single global id allocator injectable or on a shared `FieldIdGen` used by both CAS.  
3. Tests: ids unique across both systems in duel.

### Slice B — World snap + single detect (keep dual apply temporarily)

1. Introduce `FieldWorld` that **references** both CAS systems (or both zone lists).  
2. Move CrossFieldInterplay.tick body into FieldWorld; delete skipLocal toggle (world always detects).  
3. Apply still dual until host is global.

### Slice C — Single apply host

1. World `makeApplyHost` resolves all ids.  
2. Delete dual `applyReaction` loop and `partner?.applyReactions` on strikes.  
3. pairIsolation + apply + ttlRisingEdge + mixerMatrix green.

### Slice D — Absorb systems

1. One FieldZoneSystem / Grave / Void / Fireball / Cloud.  
2. AbilityCaster only dispatches spawn with owner.  
3. Delete partner, foreign*, mergePartner, CrossFieldInterplay class, second zone list.

### Slice E — CombatLoop + reset cleanup

1. CombatLoop queries FieldWorld only for walls/smoke/air/slow.  
2. MatchReset clears one world.  
3. Grep DoD.

**Out of 018:** VFX feel retunes, balance numbers, new crosses, AbilityCallbacks growth, outline/smoke FOW polish.

---

## 8. Explicit kill list (018 DoD grep targets)

Delete (production code + tests that only exist to support them):

| Kill | Notes |
|------|--------|
| `partner` field / `setInterplayPartner` | |
| `setSkipLocalInterplay` / `skipLocalInterplay` | |
| `mergePartnerIntoSnap` | |
| Dual-CAS use of `mergeFieldSnaps` | keep pure merge only if test fixtures need it under a neutral name |
| `foreignZones` / `wireForeignZones` / `this.foreignZones` | void + grave |
| `foreignDeath` / `setForeignDeath` / `foreignDeathNearAir` as partner path | crow may keep pure helper taking **all** death snaps |
| `wireForeignWalls` | |
| `CrossFieldInterplay` class | logic inlined to FieldWorld |
| Dual `applyReactions` on partner | |
| `partner.` on field systems | ARCH-018 plan DoD |

**Keep (rename OK):**

- `voidProximity` helpers  
- `detect` / `apply` / `balance` / `crossRefresh` pure modules  
- `DamageService`, `buildCasterCallbacks`, `BodyMotionPorts`  
- pairIsolation / mixerMatrix / ttlRisingEdge tests (adapt fixtures to one world)

---

## 9. Solo vs duel

| Mode | Today | FieldWorld |
|------|-------|------------|
| Solo (no rival CAS / no cbs on rival) | skipLocal false; local detect | One owner registered; world still single detect |
| Duel | Cross + skipLocal true | Two casters registered; same tick path |

No special-case “if partner then …”. Registration list length is 1 or 2.

---

## 10. Test + playtest bar for 018

### Automated (must stay green)

- `pairIsolation`, `mixerMatrix`, `ttlRisingEdge`, `detect`, `apply`, `voidProximity`, `crossRefresh`, `crowStorm` (foreignDeath → multi-owner death list), `zonePresenceTick`  
- `DamageService`, `buildCasterCallbacks`  
- `importBoundaries` (field still no app/ui)  
- New: FieldWorld unit tests — single detect call count; owner tags on plant; no dual apply for same reaction key

### Grep DoD

```
setSkipLocalInterplay
setInterplayPartner
mergePartnerIntoSnap
wireForeignZones
setForeignDeath
wireForeignWalls
partner\.
```

(allow comments in this design doc / CHANGELOG only)

### Manual smoke

- All 6 classes cast Q/E each side  
- Major crosses: steam, bog, smoke, crow, derail, smolder, blackbody, waterfall seal, shocked dead  
- Solo enter (no rival) still arms local suction/BH  
- Soft reset / return to char select: no ghost zones or double VFX bus

---

## 11. Risks & non-goals

| Risk | Mitigation |
|------|------------|
| Id collision during dual-list merge | Slice A first |
| Double damage during dual→single apply | Reaction key dedupe already in Cross; keep in world dispatch |
| Toast spam / dual rising-edge | zoneEcology already guards; re-verify on single host |
| Callback invert regression | Never map player/enemy inside field; only portFor(owner) |
| Scope creep into VFX feel | Explicit out |
| Growing AbilityCallbacks | ARCH-020 freeze — reject |

**Non-goals for 018:** new elements, balance retunes, merging CombatLoop phases, moving DamageService into field, React/UI, package move beyond what’s needed for FieldWorld file placement.

---

## 12. Decision record (locked for 018)

1. **One FieldWorld** owns all zone/void/risen lists with **`owner: FieldOwner`**.  
2. **One detect + one apply** per tick (and per strike event).  
3. **AbilityCaster × N** for loadout/cast only; N ∈ {1,2}.  
4. **DamageService + BodyMotionPorts** stay outside field; reached via per-owner ports.  
5. **AbilityCallbacks does not grow** without a sink/port home.  
6. **Kill list §8** is merge-blocking.  
7. **voidProximity** remains continuous geometry SSOT (ARCH-004).  
8. **No VFX feel work** in the implementation PR.

---

## 13. Open questions (resolve in 018 PR description, not blockers)

1. **Multi-void:** both casters plant shafts — already partially supported via `voidShafts[]`; confirm plant rules (one per owner? replace?).  
2. **Summon ownership:** summons stay on shared SummonSystem; chain conductors already list foe+summons+risen — confirm no partner summon split.  
3. **Naming:** keep `ClassAbilitySystem` as cast façade vs hard rename to `AbilityCaster` in same PR (prefer rename if grep churn is already high).  
4. **File size:** FieldWorld orchestration must stay &lt;500 LOC — push plant/tick into existing systems.

---

## 14. Acceptance of this spike (ARCH-017 DoD)

- [x] Spec: lists + owner, one detect/apply  
- [x] DamageService + body ports placement after dual CAS  
- [x] Caster callback map  
- [x] Migration slices A–E  
- [x] Explicit kill list  
- [x] No production code in 017  

**Next:** ARCH-018 implements §7–§10 against this doc.
