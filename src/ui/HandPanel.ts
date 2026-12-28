import type { SummonDef } from '../data/deck';
import { renderWavesCard } from './WavesCard';

export interface HandPanelSlot {
  card: SummonDef | null;
  ritualProgress?: number;
  dimmed?: boolean;
  channeling?: boolean;
}

const SLOT_COUNT = 3;
const GAP_PX = 10;
const PAD_Y = 16;
const TITLE_H = 28;

/**
 * Vertical hand on the right — full WavesCard renders spanning screen height.
 */
export class HandPanel {
  readonly root: HTMLElement;
  private readonly list: HTMLElement;
  private width = 148;
  private lastSig = '';
  private pips: (HTMLElement | null)[] = [null, null, null];
  private lastSlots: HandPanelSlot[] = [];
  private onResize: (() => void) | null = null;

  constructor(host: HTMLElement, _cardWidth = 148) {
    this.root = document.createElement('div');
    this.root.id = 'hand-panel';
    this.root.innerHTML = `
      <div class="hand-panel-title">Hand</div>
      <div class="hand-panel-list"></div>
    `;
    this.list = this.root.querySelector('.hand-panel-list')!;
    host.appendChild(this.root);
    this.recomputeWidth();
    this.onResize = () => {
      const prev = this.width;
      this.recomputeWidth();
      if (this.width !== prev && this.lastSlots.length) {
        this.lastSig = ''; // force rebuild at new size
        this.render(this.lastSlots);
      }
    };
    window.addEventListener('resize', this.onResize);
  }

  dispose(): void {
    if (this.onResize) window.removeEventListener('resize', this.onResize);
    this.root.remove();
  }

  setVisible(v: boolean): void {
    this.root.style.display = v ? '' : 'none';
    if (v) {
      this.recomputeWidth();
      if (this.lastSlots.length) {
        this.lastSig = '';
        this.render(this.lastSlots);
      }
    }
  }

  /** Size so 3 cards (3:4) + gaps fill viewport height. */
  private recomputeWidth(): void {
    const avail =
      window.innerHeight - PAD_Y * 2 - TITLE_H - GAP_PX * (SLOT_COUNT - 1);
    const slotH = Math.max(80, avail / SLOT_COUNT);
    // height = width * 4/3  →  width = height * 3/4
    this.width = Math.floor(slotH * (3 / 4));
    // Cap so it doesn't eat the whole screen on ultrawide short heights
    this.width = Math.min(this.width, Math.floor(window.innerWidth * 0.28));
    this.width = Math.max(110, this.width);
    this.root.style.setProperty('--hand-card-w', `${this.width}px`);
    this.root.style.setProperty('--hand-gap', `${GAP_PX}px`);
  }

  render(slots: HandPanelSlot[]): void {
    this.lastSlots = slots;
    const sig =
      slots
        .map(
          (s) =>
            `${s.card?.id ?? '∅'}:${s.dimmed ? 1 : 0}:${s.channeling ? 1 : 0}`
        )
        .join('|') + `@${this.width}`;

    if (sig !== this.lastSig) {
      this.lastSig = sig;
      this.pips = [null, null, null];
      this.list.replaceChildren();
      slots.forEach((slot, i) => {
        const wrap = document.createElement('div');
        wrap.className =
          'hand-slot' +
          (slot.dimmed ? ' dim' : '') +
          (slot.channeling ? ' channeling' : '') +
          (!slot.card ? ' empty' : '');
        wrap.dataset.slot = String(i);

        const key = document.createElement('span');
        key.className = 'hand-slot-key';
        key.textContent = String(i + 1);
        wrap.appendChild(key);

        const body = document.createElement('div');
        body.className = 'hand-slot-body';

        if (slot.card) {
          renderWavesCard(body, slot.card.waves, { width: this.width });
        } else {
          body.innerHTML = `<div class="hand-empty-card" style="width:${this.width}px;aspect-ratio:3/4">empty</div>`;
        }
        wrap.appendChild(body);

        const pip = document.createElement('div');
        pip.className = 'hand-ritual-pip';
        pip.style.display = 'none';
        wrap.appendChild(pip);
        this.pips[i] = pip;

        this.list.appendChild(wrap);
      });
    }

    slots.forEach((slot, i) => {
      const pip = this.pips[i];
      if (!pip) return;
      if (slot.ritualProgress != null) {
        pip.style.display = '';
        pip.style.height = `${(slot.ritualProgress * 100).toFixed(0)}%`;
      } else {
        pip.style.display = 'none';
      }
    });
  }
}
