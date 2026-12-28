/**
 * Interplay reaction VFX — placeholders + generated plates (fal).
 */
import * as THREE from 'three';
import type { Reaction } from './types';

export interface VfxSpawn {
  x: number;
  y: number;
  z: number;
  radius?: number;
}

const COLORS: Record<string, number> = {
  boil_pool: 0xff6622,
  chain_splash: 0xbb88ff,
  waterspout: 0x88e0ff,
  bog: 0x556633,
  detonate_patch: 0xff2200,
  smoke_dome: 0xaaaaaa,
  smolder_grave: 0xcc5522,
  phoenix_fail: 0xff8800,
  blackbody_charge: 0xff3300,
  storm_derail: 0xffee66,
  shocked_dead: 0xcc66ff,
  discharge_exit: 0xffff88,
  crow_storm: 0x222222,
  suction_gate: 0xaa66ff,
  black_hole: 0xffcc88,
  cursed_execute: 0x8800aa,
  blackbody: 0xff4400,
  pressure_seal: 0x2288aa,
  waterfall_loop: 0x3399cc,
};

export class InterplayVfx {
  private readonly root: THREE.Group;
  private readonly live: {
    mesh: THREE.Object3D;
    ttl: number;
    spin?: number;
  }[] = [];

  constructor(parent: THREE.Object3D) {
    this.root = new THREE.Group();
    this.root.name = 'interplay-vfx';
    parent.add(this.root);
  }

  clear(): void {
    for (const e of this.live) this.disposeMesh(e.mesh);
    this.live.length = 0;
  }

  tick(dt: number): void {
    const still: typeof this.live = [];
    for (const e of this.live) {
      e.ttl -= dt;
      if (e.spin) e.mesh.rotation.y += e.spin * dt;
      // fade
      e.mesh.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!m.isMesh) return;
        const mat = m.material as THREE.MeshBasicMaterial;
        if (mat && 'opacity' in mat && e.ttl < 0.35) {
          mat.opacity = Math.max(0.05, (mat.opacity ?? 0.4) * 0.92);
        }
      });
      if (e.ttl <= 0) {
        this.disposeMesh(e.mesh);
        continue;
      }
      still.push(e);
    }
    this.live.length = 0;
    this.live.push(...still);
  }

  /** Burst from a reaction + world anchor. */
  pulse(kind: string, at: VfxSpawn, ttl = 1.4): void {
    const color = (COLORS as Record<string, number>)[kind] ?? 0xffffff;
    const r = at.radius ?? 1.4;
    const g = new THREE.Group();
    g.position.set(at.x, at.y + 0.05, at.z);

    // Ground disc (reaction stamp only — live boil uses BoilVfx particles)
    const disc = new THREE.Mesh(
      new THREE.CircleGeometry(r, 32),
      new THREE.MeshBasicMaterial({
        color,
        transparent: true,
        opacity: 0.38,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    disc.rotation.x = -Math.PI / 2;
    g.add(disc);

    // Ring
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(r * 0.72, r, 36),
      new THREE.MeshBasicMaterial({
        color,
        transparent: true,
        opacity: 0.55,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.04;
    g.add(ring);

    // Pillar only for tall reads — storm_derail skipped (tornado already is the column)
    const wantsCol =
      kind === 'waterfall_loop' ||
      kind === 'discharge_exit' ||
      kind === 'cursed_execute' ||
      kind === 'smoke_dome';
    if (wantsCol) {
      const colH = kind === 'smoke_dome' ? 2.4 : 3.2;
      const col = new THREE.Mesh(
        new THREE.CylinderGeometry(r * 0.22, r * 0.35, colH, 10, 1, true),
        new THREE.MeshBasicMaterial({
          color,
          transparent: true,
          opacity: 0.28,
          side: THREE.DoubleSide,
          depthWrite: false,
        })
      );
      col.position.y = colH * 0.5;
      g.add(col);
    }

    this.root.add(g);
    this.live.push({
      mesh: g,
      ttl,
      spin: kind === 'waterspout' || kind === 'bog' ? 2.2 : 0.8,
    });
  }

  pulseReaction(r: Reaction, resolvePos: (id: number) => VfxSpawn | null): void {
    switch (r.kind) {
      case 'boil_pool': {
        const p = resolvePos(r.waterId);
        if (p) this.pulse('boil_pool', { ...p, radius: (p.radius ?? 2) * 0.9 }, 1.8);
        break;
      }
      case 'chain_splash':
        // Bolts + rim crackle spawn in apply; skip green/cyan floor stamp
        break;
      case 'waterspout': {
        // Short light stamp — continuous read is the tornado + lift, not this disc
        const p = resolvePos(r.waterId) ?? resolvePos(r.airId);
        if (p)
          this.pulse(
            'waterspout',
            { ...p, radius: (p.radius ?? 2) * 0.55 },
            0.85
          );
        break;
      }
      case 'bog': {
        const p = resolvePos(r.waterId);
        if (p)
          this.pulse(
            'bog',
            {
              ...p,
              // Match gameplay spill (same as chain splash expand)
              radius: (p.radius ?? 2) * 2.5,
            },
            1.6
          );
        break;
      }
      case 'detonate_patch':
        // No floor disc/ring — spawnDetonateExplosion owns volumetric blast
        // (solid spheres + shell crackle). Flat stamps read as "disk bad".
        break;
      case 'smoke_dome': {
        const p = resolvePos(r.airId);
        if (p) this.pulse('smoke_dome', { ...p, radius: (p.radius ?? 2) * 1.35 }, 2.5);
        break;
      }
      case 'smolder_grave':
        // No floor stamp — smolder owns cracked lava on the death zone;
        // zombie empower is plume-only (smolderRisePlume / igniteRisenInDeath).
        break;
      case 'blackbody_charge': {
        const p = resolvePos(r.fireId);
        this.pulse(
          'blackbody_charge',
          {
            x: p?.x ?? 0,
            y: p?.y ?? 0,
            z: p?.z ?? 0,
            radius: (p?.radius ?? 1.5) * 1.2,
          },
          1.6
        );
        break;
      }
      case 'phoenix_fail':
        // Owned by grave: ash pile → delay → clear → plume re-rise
        break;
      case 'storm_derail':
        // No yellow floor plate / ghost cone — tornado mesh + beginStormDerail
        // punchyBurst already own the electric×air read.
        break;
      case 'shocked_dead':
        // No floor stamp — dressShockedRisen owns fal aura + dual punchy on the unit
        break;
      case 'discharge_exit':
        // Lifecycle: VoidPortalSystem.clear → spawnDischargeExit owns VFX
        break;
      case 'crow_storm': {
        const p = resolvePos(r.airId);
        if (p) this.pulse('crow_storm', { ...p, radius: p.radius ?? 2 }, 1.5);
        break;
      }
      case 'suction_gate': {
        const p = resolvePos(r.airId);
        if (p) this.pulse('suction_gate', p, 1.4);
        break;
      }
      case 'black_hole':
        // VoidPortalSystem owns singularity VFX on rising edge
        break;
      case 'cursed_execute':
        // Lifecycle — void system pulses with foe position
        break;
      default:
        break;
    }
  }

  private disposeMesh(obj: THREE.Object3D): void {
    this.root.remove(obj);
    obj.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh) {
        m.geometry?.dispose();
        const mat = m.material;
        if (Array.isArray(mat)) mat.forEach((x) => x.dispose());
        else (mat as THREE.Material)?.dispose();
      }
    });
  }
}
