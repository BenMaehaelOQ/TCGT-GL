/**
 * Dual FG-style input chains: player (bottom-left) + rival (left of hand rail).
 */
import type { CombatLog, CombatLogEntry, CombatLogSide } from '../combat/CombatLog';

/** Color by action kind — ring is still actor-split (player vs CPU). */
const KIND_COLOR: Record<string, string> = {
  spell: '#7ec8ff',
  melee: '#f0b060',
  card: '#e080ff',
  cross: '#5ec8c0',
  interrupt: '#ff6b6b',
  ward: '#e0c060',
  state: '#a0a8b8',
  move: '#8ad4e8',
};

export class CombatLogPanel {
  readonly playerRoot: HTMLElement;
  readonly rivalRoot: HTMLElement;
  private readonly playerRow: HTMLElement;
  private readonly rivalRow: HTMLElement;
  private lastPSig = '';
  private lastESig = '';
  private onResize: (() => void) | null = null;

  constructor(host: HTMLElement) {
    this.playerRoot = document.createElement('div');
    this.playerRoot.id = 'combat-log-player';
    this.playerRoot.className = 'combat-log combat-log--player';
    this.playerRoot.innerHTML = `
      <div class="combat-log-label">YOU</div>
      <div class="combat-log-row" data-row></div>
    `;
    this.playerRow = this.playerRoot.querySelector('[data-row]')!;

    this.rivalRoot = document.createElement('div');
    this.rivalRoot.id = 'combat-log-rival';
    this.rivalRoot.className = 'combat-log combat-log--rival';
    this.rivalRoot.innerHTML = `
      <div class="combat-log-label">CPU</div>
      <div class="combat-log-row" data-row></div>
    `;
    this.rivalRow = this.rivalRoot.querySelector('[data-row]')!;

    host.appendChild(this.playerRoot);
    host.appendChild(this.rivalRoot);

    this.onResize = () => this.layoutBesideHand();
    window.addEventListener('resize', this.onResize);
    // Hand width is CSS-var driven; re-layout after first paint
    queueMicrotask(() => this.layoutBesideHand());
  }

  dispose(): void {
    if (this.onResize) window.removeEventListener('resize', this.onResize);
    this.playerRoot.remove();
    this.rivalRoot.remove();
  }

  setVisible(v: boolean): void {
    const d = v ? '' : 'none';
    this.playerRoot.style.display = d;
    this.rivalRoot.style.display = d;
    if (v) this.layoutBesideHand();
  }

  /** Place rival terminal immediately left of #hand-panel. */
  layoutBesideHand(): void {
    const hand = document.getElementById('hand-panel');
    if (!hand) {
      this.rivalRoot.style.right = '180px';
      return;
    }
    const rect = hand.getBoundingClientRect();
    const gap = 10;
    // Distance from viewport right edge to hand's left edge + gap
    this.rivalRoot.style.right = `${window.innerWidth - rect.left + gap}px`;
  }

  render(log: CombatLog): void {
    this.paintSide('player', log.snapshot('player'), this.playerRow);
    this.paintSide('enemy', log.snapshot('enemy'), this.rivalRow);
    this.layoutBesideHand();
  }

  private paintSide(
    side: CombatLogSide,
    entries: readonly CombatLogEntry[],
    row: HTMLElement
  ): void {
    const sig = entries.map((e) => `${e.id}:${e.token}`).join('|');
    if (side === 'player') {
      if (sig === this.lastPSig) return;
      this.lastPSig = sig;
    } else {
      if (sig === this.lastESig) return;
      this.lastESig = sig;
    }
    row.replaceChildren();
    for (const e of entries) {
      const chip = document.createElement('span');
      chip.className = `combat-log-chip combat-log-chip--${e.kind}`;
      chip.textContent = e.token;
      const col = e.color || KIND_COLOR[e.kind] || '#c8d0e0';
      chip.style.setProperty('--chip', col);
      chip.title = `${e.kind} · ${e.token}`;
      row.appendChild(chip);
    }
  }
}
