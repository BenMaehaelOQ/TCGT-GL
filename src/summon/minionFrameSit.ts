/**
 * One FrameSit per tick (D2) — foe lists + fighters built once, not per unit.
 */
import type { SummonOwner } from './summonPolicy';
import type { MinionUnitRef } from './minionTypes';
import type { XzY } from './summonPolicy';

export interface MinionFrameSitInput {
  fighters: { player: XzY; enemy: XzY };
  /** Living deck summons by owner. */
  deckByOwner: Record<SummonOwner, readonly MinionUnitRef[]>;
  /** Living risen by owner (controller side). */
  risenByOwner: Record<SummonOwner, readonly MinionUnitRef[]>;
}

/**
 * Precomputed peer lists for decideMinion.
 * foeUnitsFor(owner) = opposite deck + opposite risen.
 */
export interface MinionFrameSit {
  fighterFoe(owner: SummonOwner): XzY;
  foeUnitsFor(owner: SummonOwner): readonly MinionUnitRef[];
}

export function buildMinionFrameSit(input: MinionFrameSitInput): MinionFrameSit {
  const foeCache: Record<SummonOwner, MinionUnitRef[]> = {
    player: [
      ...input.deckByOwner.enemy,
      ...input.risenByOwner.enemy,
    ],
    enemy: [
      ...input.deckByOwner.player,
      ...input.risenByOwner.player,
    ],
  };

  return {
    fighterFoe(owner) {
      return owner === 'player' ? input.fighters.enemy : input.fighters.player;
    },
    foeUnitsFor(owner) {
      return foeCache[owner];
    },
  };
}
