/**
 * ARCH-015: one-shot char-select shell HTML + click/seed bindings + armory.
 */
import type { GearItem } from '../../combat/GearLoadout';
import {
  GEAR_SLOTS,
  GEAR_SLOT_LABEL,
  GEAR_SLOT_SHORT,
  isOwned,
  itemSlot,
  type GearSlot,
} from '../../combat/GearLoadout';
import { allClasses, type MageClass } from '../../ability/AbilityCatalog';
import {
  FIGHTER_ORDER,
  fighterLabel,
  type FighterSlug,
} from '../../model/fighterRegistry';
import { escapeAttr, escapeHtml, safeDef } from './selectHelpers';
import type { CharSelectState } from './types';

export interface ShellActions {
  setModel(slug: FighterSlug): void;
  setQ(cls: MageClass): void;
  setE(cls: MageClass): void;
  setGearSlot(slot: GearSlot, id: string | null): void;
  setRivalModel(slug: FighterSlug): void;
  setRivalQ(cls: MageClass): void;
  setRivalE(cls: MageClass): void;
  setRivalGearSlot(slot: GearSlot, id: string | null): void;
  openRelicPicker(owner: 'you' | 'rival', slot: GearSlot): void;
  closeRelicPicker(): void;
  setMapSeed(raw: string, opts?: { silent?: boolean }): void;
  /** Load the fixed 100 m movement-test cube. */
  loadTrainingRoom(): void;
  /** Rival AI on/off (off = stationary practice dummy). */
  setCpuBrain(on: boolean): void;
  confirm(): void;
}

/** Brass-line slot glyphs (inline SVG, no external assets). */
function slotIconSvg(slot: GearSlot): string {
  const common =
    'class="cs-slot-icon" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"';
  switch (slot) {
    case 'head':
      return `<svg ${common}><path d="M6 14c0-4 2.5-7 6-7s6 3 6 7"/><path d="M5 15.5h14"/><path d="M8 15.5v2.5a1 1 0 0 0 1 1h6a1 1 0 0 0 1-1v-2.5"/><path d="M12 7V5.5"/><circle cx="12" cy="4.5" r="0.8" fill="currentColor" stroke="none"/></svg>`;
    case 'torso':
      return `<svg ${common}><path d="M8 5.5 5 8v11.5h14V8l-3-2.5"/><path d="M8 5.5c1 .9 2.2 1.4 4 1.4s3-.5 4-1.4"/><path d="M12 6.9v10"/><path d="M8 12h8"/></svg>`;
    case 'pants':
      return `<svg ${common}><path d="M7 4.5h10l-1 5.5-2.5 10h-3L9 10 7 4.5z"/><path d="M12 4.5v5"/><path d="M9 10h6"/></svg>`;
    case 'shoes':
      return `<svg ${common}><path d="M4 14.5h9.5c2 0 3.5 1 4.5 2.2V18H4v-3.5z"/><path d="M4 14.5c0-1.2.8-2.5 2.2-3.2L9 10h3"/><path d="M13.5 14.5c.8-1.2 2.2-2 4-2"/></svg>`;
  }
}

