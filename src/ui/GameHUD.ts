import type { Combatant } from '../match/Combatant';
import type { MatchSnapshot } from '../match/MatchState';

export interface HudLoadoutSlot {
  key: string;
  name: string;
  ability: string;
  cooldown: number;
  channeling: boolean;
  color: number;
}

export interface HudModel {
  player: Combatant;
  enemy: Combatant;
  match: MatchSnapshot;
  /** Extra status line under bars. */
  detail?: string;
  summonCount?: { player: number; enemy: number };
  loadout?: [HudLoadoutSlot, HudLoadoutSlot];
  /** Optional labels under You / Rival. */
  playerLabel?: string;
  enemyLabel?: string;
  /** Ward absorb pips 0..max (player). */
  wardAbsorb?: number;
  wardMax?: number;
  wardChanneling?: boolean;
}

/**
 * DOM HUD: dual HP/mana bars, score, phase banner.
 * Writes only when values change (60fps-friendly).
 */
export class GameHUD {
  private readonly root: HTMLElement;
  private readonly pHpFill: HTMLElement;
  private readonly pManaFill: HTMLElement;
  private readonly eHpFill: HTMLElement;
  private readonly eManaFill: HTMLElement;
  private readonly pHpText: HTMLElement;
  private readonly pManaText: HTMLElement;
  private readonly eHpText: HTMLElement;
  private readonly eManaText: HTMLElement;
  private readonly pLabel: HTMLElement;
  private readonly eLabel: HTMLElement;
  private readonly scoreEl: HTMLElement;
  private readonly bannerEl: HTMLElement;
  private readonly detailEl: HTMLElement;
  private readonly summonsEl: HTMLElement;
  private readonly roundEl: HTMLElement;
  private readonly loadoutEl: HTMLElement;
  private readonly wardPipsEl: HTMLElement;

  private lastPLabel = '';
  private lastELabel = '';
  private lastScore = '';
  private lastRound = '';
  private lastSummons = '';
  private lastBanner = '';
  private lastBannerHidden = true;
  private lastDetail = '';
  private lastLoadout = '';
  private lastWard = '';

  constructor(host: HTMLElement) {
    this.root = document.createElement('div');
    this.root.id = 'match-hud';
    this.root.innerHTML = `
      <div class="hud-top">
        <div class="fighter-block fighter-player">
          <div class="fighter-label" data-plabel>You</div>
          <div class="bar hp"><div class="fill" data-php></div><span data-php-t></span></div>
          <div class="bar mana"><div class="fill" data-pmana></div><span data-pmana-t></span></div>
          <div class="ward-pips" data-ward-pips title="Ward absorb (R)"></div>
        </div>
        <div class="score-block">
          <div class="score" data-score>0 — 0</div>
          <div class="round" data-round>Round 1</div>
          <div class="summons" data-summons></div>
        </div>
        <div class="fighter-block fighter-enemy">
          <div class="fighter-label" data-elabel>Rival</div>
          <div class="bar hp"><div class="fill" data-ehp></div><span data-ehp-t></span></div>
          <div class="bar mana"><div class="fill" data-emana></div><span data-emana-t></span></div>
        </div>
      </div>
      <div class="hud-loadout" data-loadout></div>
      <div class="hud-banner hidden" data-banner></div>
      <div class="hud-detail" data-detail></div>
    `;
    host.appendChild(this.root);

    this.pHpFill = this.root.querySelector('[data-php]')!;
    this.pManaFill = this.root.querySelector('[data-pmana]')!;
    this.eHpFill = this.root.querySelector('[data-ehp]')!;
    this.eManaFill = this.root.querySelector('[data-emana]')!;
    this.pHpText = this.root.querySelector('[data-php-t]')!;
    this.pManaText = this.root.querySelector('[data-pmana-t]')!;
    this.eHpText = this.root.querySelector('[data-ehp-t]')!;
    this.eManaText = this.root.querySelector('[data-emana-t]')!;
    this.pLabel = this.root.querySelector('[data-plabel]')!;
    this.eLabel = this.root.querySelector('[data-elabel]')!;
    this.scoreEl = this.root.querySelector('[data-score]')!;
    this.bannerEl = this.root.querySelector('[data-banner]')!;
    this.detailEl = this.root.querySelector('[data-detail]')!;
    this.summonsEl = this.root.querySelector('[data-summons]')!;
    this.roundEl = this.root.querySelector('[data-round]')!;
    this.loadoutEl = this.root.querySelector('[data-loadout]')!;
    this.wardPipsEl = this.root.querySelector('[data-ward-pips]')!;
  }

