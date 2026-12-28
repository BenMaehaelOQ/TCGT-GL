import type { MageClass } from './AbilityCatalog';
import type { AbilitySlot } from './abilityTypes';

export interface ChannelOpts {
  /** Auto-release when t >= max (raincloud / auto_channel). */
  autoRelease?: boolean;
  /** Cap at max without auto-release (fireball / hold_charge). */
  holdAtMax?: boolean;
}

export interface ChannelState {
  slot: AbilitySlot;
  cls: MageClass;
  t: number;
  max: number;
  autoRelease: boolean;
  holdAtMax: boolean;
}

/**
 * Q/E class binding, per-slot cooldowns, and hold-to-channel clock.
 * Pure state — no scene graph.
 * Loadout is exposed as an immutable snapshot (not a live mutable array).
 */
export class AbilityLoadout {
  private classes: [MageClass, MageClass] = ['water', 'fire'];
  private cd: [number, number] = [0, 0];
  private channeling: ChannelState | null = null;

  /** Immutable snapshot of Q/E classes. */
  get loadout(): readonly [MageClass, MageClass] {
    return [this.classes[0], this.classes[1]];
  }

  classAt(slot: AbilitySlot): MageClass {
    return this.classes[slot];
  }

  cooldown(slot: AbilitySlot = 0): number {
    return this.cd[slot];
  }

  get isChanneling(): boolean {
    return this.channeling != null;
  }

  get channelingSlot(): AbilitySlot | null {
    return this.channeling?.slot ?? null;
  }

  get channelFraction(): number {
    if (!this.channeling) return 0;
    return Math.min(1, this.channeling.t / this.channeling.max);
  }

  get channel(): ChannelState | null {
    return this.channeling;
  }

  /** @deprecated use loadout[slot] / classAt */
  get activeClass(): MageClass {
    return this.classes[0];
  }

  setLoadout(slot: AbilitySlot, cls: MageClass): void {
    if (this.channeling?.slot === slot) return;
    this.classes[slot] = cls;
  }

  /** @deprecated — sets Q slot */
  select(cls: MageClass): void {
    this.setLoadout(0, cls);
  }

  canBegin(slot: AbilitySlot): boolean {
    return this.cd[slot] <= 0 && this.channeling == null;
  }

  startChannel(
    slot: AbilitySlot,
    cls: MageClass,
    maxSeconds: number,
    opts: ChannelOpts = {}
  ): void {
    // Legacy default: electric auto-releases, fire holds at max
    const autoRelease =
      opts.autoRelease ?? cls === 'electric';
    const holdAtMax = opts.holdAtMax ?? cls === 'fire';
    this.channeling = {
      slot,
      cls,
      t: 0,
      max: maxSeconds,
      autoRelease,
      holdAtMax,
    };
  }

  clearChannel(): void {
    this.channeling = null;
  }

  /** Consume channel and return snapshot, or null. */
  takeChannel(): ChannelState | null {
    const c = this.channeling;
    this.channeling = null;
    return c;
  }

  setCooldown(slot: AbilitySlot, seconds: number): void {
    this.cd[slot] = seconds;
  }

  tickCooldowns(dt: number): void {
    this.cd[0] = Math.max(0, this.cd[0] - dt);
    this.cd[1] = Math.max(0, this.cd[1] - dt);
  }

  /**
   * Advance channel time.
   * - holdAtMax: cap at max (charge spells)
   * - autoRelease: signal when full so façade can release
   */
  tickChannel(dt: number): 'none' | 'auto_ready' {
    if (!this.channeling) return 'none';
    this.channeling.t += dt;
    if (this.channeling.t >= this.channeling.max) {
      if (this.channeling.holdAtMax) {
        this.channeling.t = this.channeling.max;
        return 'none';
      }
      if (this.channeling.autoRelease) {
        return 'auto_ready';
      }
    }
    return 'none';
  }

  clear(): void {
    this.channeling = null;
    this.cd = [0, 0];
  }
}
