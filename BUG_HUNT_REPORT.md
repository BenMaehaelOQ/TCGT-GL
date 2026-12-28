# Bug hunt report — focus: recent changes (v0.4.x → v0.5.0)

**Date:** 2026-07-11  
**Scope:** Whole repo; emphasis on pool wall, channel mana, combat spend, gear visual, ability façade, event-native AI.  
**Status:** **All listed bugs fixed** (B1–B9).

---

## Fixed

### B1 — Cast costs reduced by melee ward
- **File:** `Combatant.tryDrainMana`
- **Fix:** Exact spend; ward only on combat `drainMana`.

### B2 — Channel cleared before mana check on release
- **File:** `ClassAbilitySystem.release`
- **Fix:** Spend first; clear channel only after successful spend.

### B3 — Pool wall sim vs mesh desync
- **File:** `CombatLoop` + `syncRoot` on player/enemy
- **Fix:** Re-sync root after wall push.

### B4 — Zone slow applied after movement
- **File:** `PlayerController.setExternalMoveMult` + `CombatLoop.tickLive`
- **Fix:** Zone × status mult set **before** `player.update`; applied in walk speed. Post-move velocity multiply removed.

### B5 — Fireball wall patch inside bowl
- **File:** `FireballSystem` + `poolWall.projectOntoOuterRim` / `firstBlockingPoolWall`
- **Fix:** Impact projected onto outer rim before patch spawn.

### B6 — Electric auto-release with null callbacks
- **File:** `ClassAbilitySystem.update`
- **Fix:** No `cbs` → `clearChannel()` (no stuck charge).

### B7 — `heldSlot` cleared before failed release
- **File:** `PlayerCastController.tryReleaseAbility`
- **Fix:** Clear held/anim only on success (or if channel already gone); keep hold on mana fail.

### B8 — Enemy bolts need pool walls
- **File:** `CombatLoop` (ordering comment)
- **Fix:** Confirmed `setPoolWalls` runs before AI / stun projectile ticks every live frame.

### B9 — Shared DEFAULT gear unlocks Set
- **File:** `AbilityRuntime`
- **Fix:** `identityGearMods()` factory — fresh Set per instance.

---

## Tests

- `Combatant` ward vs tryDrainMana  
- `poolWall` rim / projectOntoOuterRim  
- Full suite green after pass  

---

_Canonical path: `BUG_HUNT_REPORT.md` at repo root._