function armoryHtml(owner: 'you' | 'rival'): string {
  const slots = GEAR_SLOTS.map((slot) => {
    const label = GEAR_SLOT_LABEL[slot];
    return `<button type="button" class="cs-equip-slot" tabindex="-1"
        data-equip-owner="${owner}" data-equip-slot="${slot}"
        title="${escapeAttr(label)}" aria-label="${escapeAttr(label)}">
        <span class="cs-equip-slot-icon">${slotIconSvg(slot)}</span>
        <span class="cs-equip-slot-meta">
          <span class="cs-equip-slot-kind">${GEAR_SLOT_SHORT[slot]}</span>
          <span class="cs-equip-slot-name" data-equip-name="${owner}-${slot}">Empty</span>
        </span>
      </button>`;
  }).join('');

  return `
    <aside class="cs-armory cs-armory-${owner}" aria-label="${owner === 'you' ? 'Your' : 'Rival'} relics and deck">
      <div class="cs-relic-rack" data-nav-side="${owner}" data-nav-field="gear">
        <div class="cs-field-head">
          <span class="cs-field-title">Relics</span>
          <span class="cs-field-value" data-${owner === 'you' ? 'you' : 'rival'}-gear-val></span>
        </div>
        <p class="cs-field-note" data-${owner === 'you' ? 'you' : 'rival'}-gear-note></p>
        <div class="cs-slot-rail" role="group" aria-label="Equipment slots">
          ${slots}
        </div>
      </div>
      <div class="cs-relic-picker is-hidden" data-relic-picker="${owner}" role="dialog" aria-label="Choose relic">
        <div class="cs-relic-picker-head">
          <span class="cs-relic-picker-title" data-relic-picker-title="${owner}">Relics</span>
          <button type="button" class="cs-relic-picker-close" data-relic-picker-close="${owner}" title="Close" aria-label="Close">×</button>
        </div>
        <div class="cs-relic-picker-list" data-relic-picker-list="${owner}"></div>
      </div>
      <div class="cs-deck-select" aria-label="Deck selector">
        <span class="cs-deck-select-label">Deck</span>
        <div class="cs-deck-brick" aria-hidden="true">
          <span class="cs-deck-card cs-deck-card-back"></span>
          <span class="cs-deck-card cs-deck-card-mid"></span>
          <span class="cs-deck-card cs-deck-card-front"></span>
          <span class="cs-deck-ribbon">Coming soon</span>
        </div>
        <span class="cs-deck-select-hint">Pick a deck later</span>
      </div>
    </aside>`;
}

