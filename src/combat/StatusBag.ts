/**
 * Short combat statuses that actually change numbers.
 * Targets: 'player' | 'enemy'.
 */

export type StatusTarget = 'player' | 'enemy';
export type StatusId = 'haste' | 'burn' | 'curse' | 'slow';

interface Stack {
  id: StatusId;
  target: StatusTarget;
  ttl: number;
  /** Move mult for haste/slow; dps for burn; damage-taken mult for curse. */
  strength: number;
}

export class StatusBag {
  private stacks: Stack[] = [];

  clear(): void {
    this.stacks = [];
  }

  update(dt: number): void {
    const still: Stack[] = [];
    for (const s of this.stacks) {
      s.ttl -= dt;
      if (s.ttl > 0) still.push(s);
    }
    this.stacks = still;
  }

  /**
   * Apply or refresh. Same id+target replaces with max(ttl) and strength of new.
   */
  apply(
    target: StatusTarget,
    id: StatusId,
    duration: number,
    strength: number
  ): void {
    const hit = this.stacks.find((s) => s.target === target && s.id === id);
    if (hit) {
      hit.ttl = Math.max(hit.ttl, duration);
      hit.strength = strength;
      return;
    }
    this.stacks.push({ id, target, ttl: duration, strength });
  }

  has(target: StatusTarget, id: StatusId): boolean {
    return this.stacks.some((s) => s.target === target && s.id === id);
  }

  /** Product of haste/slow move mults (1 = neutral). */
  moveMult(target: StatusTarget): number {
    let m = 1;
    for (const s of this.stacks) {
      if (s.target !== target) continue;
      if (s.id === 'haste' || s.id === 'slow') m *= s.strength;
    }
    return m;
  }

  /** Extra damage-taken mult from curse (≥1). */
  damageTakenMult(target: StatusTarget): number {
    let m = 1;
    for (const s of this.stacks) {
      if (s.target === target && s.id === 'curse') m *= s.strength;
    }
    return m;
  }

  /** Burn DPS this frame (caller multiplies by dt). */
  burnDps(target: StatusTarget): number {
    let dps = 0;
    for (const s of this.stacks) {
      if (s.target === target && s.id === 'burn') dps += s.strength;
    }
    return dps;
  }

  /** Compact HUD labels. */
  labels(target: StatusTarget): string[] {
    const out: string[] = [];
    for (const s of this.stacks) {
      if (s.target !== target) continue;
      out.push(`${s.id}${s.ttl.toFixed(1)}`);
    }
    return out;
  }
}
