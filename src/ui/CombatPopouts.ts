/**
 * Floating combat outcomes (damage / mana / status) projected from fighter heads.
 * Outcomes do NOT go into CombatLog — that is action-only (player vs CPU).
 */
import * as THREE from 'three';
import {
  combatIconGlyph,
  combatIconUrl,
  type CombatIconId,
} from './combatIconCatalog';

export type PopoutKind = 'damage' | 'mana' | 'heal' | 'ward' | 'status';
export type PopoutSide = 'player' | 'enemy';

export interface CombatPopoutSpawn {
  side: PopoutSide;
  kind: PopoutKind;
  /** HP/MP magnitude; status popouts may use 0 and rely on icon. */
  amount?: number;
  /** World anchor (head). If omitted, uses last projected side anchor. */
  world?: THREE.Vector3;
  /** Catalog icon (ward, lift, burn, …). */
  iconId?: CombatIconId;
  /** Extra glyph if no catalog id. */
  glyph?: string;
}

interface LivePop {
  el: HTMLElement;
  world: THREE.Vector3;
  ttl: number;
  maxTtl: number;
  rise: number;
}

const HEAD_Y = 1.65;

export class CombatPopouts {
  readonly root: HTMLElement;
  private live: LivePop[] = [];
  private camera: THREE.Camera | null = null;
  private readonly anchorPlayer = new THREE.Vector3();
  private readonly anchorEnemy = new THREE.Vector3();
  private hasPlayer = false;
  private hasEnemy = false;
  private readonly _ndc = new THREE.Vector3();
  private sideStack: Record<PopoutSide, number> = { player: 0, enemy: 0 };

  constructor(host: HTMLElement) {
    this.root = document.createElement('div');
    this.root.id = 'combat-popouts';
    host.appendChild(this.root);
  }

  dispose(): void {
    this.root.remove();
    this.live = [];
  }

  /**
   * Call each frame after camera/fighter update so popouts track heads.
   */
  setAnchors(
    camera: THREE.Camera,
    playerFeet: THREE.Vector3 | null,
    enemyFeet: THREE.Vector3 | null
  ): void {
    this.camera = camera;
    if (playerFeet) {
      this.anchorPlayer.set(playerFeet.x, playerFeet.y + HEAD_Y, playerFeet.z);
      this.hasPlayer = true;
    } else {
      this.hasPlayer = false;
    }
    if (enemyFeet) {
      this.anchorEnemy.set(enemyFeet.x, enemyFeet.y + HEAD_Y, enemyFeet.z);
      this.hasEnemy = true;
    } else {
      this.hasEnemy = false;
    }
  }

  spawn(opts: CombatPopoutSpawn): void {
    const amount = opts.amount ?? 0;
    if (opts.kind !== 'status' && opts.kind !== 'ward' && !(amount > 0)) return;

    const world = new THREE.Vector3();
    if (opts.world) {
      world.copy(opts.world);
    } else if (opts.side === 'player' && this.hasPlayer) {
      world.copy(this.anchorPlayer);
    } else if (opts.side === 'enemy' && this.hasEnemy) {
      world.copy(this.anchorEnemy);
    } else {
      // No fighter yet — skip rather than fake HUD % chrome
      return;
    }

    // Stack multiple hits same frame slightly upward in world
    const stack = this.sideStack[opts.side]++;
    world.y += stack * 0.22;
    queueMicrotask(() => {
      this.sideStack[opts.side] = Math.max(0, this.sideStack[opts.side] - 1);
    });

    const el = document.createElement('div');
    el.className = `combat-pop combat-pop--${opts.kind} combat-pop--${opts.side}`;

    const iconId = opts.iconId;
    const url = iconId ? combatIconUrl(iconId) : undefined;
    const glyph =
      opts.glyph ?? (iconId ? combatIconGlyph(iconId) : '');
    let iconHtml = '';
    if (url) {
      iconHtml = `<img class="combat-pop-icon" src="${url}" alt="" />`;
    } else if (glyph) {
      iconHtml = `<span class="combat-pop-glyph">${glyph}</span>`;
    }

    const numHtml =
      opts.kind === 'status' && !(amount > 0)
        ? ''
        : `<span class="combat-pop-num">${formatPopAmount(opts.kind, amount)}</span>`;

    el.innerHTML = `${iconHtml}${numHtml}`;
    el.style.opacity = '0';
    this.root.appendChild(el);

    const maxTtl = 0.95;
    this.live.push({ el, world, ttl: maxTtl, maxTtl, rise: 0 });
    this.projectOne(this.live[this.live.length - 1]!);
  }

  update(dt: number): void {
    const still: LivePop[] = [];
    for (const p of this.live) {
      p.ttl -= dt;
      p.rise += dt * 0.9;
      if (p.ttl <= 0) {
        p.el.remove();
        continue;
      }
      p.el.style.opacity = String(Math.max(0, p.ttl / p.maxTtl));
      this.projectOne(p);
      still.push(p);
    }
    this.live = still;
  }

  private projectOne(p: LivePop): void {
    if (!this.camera) return;
    this._ndc.copy(p.world);
    this._ndc.y += p.rise;
    this._ndc.project(this.camera);
    // Behind camera
    if (this._ndc.z > 1) {
      p.el.style.visibility = 'hidden';
      return;
    }
    p.el.style.visibility = 'visible';
    const x = (this._ndc.x * 0.5 + 0.5) * 100;
    const y = (-this._ndc.y * 0.5 + 0.5) * 100;
    p.el.style.left = `${x}%`;
    p.el.style.top = `${y}%`;
  }
}

/** Never show −0; sub-1 amounts keep one decimal. */
export function formatPopAmount(kind: PopoutKind, amount: number): string {
  if (!(amount > 0)) {
    return kind === 'ward' ? 'W' : '';
  }
  const sign = kind === 'heal' ? '+' : '−';
  let body: string;
  if (amount < 1) {
    body = amount.toFixed(1);
  } else {
    body = String(Math.round(amount));
  }
  if (kind === 'mana') return `${sign}${body}MP`;
  if (kind === 'ward') return `${sign}${body}`;
  return `${sign}${body}`;
}
