import { describe, expect, it } from 'vitest';
import { pickEnemyAim } from './enemyAim';

describe('pickEnemyAim', () => {
  const caster = { x: 0, y: 1, z: 0 };
  const foe = { x: 10, y: 1, z: 0 };

  it('leads fireball with foe velocity', () => {
    const aim = pickEnemyAim({
      system: 'fireball',
      caster,
      foe,
      foeVel: { x: 0, z: 4 },
      channelFrac: 1,
    });
    expect(aim.z).toBeGreaterThan(foe.z);
    expect(aim.x).toBeCloseTo(10, 5);
  });

  it('water plants between caster and foe', () => {
    const aim = pickEnemyAim({
      system: 'water_pool',
      caster,
      foe,
    });
    expect(aim.x).toBeGreaterThan(0);
    expect(aim.x).toBeLessThan(10);
  });

  it('grave prefers foe ritual when present', () => {
    const aim = pickEnemyAim({
      system: 'grave',
      caster,
      foe,
      foeRitual: { x: 3, y: 1, z: 4 },
    });
    expect(aim.x).toBe(3);
    expect(aim.z).toBe(4);
  });

  it('tornado defaults on foe', () => {
    const aim = pickEnemyAim({ system: 'tornado', caster, foe });
    expect(aim.x).toBe(10);
    expect(aim.z).toBe(0);
  });
});
