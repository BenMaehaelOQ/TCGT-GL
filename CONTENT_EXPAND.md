# Content expandability

How to add **fighters**, **class spells**, and **relics** without surgery.

---

## Playable fighters

1. Drop assets under `public/models/fighters/<slug>/` (`model.glb` + `anims/*.glb`).  
2. Add a row to `public/data/fighters.json`:

```json
{ "id": "new_slug", "label": "New Slug" }
```

Optional: `modelUrl`, `animFiles` overrides, `omitAnims`.  
3. Boot loads via `loadFighterCatalog()`. Defaults seed pepe/mumu/dark_mage/water_wizard if fetch fails.  
4. `FighterSlug` is a catalog-driven `string` — no TS union edit required.

---

## Class spells

1. Edit `public/data/classAbilities.json`. Each class has a **typed spell**:

| Field | Meaning |
|-------|---------|
| `cast` | `channel` · `hold_charge` · `auto_channel` · `instant` |
| `system` | `water_pool` · `tornado` · `fireball` · `raincloud` · `grave` · `void_portal` |
| `propUrl` | Optional ability mesh; defaults in `spellTypes.DEFAULT_SPELL_PROPS` |
| payload | Radius, duration, damage fields per system |

2. Façade dispatches on `cast` / `system` — **not** `if (cls === 'fire')`.  
3. New **behavior family** → new `SpellSystemId` + system method + table entry.  
4. New **variant** of existing family → JSON only (numbers + propUrl).

Parse lives in `src/field/spellTypes.ts` + `AbilityCatalog.loadClassAbilities`.

### Rival bolts

Optional per-class `rivalBolt` in the same JSON:

```json
"rivalBolt": {
  "label": "Rival Fire Bolt",
  "color": 16737762,
  "speed": 12,
  "damage": 4.2,
  "life": 2.4,
  "radius": 0.22
}
```

Defaults live in `src/field/rivalBolt.ts` if omitted. Enemy AI reads `rivalBoltForClass(cls)` — no parallel switch.

---

## Relics (gear)

1. Add a row to `public/data/gear.json`:

```json
{
  "id": "new_relic",
  "name": "New Relic",
  "bonusText": "…",
  "mods": { "poolDurationMult": 1.2, "customMult": 1.1 },
  "unlocks": ["optional_unlock_id"]
}
```

2. Known mult keys: `ritualRadiusMult`, `poolDurationMult`, `tornadoRadiusMult`.  
   Extra keys work via `mods().getMult('customMult')` — wire consumers when needed.  
3. Registered unlocks: `src/combat/gearUnlocks.ts` (`GEAR_UNLOCK.ARCANE_IGNITION`, …).  
   Ecology checks `hasUnlock(GEAR_UNLOCK.…)` — register new ids there.  
4. Optional `modelUrl` attaches a shoulder prop via `GearVisual` on player/rival roots when equipped.

```json
"modelUrl": "/models/abilities/fire_core_orb.glb"
```

Legacy top-level `ritualRadiusMult` / `unlockInteraction` still parse.

---

## Related modules

| Area | Path |
|------|------|
| Spell types / props | `src/field/spellTypes.ts` |
| Catalog load | `src/field/AbilityCatalog.ts` |
| Dispatch façade | `src/field/ClassAbilitySystem.ts` |
| XZ chase (AI / cloud / void / summons / wisps) | `src/util/chaseXZ.ts` |
| Summon combat policy | `src/summon/summonPolicy.ts` |
| Fighters | `src/model/fighterRegistry.ts` · `public/data/fighters.json` |
| Gear | `src/combat/GearLoadout.ts` · `gearUnlocks.ts` · `public/data/gear.json` |
