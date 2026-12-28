import type { SummonDef } from '../data/deck';

const HAND_SIZE = 3;
const AUTO_DRAW_S = 7;

export interface HandSlot {
  card: SummonDef | null;
}

/**
 * 3-slot hand. Draw fills empties or replaces a random slot.
 * Ritual spend clears slot + records refund until complete.
 */
export class HandSystem {
  readonly slots: HandSlot[] = [
    { card: null },
    { card: null },
    { card: null },
  ];

  private pool: SummonDef[] = [];
  private drawTimer = 0;
  private pendingRefund: { slot: number; card: SummonDef; cost: number } | null =
    null;

  setPool(cards: SummonDef[]): void {
    this.pool = [...cards];
    this.fillAll();
  }

  /**
   * Soft-reset / round start. Drops pending spend (caller restores mana via
   * pool reset). Refills hand from deck pool.
   */
  reset(): void {
    this.pendingRefund = null;
    this.drawTimer = 0;
    this.fillAll();
  }

  get isBusy(): boolean {
    return this.pendingRefund !== null;
  }

  get pendingCost(): number {
    return this.pendingRefund?.cost ?? 0;
  }

  /** Slot reserved for ritual refund (blocked for auto-draw). */
  get pendingSlot(): number | null {
    return this.pendingRefund?.slot ?? null;
  }

  update(dt: number): void {
    this.drawTimer += dt;
    if (this.drawTimer >= AUTO_DRAW_S) {
      this.drawTimer = 0;
      this.draw();
    }
  }

  forceDraw(): void {
    this.drawTimer = 0;
    this.draw();
  }

  /** Affordable card in slot? */
  canCast(slot: number, mana: number): boolean {
    if (this.pendingRefund) return false;
    const c = this.slots[slot]?.card;
    return !!c && mana >= c.cost;
  }

  /**
   * Spend for ritual: clear slot, record refund.
   * Returns card or null if blocked.
   */
  takeForRitual(slot: number, mana: number): SummonDef | null {
    if (!this.canCast(slot, mana)) return null;
    const card = this.slots[slot]!.card!;
    this.slots[slot]!.card = null;
    this.pendingRefund = { slot, card, cost: card.cost };
    return card;
  }

  /** Ritual completed / manifest succeeded — mana permanently spent. */
  commitRitual(): void {
    this.pendingRefund = null;
  }

  /**
   * Ritual interrupted or manifest failed — restore card + report cost for mana refund.
   * Always restores the card (overwrites original slot if hand is full).
   */
  refundRitual(): number {
    if (!this.pendingRefund) return 0;
    const { slot, card, cost } = this.pendingRefund;
    if (!this.slots[slot]!.card) {
      this.slots[slot]!.card = card;
    } else {
      const empty = this.slots.findIndex((s) => !s.card);
      if (empty >= 0) this.slots[empty]!.card = card;
      else {
        // Hand full (auto-draw filled spent slot) — force original slot back
        this.slots[slot]!.card = card;
      }
    }
    this.pendingRefund = null;
    return cost;
  }

  private fillAll(): void {
    for (let i = 0; i < HAND_SIZE; i++) {
      this.slots[i]!.card = this.pick();
    }
  }

  /**
   * Draw into empty slots, never into a pending-refund reserved slot.
   * If all non-reserved slots are full, replace a random non-reserved slot.
   */
  private draw(): void {
    if (!this.pool.length) return;
    const reserved = this.pendingRefund?.slot ?? null;

    const empty = this.slots.findIndex((s, i) => !s.card && i !== reserved);
    if (empty >= 0) {
      this.slots[empty]!.card = this.pick();
      return;
    }
    // Reserved slot is the only empty — leave it for interrupt restore
    if (reserved != null && !this.slots[reserved]!.card) return;

    const candidates: number[] = [];
    for (let i = 0; i < HAND_SIZE; i++) {
      if (i !== reserved) candidates.push(i);
    }
    if (!candidates.length) return;
    const i = candidates[Math.floor(Math.random() * candidates.length)]!;
    this.slots[i]!.card = this.pick();
  }

  private pick(): SummonDef | null {
    if (!this.pool.length) return null;
    return this.pool[Math.floor(Math.random() * this.pool.length)]!;
  }
}
