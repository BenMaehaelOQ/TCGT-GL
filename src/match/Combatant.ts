import { FEEL } from '../data/feel';

export type CombatantId = 'player' | 'enemy';

export interface CombatantConfig {
  id: CombatantId;
  maxHp: number;
  maxMana: number;
  manaRegen: number;
  /** HP regen per second (usually 0 in prototype). */
  hpRegen?: number;
}

export interface AbsorbResult {
  /** Damage removed by ward bank. */
  mitigated: number;
  /** Damage that still hits HP. */
  remaining: number;
}

/**
 * HP + mana pool with regen and drain. Pure stats — no scene graph.
 */
export class Combatant {
  readonly id: CombatantId;
  maxHp: number;
  maxMana: number;
  manaRegen: number;
  hpRegen: number;

  hp: number;
  mana: number;

  /**
   * Flat HP absorb bank (channel ward). Next hits subtract from this before HP.
   * Partial hits leave remaining charges; empty bank does nothing.
   */
  wardAbsorb = 0;

  constructor(cfg: CombatantConfig) {
    this.id = cfg.id;
    this.maxHp = cfg.maxHp;
    this.maxMana = cfg.maxMana;
    this.manaRegen = cfg.manaRegen;
    this.hpRegen = cfg.hpRegen ?? 0;
    this.hp = cfg.maxHp;
    this.mana = cfg.maxMana;
  }

  get alive(): boolean {
    return this.hp > 0;
  }

  get manaFraction(): number {
    return this.maxMana > 0 ? this.mana / this.maxMana : 0;
  }

  get hpFraction(): number {
    return this.maxHp > 0 ? this.hp / this.maxHp : 0;
  }

  resetPools(): void {
    this.hp = this.maxHp;
    this.mana = this.maxMana;
    this.wardAbsorb = 0;
  }

  /** Commit / replace absorb bank (clamped). */
  setWardAbsorb(charges: number): void {
    const max = FEEL.wardMaxCharges;
    this.wardAbsorb = Math.max(0, Math.min(max, charges));
  }

  /**
   * Consume flat absorb against incoming damage.
   * Remaining bank survives if hit &lt; bank.
   */
  absorbDamage(raw: number): AbsorbResult {
    if (!(raw > 0) || this.wardAbsorb <= 0) {
      return { mitigated: 0, remaining: Math.max(0, raw) };
    }
    const mitigated = Math.min(this.wardAbsorb, raw);
    this.wardAbsorb -= mitigated;
    if (this.wardAbsorb < 1e-6) this.wardAbsorb = 0;
    return { mitigated, remaining: raw - mitigated };
  }

  /** Regen tick. Returns true if mana just hit 0 (defeat candidate). */
  update(dt: number): { manaDepleted: boolean; hpDepleted: boolean } {
    const manaWas = this.mana;
    const hpWas = this.hp;

    if (this.manaRegen !== 0 && this.mana < this.maxMana) {
      this.mana = Math.min(this.maxMana, this.mana + this.manaRegen * dt);
    }
    if (this.hpRegen !== 0 && this.hp < this.maxHp && this.hp > 0) {
      this.hp = Math.min(this.maxHp, this.hp + this.hpRegen * dt);
    }

    return {
      manaDepleted: manaWas > 0 && this.mana <= 0,
      hpDepleted: hpWas > 0 && this.hp <= 0,
    };
  }

  /**
   * Drain mana. Returns amount actually removed.
   * Cast costs must use tryDrainMana (exact, no partial).
   */
  drainMana(amount: number): number {
    if (amount <= 0 || this.mana <= 0) return 0;
    const before = this.mana;
    this.mana = Math.max(0, this.mana - amount);
    return before - this.mana;
  }

  /**
   * Continuous spend (ward channel, etc.). Partial OK. Returns amount spent.
   * Prefer this over mutating `.mana` directly.
   */
  spendManaContinuous(amount: number): number {
    return this.drainMana(amount);
  }

  /**
   * Atomic afford + spend for **cast / ritual costs**.
   * Fails closed if mana is below amount.
   */
  tryDrainMana(amount: number): boolean {
    if (amount <= 0) return true;
    if (this.mana + 1e-6 < amount) return false;
    this.mana = Math.max(0, this.mana - amount);
    return true;
  }

  grantMana(amount: number): number {
    if (amount <= 0) return 0;
    const before = this.mana;
    this.mana = Math.min(this.maxMana, this.mana + amount);
    return this.mana - before;
  }

  /**
   * Low-level HP subtract. Combat sources must use DamageService.applyHp
   * (ARCH-007) so curse / i-frames / ward / defeat stay in one place.
   */
  damageHp(amount: number): number {
    if (amount <= 0 || this.hp <= 0) return 0;
    const before = this.hp;
    this.hp = Math.max(0, this.hp - amount);
    return before - this.hp;
  }

  healHp(amount: number): number {
    if (amount <= 0) return 0;
    const before = this.hp;
    this.hp = Math.min(this.maxHp, this.hp + amount);
    return this.hp - before;
  }

  /**
   * Mana empty check. Not a win condition (HP-only rounds) — kept for tests /
   * resource UI.
   */
  isManaDefeated(): boolean {
    return this.mana <= 0;
  }

  isHpDefeated(): boolean {
    return this.hp <= 0;
  }
}

export function createPlayerCombatant(): Combatant {
  return new Combatant({
    id: 'player',
    maxHp: FEEL.playerMaxHp,
    maxMana: FEEL.playerMaxMana,
    manaRegen: FEEL.playerManaRegen,
  });
}

export function createEnemyCombatant(): Combatant {
  return new Combatant({
    id: 'enemy',
    maxHp: FEEL.enemyMaxHp,
    maxMana: FEEL.enemyMaxMana,
    manaRegen: FEEL.enemyManaRegen,
  });
}
