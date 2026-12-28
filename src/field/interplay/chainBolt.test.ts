import { describe, expect, it } from 'vitest';
import { orderDaisyChain, type ChainPoint } from './chainBolt';

describe('orderDaisyChain', () => {
  it('hops nearest-neighbor from strike', () => {
    const nodes: ChainPoint[] = [
      { x: 10, y: 0, z: 0, role: 'summon', label: 'far' },
      { x: 2, y: 0, z: 0, role: 'foe' },
      { x: 5, y: 0, z: 0, role: 'summon', label: 'mid' },
    ];
    const ordered = orderDaisyChain(0, 0, nodes);
    expect(ordered.map((n) => n.role + (n.label ?? ''))).toEqual([
      'foe',
      'summonmid',
      'summonfar',
    ]);
  });

  it('empty input stays empty', () => {
    expect(orderDaisyChain(0, 0, [])).toEqual([]);
  });
});
