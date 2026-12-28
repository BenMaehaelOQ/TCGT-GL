/**
 * Single HP damage sink (ARCH-007).
 *
 * All combat HP loss goes through applyHp / execute. Combatant.damageHp stays
 * the pool mutator — only this service (and unit tests of Combatant) should
 * call it from production code.
 *
 * Defaults:
 * - applyCurse: true — multiply by StatusBag.damageTakenMult(target)
 * - respectsIFrames: false — opt in for dodge windows
 * - defeat: always notify match when HP crosses to ≤0 (no call-site pairs)
 */

import type { Combatant, CombatantId } from '../match/Combatant';
import type { StatusBag } from './StatusBag';

export type DamageTarget = CombatantId;

export interface ApplyHpTags {
  /**
   * Multiply raw by curse damage-taken mult.
   * Default **true** (ability / field chip).
   * Set false for paths that historically ignored curse (burn, melee, summons).
   */
  applyCurse?: boolean;
  /**
   * If true and target is invulnerable (e.g. player i-frames), apply 0.
   * Default **false**.
   */
  respectsIFrames?: boolean;
  /**
   * Skip ward absorb bank (absolute kills / execute).
   * Default **false**.
   */
  ignoreWard?: boolean;
  /** Debug / telemetry label. */
  source?: string;
}

export interface ApplyHpResult {
  /** HP actually removed after clamps. */
  applied: number;
  /** Raw after curse mult, before ward / i-frames / death clamp. */
  scaled: number;
  /** Flat ward absorb consumed this hit. */
  mitigated: number;
  blocked: boolean;
  defeated: boolean;
  /**
   * Player was tagged by a discrete combat hit while ward-channeling
   * (burn / execute excluded — soft chip or absolute kill).
   */
  wardShattered: boolean;
}

export interface DamageServiceDeps {
  playerPool: Combatant;
  enemyPool: Combatant;
  statuses: StatusBag;
  /** True while target should take no HP (player dodge, etc.). */
  isInvulnerable?: (target: DamageTarget) => boolean;
  onDefeated: (target: DamageTarget) => void;
  /**
   * Called when player is tagged by a discrete hit (not burn, not i-frame block).
   * Return true if ward channel was shattered.
   */
  onPlayerTagged?: (tags: ApplyHpTags) => boolean;
  /** Telemetry: after HP apply (popouts / combat log). */
  onHpApplied?: (
    target: DamageTarget,
    result: ApplyHpResult,
    tags: ApplyHpTags
  ) => void;
}

export class DamageService {
  private readonly d: DamageServiceDeps;

  constructor(d: DamageServiceDeps) {
    this.d = d;
  }

  pool(target: DamageTarget): Combatant {
    return target === 'player' ? this.d.playerPool : this.d.enemyPool;
  }

  /**
   * Apply HP damage. Owns curse mult (when tagged), i-frames (when tagged),
   * ward absorb, optional ward-shatter notify, and defeat fan-out.
   */
  applyHp(
    target: DamageTarget,
    raw: number,
    tags: ApplyHpTags = {}
  ): ApplyHpResult {
    const applyCurse = tags.applyCurse !== false;
    const respectsIFrames = tags.respectsIFrames === true;
    const ignoreWard = tags.ignoreWard === true;

    if (!(raw > 0)) {
      return {
        applied: 0,
        scaled: 0,
        mitigated: 0,
        blocked: false,
        defeated: false,
        wardShattered: false,
      };
    }

    if (respectsIFrames && this.d.isInvulnerable?.(target)) {
      return {
        applied: 0,
        scaled: 0,
        mitigated: 0,
        blocked: true,
        defeated: false,
        wardShattered: false,
      };
    }

    let scaled = raw;
    if (applyCurse) {
      scaled *= this.d.statuses.damageTakenMult(target);
    }

    const c = this.pool(target);
    let mitigated = 0;
    let toHp = scaled;
    if (!ignoreWard) {
      const abs = c.absorbDamage(scaled);
      mitigated = abs.mitigated;
      toHp = abs.remaining;
    }

    const applied = c.damageHp(toHp);
    const defeated = c.isHpDefeated();
    if (defeated) this.d.onDefeated(target);

    // Discrete tag → shatter in-progress channel (burn soft-chips the live bank only)
    let wardShattered = false;
    if (
      target === 'player' &&
      tags.source !== 'burn' &&
      tags.source !== 'execute' &&
      scaled > 0
    ) {
      wardShattered = this.d.onPlayerTagged?.(tags) === true;
    }

    const result: ApplyHpResult = {
      applied,
      scaled,
      mitigated,
      blocked: false,
      defeated,
      wardShattered,
    };
    if (applied > 0 || mitigated > 0) {
      this.d.onHpApplied?.(target, result, tags);
    }
    return result;
  }

  /**
   * Force foe/player HP to 0 (cursed execute / BH finish helpers).
   * Does not apply curse mult or ward — amount is absolute kill.
   */
  execute(target: DamageTarget, tags: { source?: string } = {}): ApplyHpResult {
    const c = this.pool(target);
    if (c.hp <= 0) {
      return {
        applied: 0,
        scaled: 0,
        mitigated: 0,
        blocked: false,
        defeated: true,
        wardShattered: false,
      };
    }
    return this.applyHp(target, c.hp + 1, {
      applyCurse: false,
      respectsIFrames: false,
      ignoreWard: true,
      source: tags.source ?? 'execute',
    });
  }
}
