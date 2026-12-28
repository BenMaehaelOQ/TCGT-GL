/**
 * Air + Death crow flock — 7-frame fal wing cycle.
 * Orbit tornado by default; when hunt is armed (foe entered column), birds
 * peel off and home on the foe (Swain-style ravens). On touch → peck event.
 *
 * Pathing is deliberately de-synced: layered radii/heights, elliptical
 * orbits, reverse flyers, and per-bird hunt aim offsets so they never
 * read as one black ball.
 */
import * as THREE from 'three';
import {
  CROW_LOOP_FPS,
  CROW_LOOP_FRAMES,
  loadCrowLoopTextures,
} from './vfxAssets';
import { INTERPLAY } from './interplay/balance';

export interface CrowFlock {
  group: THREE.Group;
  /**
   * @param hunt when true, birds leave orbit and chase foeWorld
   * @param foeWorld foe feet in world space (required for hunt)
   * @returns peck hits this frame (world-space contact points)
   */
  tick(
    dt: number,
    opts?: { hunt?: boolean; foeWorld?: THREE.Vector3 }
  ): CrowPeckHit[];
  dispose(root: THREE.Object3D): void;
}

export interface CrowPeckHit {
  x: number;
  y: number;
  z: number;
}

type BirdMode = 'orbit' | 'hunt' | 'return';

interface Bird {
  sprite: THREE.Sprite;
  angle: number;
  /** Base orbital radius as fraction of tornado r. */
  orbitFrac: number;
  /** Ellipse stretch on XZ (keeps paths from stacking). */
  ellipseX: number;
  ellipseZ: number;
  /** +1 or −1 orbit direction. */
  dir: number;
  heightFrac: number;
  /** Angular speed (rad/s). */
  speed: number;
  /** Secondary phase for height / radius wobble. */
  wobblePhase: number;
  wobbleFreq: number;
  radiusWobble: number;
  animT: number;
  animOff: number;
  bobAmp: number;
  bobFreq: number;
  size: number;
  frame: number;
  mode: BirdMode;
  /** One peck per hunt engagement (not a machine gun). */
  hasPecked: boolean;
  /** Stagger peel into hunt (seconds). */
  peelDelay: number;
  peelT: number;
  /** Hunt approach / harass personality. */
  huntSpeedMult: number;
  harassR: number;
  harassSpin: number;
  aimYaw: number;
  aimPitch: number;
  /** How hard they bank while approaching (curved dive). */
  bank: number;
  home: THREE.Vector3;
  pos: THREE.Vector3;
}

const CROW_N = 5;
const FRAME_N = CROW_LOOP_FRAMES.length;
const FRAME_DT = 1 / CROW_LOOP_FPS;

const _foeLocal = new THREE.Vector3();
const _worldHit = new THREE.Vector3();
const _to = new THREE.Vector3();
const _side = new THREE.Vector3();
const _aim = new THREE.Vector3();

/**
 * Flock parented to tornado mesh (local space).
 * Hunt converts foe world → local each frame.
 */