export function buildShellHtml(
  state: CharSelectState,
  ready: boolean,
  bootNote: string
): string {
  const classes = allClasses();
  const fighterTab = (owner: 'you' | 'rival', slug: FighterSlug) => {
    const label = fighterLabel(slug);
    const attr =
      owner === 'you' ? `data-model="${slug}"` : `data-rival-model="${slug}"`;
    return `<button type="button" class="cs-tab" tabindex="-1" ${attr} title="${label}">
        <span class="cs-tab-name">${label}</span>
      </button>`;
  };
  const modelBtns = FIGHTER_ORDER.map((s) => fighterTab('you', s)).join('');
  const rivalModelBtns = FIGHTER_ORDER.map((s) =>
    fighterTab('rival', s)
  ).join('');

  const classChip = (slot: string, cls: MageClass) => {
    const def = safeDef(cls);
    const color = `#${Number(def.color).toString(16).padStart(6, '0')}`;
    const short = String(def.name).replace(' Mage', '');
    return `<button type="button" class="cs-chip" tabindex="-1" data-slot="${slot}" data-class="${cls}" style="--chip:${color}">
        <span class="cs-chip-swatch" aria-hidden="true"></span>
        <span class="cs-chip-text">${short}</span>
      </button>`;
  };

  const qRow = classes.map((c) => classChip('q', c)).join('');
  const eRow = classes.map((c) => classChip('e', c)).join('');
  const rivalQRow = classes.map((c) => classChip('rivalQ', c)).join('');
  const rivalERow = classes.map((c) => classChip('rivalE', c)).join('');

  return `
      <div class="char-select" id="char-select-card">
        <div class="cs-duel">
          <section class="cs-dossier cs-dossier-you" aria-label="Your loadout">
            <div class="cs-preview-stage" data-preview-host="you">
              <div class="cs-preview-badge">
                <span class="cs-side-mark">Tide</span>
                <span class="cs-side-name">You</span>
                <span class="cs-side-pick" data-you-pick></span>
              </div>
              <div class="cs-preview-status">Summoning…</div>
            </div>
            <div class="cs-dossier-body">
              <p class="cs-nav-hint">WASD · W/S change row · A/D change pick</p>
              <div class="cs-field cs-field-fighter" data-nav-side="you" data-nav-field="fighter">
                <div class="cs-field-head"><span class="cs-field-title">Fighter</span></div>
                <div class="cs-tabs">${modelBtns}</div>
              </div>
              <div class="cs-field" data-nav-side="you" data-nav-field="q">
                <div class="cs-field-head">
                  <span class="cs-field-title">Spell Q</span>
                  <span class="cs-field-value" data-you-q-val></span>
                </div>
                <div class="cs-row">${qRow}</div>
              </div>
              <div class="cs-field" data-nav-side="you" data-nav-field="e">
                <div class="cs-field-head">
                  <span class="cs-field-title">Spell E</span>
                  <span class="cs-field-value" data-you-e-val></span>
                </div>
                <div class="cs-row">${eRow}</div>
              </div>
            </div>
          </section>

          ${armoryHtml('you')}

          <aside class="cs-chart" aria-label="Arena chart">
            <div class="cs-chart-head">
              <span class="cs-chart-mark">Chart</span>
              <span class="cs-chart-vs">VS</span>
            </div>
            <div class="cs-chart-floors is-hidden" data-chart-floors role="tablist" aria-label="Floor preview"></div>
            <div class="cs-chart-map-wrap">
              <canvas class="cs-chart-map" data-map-canvas width="200" height="160"></canvas>
            </div>
            <p class="cs-chart-floor-status is-hidden" data-chart-floor-status></p>
            <div class="cs-chart-legend" aria-hidden="true">
              <span class="cs-leg cs-leg-you">You</span>
              <span class="cs-leg cs-leg-rival">Rival</span>
              <span class="cs-leg cs-leg-water">Water</span>
              <span class="cs-leg cs-leg-fire">Fire</span>
            </div>
            <label class="cs-chart-seed">
              <span class="cs-chart-seed-label">Seed</span>
              <input
                type="text"
                class="cs-chart-seed-input"
                data-map-seed
                value="${escapeAttr(state.mapSeed)}"
                spellcheck="false"
                autocomplete="off"
                enterkeyhint="done"
              />
              <button type="button" class="cs-chart-reroll" data-map-reroll title="New seed">
                Reroll
              </button>
            </label>
            <button
              type="button"
              class="cs-chart-training"
              data-map-training
              title="100 m cube with stepped walls for movement testing"
            >
              Training Room
            </button>
            <button
              type="button"
              class="cs-chart-cpu${state.cpuBrain ? ' is-active' : ''}"
              data-cpu-brain
              aria-pressed="${state.cpuBrain ? 'true' : 'false'}"
              title="${state.cpuBrain
                ? 'Rival AI on — fights back'
                : 'Rival AI off — stationary practice target'}"
            >
              <span class="cs-chart-cpu-label">CPU Brain</span>
              <span class="cs-chart-cpu-state" data-cpu-brain-state>${state.cpuBrain ? 'On' : 'Off'}</span>
            </button>
            <p class="cs-chart-hint">Numeric or any phrase · chart updates live</p>
          </aside>

          ${armoryHtml('rival')}

          <section class="cs-dossier cs-dossier-rival" aria-label="Rival loadout">
            <div class="cs-preview-stage" data-preview-host="rival">
              <div class="cs-preview-badge cs-preview-badge-rival">
                <span class="cs-side-mark">Ember</span>
                <span class="cs-side-name">Rival</span>
                <span class="cs-side-pick" data-rival-pick></span>
              </div>
              <div class="cs-preview-status">Summoning…</div>
            </div>
            <div class="cs-dossier-body">
              <p class="cs-nav-hint cs-nav-hint-rival">Arrows · ↑/↓ change row · ←/→ change pick</p>
              <div class="cs-field cs-field-fighter" data-nav-side="rival" data-nav-field="fighter">
                <div class="cs-field-head"><span class="cs-field-title">Fighter</span></div>
                <div class="cs-tabs">${rivalModelBtns}</div>
              </div>
              <div class="cs-field" data-nav-side="rival" data-nav-field="q">
                <div class="cs-field-head">
                  <span class="cs-field-title">Spell Q</span>
                  <span class="cs-field-value" data-rival-q-val></span>
                </div>
                <div class="cs-row">${rivalQRow}</div>
              </div>
              <div class="cs-field" data-nav-side="rival" data-nav-field="e">
                <div class="cs-field-head">
                  <span class="cs-field-title">Spell E</span>
                  <span class="cs-field-value" data-rival-e-val></span>
                </div>
                <div class="cs-row">${rivalERow}</div>
              </div>
            </div>
          </section>
        </div>

        <footer class="cs-seal-bar">
          <button type="button" class="cs-enter" id="cs-enter" ${ready ? '' : 'disabled'}>
            <span class="cs-enter-main">${ready ? 'Step into the circle' : 'Gathering the table…'}</span>
            <span class="cs-enter-sub">${ready ? 'Space or Enter' : 'Data loading'}</span>
          </button>
          <p id="boot-progress" class="boot-progress cs-boot">${escapeHtml(bootNote)}</p>
        </footer>
      </div>
    `;
}

