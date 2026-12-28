/**
 * Cross-host minion damage registry (D0).
 * Handlers for deck + both graves; first true wins.
 * Never falls through to fighter — callers must only use this for kind === 'unit'.
 */

export type MinionDamageHandler = (id: string, damage: number) => boolean;

export class MinionDamageBus {
  private handlers: MinionDamageHandler[] = [];

  clear(): void {
    this.handlers = [];
  }

  /** Register a host sink (summon list, one grave, etc.). */
  add(handler: MinionDamageHandler): void {
    this.handlers.push(handler);
  }

  /**
   * Apply HP chip to unit id. Returns true if some host claimed the id.
   * Damage is final HP (callers apply FEEL mults before call).
   */
  tryDamage(id: string, damage: number): boolean {
    if (!(damage > 0) || !id) return false;
    for (const h of this.handlers) {
      if (h(id, damage)) return true;
    }
    return false;
  }
}

/** Composite helper for tests / one-shot wiring. */
export function makeMinionDamageBus(
  handlers: readonly MinionDamageHandler[]
): MinionDamageBus {
  const bus = new MinionDamageBus();
  for (const h of handlers) bus.add(h);
  return bus;
}
