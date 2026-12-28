/**
 * Fighting-game action chain — last N **actions** per actor (player | CPU).
 *
 * Outcomes (damage, mana cost floats, buffs) belong on head popouts, not here.
 * Split is by **actor**, not by input type: each ring is that side's verbs only.
 */

export type CombatLogSide = 'player' | 'enemy';

/** Action verbs only — not HP/MP outcomes. */
export type CombatLogKind =
  | 'spell'
  | 'melee'
  | 'card'
  | 'cross'
  | 'interrupt'
  | 'ward'
  | 'state'
  | 'move';

export interface CombatLogEntry {
  id: number;
  t: number;
  side: CombatLogSide;
  kind: CombatLogKind;
  /** Truncated display token (≤8 chars). */
  token: string;
  color?: string;
  meta?: Record<string, unknown>;
}

export interface CombatLogPushOpts {
  color?: string;
  meta?: Record<string, unknown>;
  t?: number;
}

const DEFAULT_CAP = 8;

export class CombatLog {
  readonly cap: number;
  private nextId = 1;
  private readonly player: CombatLogEntry[] = [];
  private readonly enemy: CombatLogEntry[] = [];

  constructor(cap = DEFAULT_CAP) {
    this.cap = Math.max(1, cap | 0);
  }

  /**
   * Record one actor action. Prefer this over raw push for call sites.
   */
  action(
    side: CombatLogSide,
    kind: CombatLogKind,
    token: string,
    opts: CombatLogPushOpts = {}
  ): CombatLogEntry {
    return this.push(side, kind, token, opts);
  }

  push(
    side: CombatLogSide,
    kind: CombatLogKind,
    token: string,
    opts: CombatLogPushOpts = {}
  ): CombatLogEntry {
    const entry: CombatLogEntry = {
      id: this.nextId++,
      t: opts.t ?? performance.now() / 1000,
      side,
      kind,
      token: truncateToken(token),
      color: opts.color,
      meta: opts.meta,
    };
    const ring = side === 'player' ? this.player : this.enemy;
    ring.push(entry);
    while (ring.length > this.cap) ring.shift();
    return entry;
  }

  /** Oldest → newest, length ≤ cap. */
  snapshot(side: CombatLogSide): readonly CombatLogEntry[] {
    return side === 'player' ? this.player : this.enemy;
  }

  clear(side?: CombatLogSide): void {
    if (side === 'player' || side == null) this.player.length = 0;
    if (side === 'enemy' || side == null) this.enemy.length = 0;
  }
}

function truncateToken(raw: string): string {
  const s = String(raw ?? '').trim();
  if (s.length <= 8) return s || '·';
  return s.slice(0, 8);
}