export function bindShellEvents(
  root: HTMLElement,
  actions: ShellActions
): void {
  root.querySelectorAll('.cs-tab, .cs-chip, .cs-equip-slot').forEach((el) => {
    el.addEventListener('mousedown', (ev) => ev.preventDefault());
  });

  root.querySelectorAll('[data-model]').forEach((el) => {
    el.addEventListener('click', (ev) => {
      ev.stopPropagation();
      const slug = (el as HTMLElement).dataset.model as FighterSlug;
      if (slug) actions.setModel(slug);
    });
  });
  root.querySelectorAll('[data-rival-model]').forEach((el) => {
    el.addEventListener('click', (ev) => {
      ev.stopPropagation();
      const slug = (el as HTMLElement).dataset.rivalModel as FighterSlug;
      if (slug) actions.setRivalModel(slug);
    });
  });
  root.querySelectorAll('[data-class]').forEach((el) => {
    el.addEventListener('click', (ev) => {
      ev.stopPropagation();
      const slot = (el as HTMLElement).dataset.slot as
        | 'q'
        | 'e'
        | 'rivalQ'
        | 'rivalE';
      const cls = (el as HTMLElement).dataset.class as MageClass;
      if (slot === 'q') actions.setQ(cls);
      else if (slot === 'e') actions.setE(cls);
      else if (slot === 'rivalQ') actions.setRivalQ(cls);
      else actions.setRivalE(cls);
    });
  });

  root.querySelectorAll('[data-equip-owner][data-equip-slot]').forEach((el) => {
    el.addEventListener('click', (ev) => {
      ev.stopPropagation();
      const owner = (el as HTMLElement).dataset.equipOwner as 'you' | 'rival';
      const slot = (el as HTMLElement).dataset.equipSlot as GearSlot;
      if (owner && slot) actions.openRelicPicker(owner, slot);
    });
  });

  root.querySelectorAll('[data-relic-picker-close]').forEach((el) => {
    el.addEventListener('click', (ev) => {
      ev.stopPropagation();
      actions.closeRelicPicker();
    });
  });

  root.querySelector('#cs-enter')?.addEventListener('click', (ev) => {
    ev.stopPropagation();
    actions.confirm();
  });
  root.querySelector('#char-select-card')?.addEventListener('click', (ev) => {
    ev.stopPropagation();
    // Click empty shell chrome closes picker (not when clicking picker itself)
    const t = ev.target as HTMLElement;
    if (
      t.closest('[data-relic-picker]') ||
      t.closest('[data-equip-owner]')
    ) {
      return;
    }
    actions.closeRelicPicker();
  });

  const seedInput = root.querySelector(
    '[data-map-seed]'
  ) as HTMLInputElement | null;
  seedInput?.addEventListener('input', (ev) => {
    ev.stopPropagation();
    actions.setMapSeed((ev.target as HTMLInputElement).value, { silent: true });
  });
  seedInput?.addEventListener('keydown', (ev) => {
    ev.stopPropagation();
    if (ev.key === 'Enter') {
      ev.preventDefault();
      (ev.target as HTMLInputElement).blur();
    }
  });
  root.querySelector('[data-map-reroll]')?.addEventListener('click', (ev) => {
    ev.stopPropagation();
    actions.setMapSeed(String((Math.random() * 0xffffffff) >>> 0), {
      silent: true,
    });
  });
  root.querySelector('[data-map-training]')?.addEventListener('click', (ev) => {
    ev.stopPropagation();
    actions.loadTrainingRoom();
  });
  root.querySelector('[data-cpu-brain]')?.addEventListener('click', (ev) => {
    ev.stopPropagation();
    const btn = ev.currentTarget as HTMLElement;
    const next = btn.getAttribute('aria-pressed') !== 'true';
    actions.setCpuBrain(next);
  });
}