  render(m: HudModel): void {
    const { player, enemy, match } = m;

    const pLab = m.playerLabel ?? 'You';
    if (pLab !== this.lastPLabel) {
      this.lastPLabel = pLab;
      this.pLabel.textContent = pLab;
    }
    const eLab = m.enemyLabel ?? 'Rival';
    if (eLab !== this.lastELabel) {
      this.lastELabel = eLab;
      this.eLabel.textContent = eLab;
    }

    setBar(this.pHpFill, this.pHpText, player.hp, player.maxHp, 'HP');
    setBar(this.pManaFill, this.pManaText, player.mana, player.maxMana, 'MP');
    setBar(this.eHpFill, this.eHpText, enemy.hp, enemy.maxHp, 'HP');
    setBar(this.eManaFill, this.eManaText, enemy.mana, enemy.maxMana, 'MP');
    this.renderWardPipsDirty(
      m.wardAbsorb ?? 0,
      m.wardMax ?? 10,
      m.wardChanneling === true
    );

    const score = `${match.playerScore} — ${match.enemyScore}`;
    if (score !== this.lastScore) {
      this.lastScore = score;
      this.scoreEl.textContent = score;
    }
    const round = `Round ${match.round} · first to ${match.roundsToWin}`;
    if (round !== this.lastRound) {
      this.lastRound = round;
      this.roundEl.textContent = round;
    }
    const summons = m.summonCount
      ? `Summons ${m.summonCount.player}/${m.summonCount.enemy}`
      : '';
    if (summons !== this.lastSummons) {
      this.lastSummons = summons;
      this.summonsEl.textContent = summons;
    }

    const banner = bannerFor(match) ?? '';
    if (banner !== this.lastBanner) {
      this.lastBanner = banner;
      this.bannerEl.textContent = banner;
    }
    const hideBanner = !banner;
    if (hideBanner !== this.lastBannerHidden) {
      this.lastBannerHidden = hideBanner;
      this.bannerEl.classList.toggle('hidden', hideBanner);
    }

    const detail = m.detail ?? '';
    if (detail !== this.lastDetail) {
      this.lastDetail = detail;
      this.detailEl.textContent = detail;
    }

    this.renderLoadoutDirty(m.loadout);
  }

  setVisible(v: boolean): void {
    this.root.style.display = v ? '' : 'none';
  }

  private renderWardPipsDirty(
    absorb: number,
    max: number,
    channeling: boolean
  ): void {
    const n = Math.max(1, Math.min(12, Math.floor(max)));
    const filled = Math.max(0, Math.min(n, Math.floor(absorb + 1e-6)));
    const partial = absorb - filled > 0.05 ? 1 : 0;
    const key = `${n}|${filled}|${partial}|${channeling ? 1 : 0}`;
    if (key === this.lastWard) return;
    this.lastWard = key;

    this.wardPipsEl.classList.toggle('channeling', channeling);
    this.wardPipsEl.classList.toggle('empty', filled <= 0 && !channeling);
    let html = '';
    for (let i = 0; i < n; i++) {
      let cls = 'ward-pip';
      if (i < filled) cls += ' on';
      else if (i === filled && partial) cls += ' partial';
      html += `<span class="${cls}"></span>`;
    }
    this.wardPipsEl.innerHTML = html;
    this.wardPipsEl.title = `Ward ${absorb.toFixed(0)}/${n}${channeling ? ' · charging' : ''}`;
  }

  private renderLoadoutDirty(
    loadout: [HudLoadoutSlot, HudLoadoutSlot] | undefined
  ): void {
    if (!loadout) {
      if (this.lastLoadout !== '') {
        this.lastLoadout = '';
        this.loadoutEl.innerHTML = '';
      }
      return;
    }
    // Quantize CD to 0.1s so we don't thrash innerHTML every frame
    const key = loadout
      .map(
        (s) =>
          `${s.key}|${s.ability}|${s.channeling ? 1 : 0}|${s.cooldown > 0.05 ? s.cooldown.toFixed(1) : '0'}|${s.color}`
      )
      .join(';');
    if (key === this.lastLoadout) return;
    this.lastLoadout = key;

    this.loadoutEl.innerHTML = loadout
      .map((slot) => {
        const col = `#${slot.color.toString(16).padStart(6, '0')}`;
        const cd =
          slot.cooldown > 0.05
            ? `<span class="lo-cd">${slot.cooldown.toFixed(1)}s</span>`
            : '';
        const ch = slot.channeling ? ' channeling' : '';
        return `<div class="lo-slot${ch}" style="--lo:${col}">
            <kbd>${slot.key}</kbd>
            <div class="lo-text">
              <div class="lo-name">${slot.ability}</div>
              <div class="lo-class">${slot.name}</div>
            </div>
            ${cd}
          </div>`;
      })
      .join('');
  }
}

function setBar(
  fill: HTMLElement,
  text: HTMLElement,
  value: number,
  max: number,
  label: string
): void {
  const pct = max > 0 ? Math.max(0, Math.min(1, value / max)) : 0;
  // 0.5% steps — bar motion without style thrash
  const w = `${(Math.round(pct * 200) / 2).toFixed(1)}%`;
  if (fill.style.width !== w) fill.style.width = w;
  const t = `${label} ${Math.ceil(value)}/${max}`;
  if (text.textContent !== t) text.textContent = t;
}

function bannerFor(match: MatchSnapshot): string | null {
  switch (match.phase) {
    case 'round_end': {
      const who = match.lastDefeated === 'player' ? 'You dropped' : 'Rival dropped';
      return `${who} · ${match.playerScore}–${match.enemyScore}`;
    }
    case 'respawning':
      return `Next round in ${Math.ceil(match.respawnCountdown)}…`;
    case 'match_end':
      return match.winner === 'player' ? 'Match won' : 'Match lost';
    case 'menu':
      return null;
    default:
      return null;
  }
}
