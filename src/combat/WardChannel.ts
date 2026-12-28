import { FEEL } from '../data/feel';
import type { Combatant } from '../match/Combatant';

export type WardTickResult = 'none' | 'auto_committed' | 'ring';

/**
 * Hold-R ward channel — **live bank**.
 *
 * Gains go into `wardAbsorb` while held. Cancel strips only gains still above
 * the hold baseline (damage that already ate the bank sticks).
 */
export class WardChannel {
  private charging = false;
  private spentMana = 0;
  private gainedThisHold = 0;
  /** Absorb at begin — cancel never restores above current, only strips gains. */
  private baseline = 0;
  private lastRingFloor = 0;

  get isChanneling(): boolean {
    return this.charging;
  }

  get gainedCharges(): number {
    return this.gainedThisHold;
  }

  get holdBaseline(): number {
    return this.baseline;
  }

  begin(pool: Combatant): boolean {
    if (this.charging) return false;
    const max = FEEL.wardMaxCharges;
    if (pool.wardAbsorb >= max - 1e-6) return false;
    this.charging = true;
    this.spentMana = 0;
    this.gainedThisHold = 0;
    this.baseline = pool.wardAbsorb;
    this.lastRingFloor = Math.floor(pool.wardAbsorb + 1e-6);
    return true;
  }

  tick(dt: number, pool: Combatant): WardTickResult {
    if (!this.charging || !(dt > 0)) return 'none';

    const max = FEEL.wardMaxCharges;
    if (pool.wardAbsorb >= max - 1e-6) {
      pool.setWardAbsorb(max);
      this.endHold();
      return 'auto_committed';
    }

    const room = max - pool.wardAbsorb;
    let want = FEEL.wardChargePerSec * dt;
    want = Math.min(want, room);
    if (!(want > 0)) return 'none';

    const spend = pool.spendManaContinuous(want * FEEL.wardManaPerCharge);
    if (!(spend > 1e-9)) return 'none';

    const gained = spend / FEEL.wardManaPerCharge;
    this.spentMana += spend;
    this.gainedThisHold += gained;
    pool.setWardAbsorb(pool.wardAbsorb + gained);

    let result: WardTickResult = 'none';
    const floorNow = Math.floor(pool.wardAbsorb + 1e-6);
    if (floorNow > this.lastRingFloor) {
      this.lastRingFloor = floorNow;
      result = 'ring';
    }

    if (pool.wardAbsorb >= max - 1e-6) {
      pool.setWardAbsorb(max);
      this.endHold();
      return 'auto_committed';
    }
    return result;
  }

  release(pool: Combatant): number {
    if (!this.charging) return pool.wardAbsorb;
    const c = pool.wardAbsorb;
    this.endHold();
    return c;
  }

  /**
   * Interrupt.
   * Strips only absorb still above hold baseline (defended gains stay spent).
   * Soft cancel refunds mana; hit shatter burns it.
   */
  cancel(pool: Combatant, refund = true): boolean {
    if (!this.charging) return false;
    if (pool.wardAbsorb > this.baseline + 1e-6) {
      pool.setWardAbsorb(this.baseline);
    }
    if (refund && this.spentMana > 0) {
      pool.grantMana(this.spentMana);
    }
    this.endHold();
    return true;
  }

  clear(): void {
    this.endHold();
  }

  private endHold(): void {
    this.charging = false;
    this.spentMana = 0;
    this.gainedThisHold = 0;
    this.baseline = 0;
    this.lastRingFloor = 0;
  }
}