export function collectedForSlot(
  gearItems: readonly GearItem[],
  slot: GearSlot
): GearItem[] {
  return gearItems.filter((g) => isOwned(g) && itemSlot(g) === slot);
}

export function relicPickerListHtml(
  owner: 'you' | 'rival',
  slot: GearSlot,
  gearItems: readonly GearItem[],
  equippedId: string | null
): string {
  const items = collectedForSlot(gearItems, slot);
  const none = `<button type="button" class="cs-chip cs-chip-gear ${equippedId == null ? 'selected' : ''}" tabindex="-1"
      data-gear-owner="${owner}" data-gear-slot="${slot}" data-gear="none">
      <span class="cs-chip-glyph" aria-hidden="true">○</span>
      <span class="cs-chip-stack">
        <span class="cs-chip-text">Unequipped</span>
        <span class="cs-chip-sub">Clear this slot</span>
      </span>
    </button>`;
  if (items.length === 0) {
    return (
      none +
      `<span class="cs-chip cs-chip-muted">No ${escapeHtml(GEAR_SLOT_LABEL[slot].toLowerCase())} collected</span>`
    );
  }
  return (
    none +
    items
      .map(
        (g) =>
          `<button type="button" class="cs-chip cs-chip-gear ${g.id === equippedId ? 'selected' : ''}" tabindex="-1"
              data-gear-owner="${owner}" data-gear-slot="${slot}" data-gear="${g.id}" title="${escapeAttr(g.bonusText)}">
              <span class="cs-chip-glyph" aria-hidden="true">◆</span>
              <span class="cs-chip-stack">
                <span class="cs-chip-text">${escapeHtml(g.name)}</span>
                <span class="cs-chip-sub">${escapeHtml(g.bonusText)}</span>
              </span>
            </button>`
      )
      .join('')
  );
}

export function bindRelicPickerList(
  listEl: HTMLElement,
  actions: Pick<ShellActions, 'setGearSlot' | 'setRivalGearSlot' | 'closeRelicPicker'>
): void {
  listEl.querySelectorAll('[data-gear]').forEach((el) => {
    el.addEventListener('mousedown', (ev) => ev.preventDefault());
    el.addEventListener('click', (ev) => {
      ev.stopPropagation();
      const owner = (el as HTMLElement).dataset.gearOwner as 'you' | 'rival';
      const slot = (el as HTMLElement).dataset.gearSlot as GearSlot;
      const id = (el as HTMLElement).dataset.gear;
      const next = id === 'none' || !id ? null : id;
      if (!slot) return;
      if (owner === 'rival') actions.setRivalGearSlot(slot, next);
      else actions.setGearSlot(slot, next);
      actions.closeRelicPicker();
    });
  });
}

/** @deprecated use open picker + slots — kept name for CharSelect call sites */
export function rebuildGearRows(
  _root: HTMLElement,
  _gearItems: readonly GearItem[],
  _actions: Pick<ShellActions, 'setGearSlot' | 'setRivalGearSlot'>
): void {
  // Slot buttons are static in the shell; picker lists rebuild on open.
}
