import {
  BIND_LABELS,
  type BindKey,
  type Bindings,
  allBindKeys,
  applyBindings,
  codeLabel,
  resetBindingsToDefault,
  saveBindingsToCookie,
  snapshotBindings,
} from '../input/bindings';

export interface PauseMenuCallbacks {
  onResume: () => void;
  onSoftReset: () => void;
  onCharSelect: () => void;
}

/** Bind rows grouped the way a player thinks about them. */
const BIND_GROUPS: { title: string; keys: BindKey[] }[] = [
  {
    title: 'Move',
    keys: ['moveForward', 'moveBack', 'moveLeft', 'moveRight'],
  },
  {
    title: 'Body',
    keys: ['jump', 'sprint', 'crouch', 'melee'],
  },
  {
    title: 'Look',
    keys: ['lookLeft', 'lookRight', 'lookUp', 'lookDown'],
  },
];

/**
 * In-match pause overlay: resume / reset / char select + key rebinds (cookie on save).
 * Click handling is delegated once on the panel — render only rewrites HTML.
 */
export class PauseMenu {
  private readonly root: HTMLElement;
  private readonly panel: HTMLElement;
  private cbs: PauseMenuCallbacks | null = null;
  private listening: BindKey | null = null;
  /** Draft map while editing; committed on Save. */
  private draft: Bindings = snapshotBindings();
  private open = false;

  constructor(host: HTMLElement) {
    this.root = document.createElement('div');
    this.root.id = 'pause-menu';
    this.root.className = 'pause-menu hidden';
    this.root.setAttribute('role', 'dialog');
    this.root.setAttribute('aria-modal', 'true');
    this.root.setAttribute('aria-labelledby', 'pause-title');
    this.panel = document.createElement('div');
    this.panel.className = 'pause-card';
    this.root.appendChild(this.panel);
    host.appendChild(this.root);

    this.root.addEventListener('click', (e) => {
      if (e.target === this.root) this.cbs?.onResume();
    });
    // Single delegated handler — never re-bound on render
    this.panel.addEventListener('click', (e) => {
      e.stopPropagation();
      const el = (e.target as HTMLElement | null)?.closest?.(
        '[data-act], [data-bind]'
      ) as HTMLElement | null;
      if (!el) return;

      const act = el.dataset.act;
      if (act === 'resume') {
        this.cbs?.onResume();
        return;
      }
      if (act === 'reset') {
        this.cbs?.onSoftReset();
        return;
      }
      if (act === 'char') {
        this.cbs?.onCharSelect();
        return;
      }
      if (act === 'save-binds') {
        this.saveDraft();
        return;
      }
      if (act === 'defaults') {
        resetBindingsToDefault();
        this.draft = snapshotBindings();
        this.listening = null;
        this.render();
        return;
      }

      const bind = el.dataset.bind as BindKey | undefined;
      if (bind) {
        this.listening = bind;
        this.render();
      }
    });

    this.render();
  }

  setCallbacks(cbs: PauseMenuCallbacks): void {
    this.cbs = cbs;
  }

  get isOpen(): boolean {
    return this.open;
  }

  /** ARCH-014: true while waiting for a rebind keypress. */
  get isRebinding(): boolean {
    return this.open && this.listening != null;
  }

  show(): void {
    this.open = true;
    this.listening = null;
    this.draft = snapshotBindings();
    this.root.classList.remove('hidden');
    this.render();
  }

  hide(): void {
    this.open = false;
    this.listening = null;
    this.root.classList.add('hidden');
  }

  /**
   * While open, capture rebind keydowns. Returns true if consumed.
   * Escape cancels listening or closes pause (caller handles close).
   */
  handleKey(code: string): boolean {
    if (!this.open) return false;
    if (this.listening) {
      if (code === 'Escape') {
        this.listening = null;
        this.render();
        return true;
      }
      if (
        code === 'KeyP' ||
        code === 'Escape' ||
        code.startsWith('Control') ||
        code.startsWith('Alt') ||
        code.startsWith('Meta')
      ) {
        return true;
      }
      for (const k of allBindKeys()) {
        if (k !== this.listening && this.draft[k] === code) {
          this.draft[k] = '';
        }
      }
      this.draft[this.listening] = code;
      this.listening = null;
      this.render();
      return true;
    }
    return false;
  }

  private saveDraft(): void {
    const next = snapshotBindings();
    for (const k of allBindKeys()) {
      const code = this.draft[k];
      if (code) next[k] = code;
    }
    applyBindings(next);
    saveBindingsToCookie();
    this.draft = snapshotBindings();
    this.render();
  }

  private bindRow(k: BindKey): string {
    const listening = this.listening === k;
    const code = this.draft[k] || '—';
    const lab = listening ? 'press key…' : codeLabel(code);
    return `<button type="button" class="pause-bind${listening ? ' listening' : ''}" data-bind="${k}"${listening ? ' aria-pressed="true"' : ''}>
      <span class="pause-bind-label">${BIND_LABELS[k]}</span>
      <kbd class="pause-bind-key">${lab}</kbd>
    </button>`;
  }

  private render(): void {
    const groups = BIND_GROUPS.map((g) => {
      const rows = g.keys.map((k) => this.bindRow(k)).join('');
      return `<div class="pause-bind-group">
        <div class="pause-bind-group-title">${g.title}</div>
        <div class="pause-binds">${rows}</div>
      </div>`;
    }).join('');

    // Any keys not in groups (future-proof)
    const grouped = new Set(BIND_GROUPS.flatMap((g) => g.keys));
    const extra = allBindKeys().filter((k) => !grouped.has(k));
    const extraHtml =
      extra.length > 0
        ? `<div class="pause-bind-group">
            <div class="pause-bind-group-title">Other</div>
            <div class="pause-binds">${extra.map((k) => this.bindRow(k)).join('')}</div>
          </div>`
        : '';

    this.panel.innerHTML = `
      <div class="pause-plate" aria-hidden="true"></div>
      <header class="pause-head">
        <p class="pause-eyebrow">Table held</p>
        <h2 id="pause-title">Paused</h2>
        <p class="pause-sub">Match frozen · click outside or press <kbd>P</kbd> to resume</p>
      </header>

      <div class="pause-actions">
        <button type="button" class="pause-btn primary" data-act="resume">
          <span class="pause-btn-label">Resume</span>
          <kbd>P</kbd>
        </button>
        <button type="button" class="pause-btn" data-act="reset">
          <span class="pause-btn-label">Soft reset</span>
          <span class="pause-btn-hint">same match · clear board</span>
        </button>
        <button type="button" class="pause-btn" data-act="char">
          <span class="pause-btn-label">Character select</span>
          <span class="pause-btn-hint">leave the table</span>
        </button>
      </div>

      <section class="pause-section" aria-label="Keybinds">
        <div class="pause-section-head">
          <span class="pause-section-label">Keybinds</span>
          <span class="pause-section-note">click a row · saves to this browser</span>
        </div>
        <div class="pause-bind-groups">
          ${groups}
          ${extraHtml}
        </div>
        <div class="pause-bind-actions">
          <button type="button" class="pause-btn solid" data-act="save-binds">Save binds</button>
          <button type="button" class="pause-btn ghost" data-act="defaults">Defaults</button>
        </div>
      </section>
    `;
  }
}
