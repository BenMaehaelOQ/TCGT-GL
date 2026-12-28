import { describe, expect, it, vi } from 'vitest';
import { MinionDamageBus, makeMinionDamageBus } from './minionDamageBus';

describe('MinionDamageBus', () => {
  it('routes to first handler that claims id', () => {
    const a = vi.fn(() => false);
    const b = vi.fn((id: string) => id === 'summon_1');
    const bus = makeMinionDamageBus([a, b]);
    expect(bus.tryDamage('summon_1', 3)).toBe(true);
    expect(a).toHaveBeenCalledWith('summon_1', 3);
    expect(b).toHaveBeenCalledWith('summon_1', 3);
  });

  it('returns false when no handler claims', () => {
    const bus = new MinionDamageBus();
    bus.add(() => false);
    expect(bus.tryDamage('risen_9', 1)).toBe(false);
  });

  it('ignores non-positive damage', () => {
    const h = vi.fn(() => true);
    const bus = makeMinionDamageBus([h]);
    expect(bus.tryDamage('summon_1', 0)).toBe(false);
    expect(h).not.toHaveBeenCalled();
  });
});
