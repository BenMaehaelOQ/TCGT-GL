import { describe, expect, it } from 'vitest';
import type { SummonDef } from '../data/deck';
import type { WavesCardData } from '../ui/WavesCard';
import { HandSystem } from './HandSystem';

function makeCard(id: string, cost: number): SummonDef {
  const waves: WavesCardData = {
    name: id.toUpperCase(),
    type: 'Creature',
    manaCost: { value: String(cost), color: '#00f', textColor: '#fff' },
    hp: { value: '5', color: '#f00', textColor: '#fff' },
    stats: { attack: '3', defense: '3' },
  };
  return {
    id,
    name: waves.name,
    slug: id,
    cost,
    hp: 5,
    attack: 3,
    defense: 3,
    type: 'Creature',
    imageUrl: '/x.png',
    waves,
  };
}

const cards = [makeCard('a', 2), makeCard('b', 3)];

describe('HandSystem', () => {
  it('fills 3 slots from pool', () => {
    const h = new HandSystem();
    h.setPool(cards);
    expect(h.slots.every((s) => s.card)).toBe(true);
  });

  it('takeForRitual spends and refund restores', () => {
    const h = new HandSystem();
    h.setPool(cards);
    const card = h.takeForRitual(0, 10);
    expect(card).not.toBeNull();
    expect(h.slots[0]!.card).toBeNull();
    expect(h.isBusy).toBe(true);
    const cost = h.refundRitual();
    expect(cost).toBe(card!.cost);
    expect(h.slots.some((s) => s.card?.id === card!.id)).toBe(true);
    expect(h.isBusy).toBe(false);
  });

  it('commit clears refund', () => {
    const h = new HandSystem();
    h.setPool(cards);
    h.takeForRitual(0, 10);
    h.commitRitual();
    expect(h.refundRitual()).toBe(0);
  });

  it('blocks cast while busy or poor', () => {
    const h = new HandSystem();
    h.setPool(cards);
    expect(h.canCast(0, 0)).toBe(false);
    h.takeForRitual(0, 10);
    expect(h.canCast(1, 10)).toBe(false);
  });

  it('refund restores card even when hand is full', () => {
    const h = new HandSystem();
    h.setPool(cards);
    const card = h.takeForRitual(0, 10)!;
    // Fill the spent slot as if something wrote into it (should not happen with draw gate,
    // but fail path must still restore)
    h.slots[0]!.card = makeCard('intruder', 1);
    h.slots[1]!.card = makeCard('b', 1);
    h.slots[2]!.card = makeCard('c', 1);
    const cost = h.refundRitual();
    expect(cost).toBe(card.cost);
    expect(h.slots.some((s) => s.card?.id === card.id)).toBe(true);
  });

  it('draw does not fill the pending-refund slot', () => {
    const h = new HandSystem();
    h.setPool(cards);
    h.takeForRitual(0, 10);
    expect(h.slots[0]!.card).toBeNull();
    // Force many draws — slot 0 must stay empty for refund
    for (let i = 0; i < 20; i++) h.forceDraw();
    expect(h.slots[0]!.card).toBeNull();
    expect(h.pendingSlot).toBe(0);
  });
});
