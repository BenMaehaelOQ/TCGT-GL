import { describe, expect, it } from 'vitest';
import {
  GearLoadout,
  emptyGearEquip,
  type GearItem,
} from './GearLoadout';
import { GEAR_UNLOCK } from './gearUnlocks';

const FIXTURE: GearItem[] = [
  {
    id: 'anchor_boots',
    name: 'Anchor Boots',
    slot: 'shoes',
    bonusText: 'Ritual radius +15%',
    mods: { ritualRadiusMult: 1.15 },
  },
  {
    id: 'legacy_boots',
    name: 'Legacy Boots',
    slot: 'shoes',
    bonusText: 'legacy field',
    ritualRadiusMult: 1.2,
  },
  {
    id: 'rune_tablet',
    name: 'Rune Tablet',
    slot: 'head',
    bonusText: 'Unlocks Arcane+Fire',
    unlocks: [GEAR_UNLOCK.ARCANE_IGNITION],
  },
  {
    id: 'storm_loom',
    name: 'Storm Loom',
    slot: 'torso',
    bonusText: 'Tornado +25%',
    mods: { tornadoRadiusMult: 1.25 },
  },
];

describe('GearLoadout', () => {
  it('starts bare with identity mods', () => {
    const g = new GearLoadout();
    g.loadItems(FIXTURE);
    expect(g.active).toBeNull();
    expect(g.mods().ritualRadiusMult).toBe(1);
    expect(g.mods().unlocks.size).toBe(0);
    expect(g.mods().hasUnlock(GEAR_UNLOCK.ARCANE_IGNITION)).toBe(false);
  });

  it('equips by id into item slot, mods bag, legacy fields, and bare', () => {
    const g = new GearLoadout();
    g.loadItems(FIXTURE);
    g.equip('anchor_boots');
    expect(g.active?.id).toBe('anchor_boots');
    expect(g.itemIn('shoes')?.id).toBe('anchor_boots');
    expect(g.mods().ritualRadiusMult).toBe(1.15);
    expect(g.mods().getMult('ritualRadiusMult')).toBe(1.15);
    g.equip('legacy_boots');
    expect(g.itemIn('shoes')?.id).toBe('legacy_boots');
    expect(g.mods().ritualRadiusMult).toBe(1.2);
    g.equip('rune_tablet');
    expect(g.itemIn('head')?.id).toBe('rune_tablet');
    // shoes still from previous equip — equip() only fills one slot
    expect(g.itemIn('shoes')?.id).toBe('legacy_boots');
    expect(g.mods().hasUnlock(GEAR_UNLOCK.ARCANE_IGNITION)).toBe(true);
    g.equip(null);
    expect(g.active).toBeNull();
    expect(g.mods().ritualRadiusMult).toBe(1);
  });

  it('merges mults across slots', () => {
    const g = new GearLoadout();
    g.loadItems(FIXTURE);
    g.equipSlot('shoes', 'anchor_boots');
    g.equipSlot('torso', 'storm_loom');
    expect(g.mods().ritualRadiusMult).toBe(1.15);
    expect(g.mods().tornadoRadiusMult).toBe(1.25);
  });

  it('lists collected relics per slot', () => {
    const g = new GearLoadout();
    g.loadItems([
      ...FIXTURE,
      {
        id: 'locked_hat',
        name: 'Locked Hat',
        slot: 'head',
        bonusText: 'hidden',
        owned: false,
      },
    ]);
    const heads = g.collectedForSlot('head');
    expect(heads.map((h) => h.id)).toEqual(['rune_tablet']);
  });

  it('equipMapSet applies full mannequin', () => {
    const g = new GearLoadout();
    g.loadItems(FIXTURE);
    g.equipMapSet({
      ...emptyGearEquip(),
      head: 'rune_tablet',
      shoes: 'anchor_boots',
    });
    expect(g.itemIn('head')?.id).toBe('rune_tablet');
    expect(g.itemIn('shoes')?.id).toBe('anchor_boots');
    expect(g.itemIn('torso')).toBeNull();
  });
});