export function createCrowFlock(
  hostMesh: THREE.Object3D,
  getRadius: () => number,
  getHeight?: () => number
): CrowFlock {
  const group = new THREE.Group();
  group.name = 'crow-flock';
  hostMesh.add(group);

  const birds: Bird[] = [];
  let frameMats: THREE.SpriteMaterial[] | null = null;
  let ready = false;

  // Spread seeds so 5 birds occupy distinct bands (not random clump)
  const radiusBands = [0.48, 0.68, 0.88, 1.05, 1.22];
  // Stay above head height (~1.7m) even with bob on a ~4.5–5.5m pillar
  const heightBands = [0.48, 0.58, 0.68, 0.8, 0.92];

  for (let i = 0; i < CROW_N; i++) {
    const mat = new THREE.SpriteMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      depthTest: true,
      alphaTest: 0.05,
      blending: THREE.NormalBlending,
    });
    const sprite = new THREE.Sprite(mat);
    sprite.visible = false;
    sprite.scale.setScalar(0.9);
    group.add(sprite);

    // Even angular spacing + jitter — not the same spoke
    const angle =
      (i / CROW_N) * Math.PI * 2 +
      (Math.random() - 0.5) * 0.55 +
      i * 0.17;
    const dir = i % 2 === 0 ? 1 : -1;
    const bird: Bird = {
      sprite,
      angle,
      orbitFrac: radiusBands[i]! + (Math.random() - 0.5) * 0.08,
      ellipseX: 0.78 + Math.random() * 0.45,
      ellipseZ: 0.78 + Math.random() * 0.45,
      dir,
      heightFrac: heightBands[i]! + (Math.random() - 0.5) * 0.04,
      // Distinct angular rates (some slow high, some fast low)
      speed: (1.1 + i * 0.45 + Math.random() * 0.35) * dir,
      wobblePhase: Math.random() * Math.PI * 2,
      wobbleFreq: 0.7 + Math.random() * 1.4,
      radiusWobble: 0.06 + Math.random() * 0.12,
      animT: 0,
      animOff: Math.random() * FRAME_N * FRAME_DT,
      bobAmp: 0.16 + Math.random() * 0.18,
      bobFreq: 3.5 + Math.random() * 4.5,
      size: 0.9 + Math.random() * 0.55,
      frame: i % FRAME_N,
      mode: 'orbit',
      hasPecked: false,
      peelDelay: 0.05 + i * 0.14 + Math.random() * 0.08,
      peelT: 0,
      huntSpeedMult: 0.75 + Math.random() * 0.55,
      harassR:
        INTERPLAY.crowHarassOrbit * (0.7 + i * 0.35 + Math.random() * 0.25),
      harassSpin: (2.4 + Math.random() * 3.2) * (i % 2 === 0 ? 1 : -1),
      aimYaw: (i / CROW_N) * Math.PI * 2 + Math.random() * 0.8,
      aimPitch: -0.2 + Math.random() * 0.9,
      bank: 0.35 + Math.random() * 0.65,
      home: new THREE.Vector3(),
      pos: new THREE.Vector3(),
    };
    birds.push(bird);
  }

  void loadCrowLoopTextures()
    .then((textures) => {
      frameMats = textures.map(
        (map) =>
          new THREE.SpriteMaterial({
            map,
            color: 0xffffff,
            transparent: true,
            opacity: 1,
            depthWrite: false,
            depthTest: true,
            alphaTest: 0.05,
            blending: THREE.NormalBlending,
          })
      );
      for (const b of birds) {
        b.sprite.material = frameMats[b.frame % FRAME_N]!;
        b.sprite.visible = true;
      }
      ready = true;
    })
    .catch(() => {
      /* tests / missing textures */
    });

  function orbitSlot(
    b: Bird,
    orbitR: number,
    colH: number,
    out: THREE.Vector3
  ): void {
    const wob = Math.sin(b.animT * b.wobbleFreq + b.wobblePhase);
    const r =
      orbitR * b.orbitFrac * (1 + b.radiusWobble * wob);
    // Slight figure-8 / lean via second harmonic on angle
    const a = b.angle + 0.18 * Math.sin(b.angle * 2 + b.wobblePhase);
    const x = Math.cos(a) * r * b.ellipseX;
    const z = Math.sin(a) * r * b.ellipseZ;
    const y = Math.min(
      colH * 0.95 - 1e-3,
      Math.max(
        1.7,
        colH * b.heightFrac +
          Math.sin(b.animT * b.bobFreq + b.wobblePhase) * b.bobAmp +
          wob * 0.12
      )
    );
    out.set(x, y, z);
  }

  // Seed positions so first frame isn't a stack
  {
    const r0 = 2.5;
    const h0 = Math.max(getHeight?.() ?? 4.5, 3.2);
    for (const b of birds) {
      orbitSlot(b, r0, h0, b.home);
      b.pos.copy(b.home);
      b.sprite.position.copy(b.pos);
    }
  }

  return {
    group,
    tick(dt: number, opts?: { hunt?: boolean; foeWorld?: THREE.Vector3 }) {
      const hits: CrowPeckHit[] = [];
      const orbitR = Math.max(getRadius() * 0.95, 1.2);
      const colH = Math.max(getHeight?.() ?? 4.5, 3.2);
      const cycle = FRAME_N * FRAME_DT;
      const huntOn = !!opts?.hunt && !!opts.foeWorld;
      const baseHunt = INTERPLAY.crowHuntSpeed;
      const hitR = INTERPLAY.crowHitRadius;

      let foeLocal: THREE.Vector3 | null = null;
      if (huntOn && opts?.foeWorld) {
        foeLocal = _foeLocal.copy(opts.foeWorld);
        hostMesh.worldToLocal(foeLocal);
        foeLocal.y += 1.15;
      }

      // Hunt ended → allow a fresh one-peck each next engagement
      if (!huntOn) {
        for (const b of birds) {
          if (b.mode === 'orbit') b.hasPecked = false;
        }
      }

      for (let i = 0; i < birds.length; i++) {
        const b = birds[i]!;
        b.angle += b.speed * dt;
        b.animT += dt;
        const tAnim = (b.animT + b.animOff) % cycle;
        const frame = Math.floor(tAnim / FRAME_DT) % FRAME_N;

        if (ready && frameMats && frame !== b.frame) {
          b.frame = frame;
          b.sprite.material = frameMats[frame]!;
        }

        orbitSlot(b, orbitR, colH, b.home);

        if (huntOn && foeLocal) {
          // Only unspent birds dive; spent ones stay on orbit (or finish return)
          if (b.mode === 'orbit' && !b.hasPecked) {
            b.peelT += dt;
            if (b.peelT >= b.peelDelay) b.mode = 'hunt';
          }
        } else {
          b.peelT = 0;
          if (b.mode === 'hunt') b.mode = 'return';
        }

        let faceX = Math.cos(b.angle);

        if (b.mode === 'orbit') {
          // Soft follow home — tiny lag keeps paths organic
          b.pos.lerp(b.home, Math.min(1, dt * (5.5 + i * 0.4)));
          faceX = -Math.sin(b.angle) * b.dir;
        } else if (b.mode === 'hunt' && foeLocal) {
          // Dive at a personal aim offset, then one peck → return
          const aimR = 0.2 + (i % 3) * 0.15;
          _aim.set(
            foeLocal.x + Math.cos(b.aimYaw) * aimR,
            foeLocal.y + b.aimPitch * 0.4,
            foeLocal.z + Math.sin(b.aimYaw) * aimR
          );

          _to.copy(_aim).sub(b.pos);
          const distAim = _to.length();
          const distFoe = b.pos.distanceTo(foeLocal);

          if (distAim > 1e-3) _to.multiplyScalar(1 / distAim);
          _side.set(-_to.z, 0, _to.x).multiplyScalar(b.bank);
          const speed = baseHunt * b.huntSpeedMult;
          b.pos.addScaledVector(_to, speed * dt);
          b.pos.addScaledVector(_side, speed * 0.3 * dt);
          b.aimYaw += dt * 0.4 * b.dir;
          faceX = _to.x;

          // Single peck per bird per hunt, then peel home
          if (!b.hasPecked && distFoe <= hitR) {
            b.hasPecked = true;
            b.mode = 'return';
            _worldHit.copy(b.pos);
            hostMesh.localToWorld(_worldHit);
            hits.push({ x: _worldHit.x, y: _worldHit.y, z: _worldHit.z });
            _to.copy(b.pos).sub(foeLocal);
            if (_to.lengthSq() > 1e-6) {
              _to.normalize();
              b.pos.addScaledVector(_to, 0.45);
            }
          }
        } else {
          // Return on a slightly curved path to home slot
          _to.copy(b.home).sub(b.pos);
          const d = _to.length();
          if (d < 0.25) {
            b.mode = 'orbit';
            b.pos.copy(b.home);
            // Ready for next hunt only after fully home and hunt dropped
            if (!huntOn) b.hasPecked = false;
          } else {
            _to.multiplyScalar(1 / d);
            _side.set(-_to.z, 0, _to.x).multiplyScalar(0.25 * b.dir);
            const speed = baseHunt * 0.8 * b.huntSpeedMult;
            b.pos.addScaledVector(_to, speed * dt);
            b.pos.addScaledVector(_side, speed * 0.2 * dt);
            faceX = _to.x;
          }
        }

        b.sprite.position.copy(b.pos);
        const s =
          b.size * (0.94 + Math.sin((tAnim * Math.PI * 2) / cycle) * 0.06);
        b.sprite.scale.set(s * (faceX >= 0 ? 1 : -1), s, 1);
      }

      return hits;
    },
    dispose(_root: THREE.Object3D) {
      hostMesh.remove(group);
      for (const b of birds) {
        const mat = b.sprite.material as THREE.SpriteMaterial;
        if (!mat.map) mat.dispose();
      }
      if (frameMats) {
        for (const m of frameMats) m.dispose();
        frameMats = null;
      }
      birds.length = 0;
    },
  };
}
