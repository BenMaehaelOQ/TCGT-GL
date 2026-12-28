import * as THREE from 'three';
import { fireballDamage } from './elementInteractions';
import type { ClassDef } from '../ability/AbilityCatalog';
import type { Fireball } from '../ability/abilityTypes';
import type { AbilityRuntime } from '../ability/AbilityRuntime';
import type { FieldZoneSystem } from './FieldZoneSystem';
import { fireImpactPlume } from './firePatch';
import {
  firstBlockingPoolWall,
  projectOntoOuterRim,
} from './poolWall';

/**
 * Fireball projectiles + impact fire patches.
 */
export class FireballSystem {
  private fireballs: Fireball[] = [];
  private readonly rt: AbilityRuntime;
  private readonly zones: FieldZoneSystem;
  /** Peer pool walls (FieldWorld) — rims block projectiles too. */
  private worldWalls: (() => ReturnType<FieldZoneSystem['getPoolWalls']>) | null =
    null;
  private readonly _prev = new THREE.Vector3();
  private readonly _impact = new THREE.Vector3();

  constructor(rt: AbilityRuntime, zones: FieldZoneSystem) {
    this.rt = rt;
    this.zones = zones;
  }

  /** ARCH-018: peer walls from FieldWorld. */
  wireWorldWalls(
    fn: () => ReturnType<FieldZoneSystem['getPoolWalls']>
  ): void {
    this.worldWalls = fn;
  }

  clear(): void {
    for (const f of this.fireballs) this.rt.dispose(f.mesh);
    this.fireballs = [];
  }

  /**
   * Spawn fireball toward target. Mana cost handled by caller.
   * @param frac charge 0..1
   */
  spawn(def: ClassDef, target: THREE.Vector3, frac: number): boolean {
    if (!this.rt.cbs) return false;
    if (def.spell.system !== 'fireball') return false;
    const spell = def.spell;
    const dmg = fireballDamage(frac);
    const origin = this.rt.cbs.casterPos().clone();
    origin.y += 1.25;
    const aim = target.clone();
    aim.y = Math.max(aim.y, origin.y - 0.1);
    const to = aim.sub(origin);
    const flatDist = Math.hypot(to.x, to.z);
    if (flatDist < 0.4) to.set(0, 0.2, -1);
    const speed = 11 + frac * 4;
    const flightT = Math.max(0.35, flatDist / speed);
    const g = 14;
    const loft = (0.5 * g * flightT) / 2 + Math.min(2.2, flatDist * 0.08);
    const dir = new THREE.Vector3(to.x, 0, to.z);
    if (dir.lengthSq() < 1e-6) dir.set(0, 0, -1);
    dir.normalize().multiplyScalar(speed);
    dir.y = loft;
    const r = 0.22 + frac * 0.38;

    const group = new THREE.Group();
    group.position.copy(origin);

    const core = new THREE.Mesh(
      new THREE.SphereGeometry(r * 0.42, 20, 16),
      new THREE.MeshBasicMaterial({
        color: 0xfff6c8,
        transparent: true,
        opacity: 1,
        depthWrite: false,
      })
    );
    group.add(core);

    const shell = new THREE.Mesh(
      new THREE.SphereGeometry(r, 20, 16),
      new THREE.MeshBasicMaterial({
        color: 0xff5520,
        transparent: true,
        opacity: 0.5,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      })
    );
    group.add(shell);

    const glow = new THREE.Mesh(
      new THREE.SphereGeometry(r * 1.55, 16, 12),
      new THREE.MeshBasicMaterial({
        color: 0xff3300,
        transparent: true,
        opacity: 0.18,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      })
    );
    group.add(glow);

    // Lean particles — 72+40 × N balls was a major sim CPU tax
    const EMBER_N = 24;
    const emberPos = new Float32Array(EMBER_N * 3);
    const emberAges = new Float32Array(EMBER_N);
    for (let i = 0; i < EMBER_N; i++) emberAges[i] = i / EMBER_N;
    const emberGeo = new THREE.BufferGeometry();
    emberGeo.setAttribute('position', new THREE.BufferAttribute(emberPos, 3));
    const embers = new THREE.Points(
      emberGeo,
      new THREE.PointsMaterial({
        color: 0xffcc44,
        size: 0.14 + frac * 0.16,
        transparent: true,
        opacity: 0.95,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        sizeAttenuation: true,
      })
    );
    group.add(embers);

    const SMOKE_N = 12;
    const smokePos = new Float32Array(SMOKE_N * 3);
    const smokeAges = new Float32Array(SMOKE_N);
    for (let i = 0; i < SMOKE_N; i++) smokeAges[i] = i / SMOKE_N;
    const smokeGeo = new THREE.BufferGeometry();
    smokeGeo.setAttribute('position', new THREE.BufferAttribute(smokePos, 3));
    const smoke = new THREE.Points(
      smokeGeo,
      new THREE.PointsMaterial({
        color: 0x3a2218,
        size: 0.36 + frac * 0.3,
        transparent: true,
        opacity: 0.45,
        depthWrite: false,
        sizeAttenuation: true,
      })
    );
    group.add(smoke);

    this.rt.root.add(group);
    this.fireballs.push({
      mesh: group,
      core,
      shell,
      embers,
      smoke,
      light: null,
      vel: dir,
      damage: dmg,
      patchR: spell.patchRadius * (0.7 + 0.5 * frac),
      patchTtl: spell.patchTtl * (1 + frac * 0.5),
      alive: true,
      age: 0,
      emberAges,
      smokeAges,
      radius: r,
    });
    this.rt.cbs.toast(`Fireball ${dmg.toFixed(0)}`);
    return true;
  }

  tick(dt: number): void {
    this.tickFireballs(dt);
  }

  tickFireballs(dt: number): void {
    const still: Fireball[] = [];
    // Walls once per tick — not once per ball
    const walls = [
      ...this.zones.getPoolWalls(),
      ...(this.worldWalls?.() ?? []),
    ];
    const foe = this.rt.cbs?.foePos();
    for (const f of this.fireballs) {
      if (!f.alive) continue;
      f.age += dt;
      // Ballistic arc — hold loft a beat, then gravity
      const g = f.age < 0.08 ? 4 : 14;
      f.vel.y -= g * dt;
      this._prev.copy(f.mesh.position);
      f.mesh.position.addScaledVector(f.vel, dt);

      const hitWall =
        walls.length > 0
          ? firstBlockingPoolWall(this._prev, f.mesh.position, walls)
          : null;
      if (hitWall) {
        // Project impact onto outer rim so patch doesn't spawn in the bowl
        const rim = projectOntoOuterRim(
          f.mesh.position.x,
          f.mesh.position.y,
          f.mesh.position.z,
          hitWall
        );
        this._impact.set(rim.x, rim.y, rim.z);
        this.rt.snapFloor(this._impact);
        f.mesh.position.copy(this._impact);
        this.spawnImpactBurst(this._impact, f.patchR * 0.7);
        fireImpactPlume(this.rt.root, this._impact, f.patchR * 0.65, 1.0);
        this.zones.pushFirePatch(
          this._impact,
          f.patchR * 0.65,
          f.patchTtl * 0.7
        );
        this.rt.dispose(f.mesh);
        f.alive = false;
        this.rt.cbs?.toast('Fireball · pool wall');
        continue;
      }

      // Spin / pulse core + shell
      f.core.rotation.x += dt * 10;
      f.core.rotation.y += dt * 14;
      const pulse = 1 + Math.sin(f.age * 16) * 0.14;
      f.core.scale.setScalar(pulse);
      f.shell.scale.setScalar(1 + Math.sin(f.age * 11 + 1) * 0.1);
      if (f.light) {
        f.light.intensity = 2 + Math.sin(f.age * 20) * 0.7 + f.radius;
      }

      // Embers: fast recycle, drift opposite velocity + slight rise
      this.tickFireParticles(
        f.embers,
        f.emberAges,
        f.vel,
        dt,
        3.6,
        f.radius * 0.55,
        0.55,
        0.04
      );
      const emberMat = f.embers.material as THREE.PointsMaterial;
      emberMat.opacity = 0.85 + Math.sin(f.age * 12) * 0.12;
      emberMat.size = (0.1 + f.radius * 0.35) * (1 + Math.sin(f.age * 9) * 0.15);

      // Smoke: slower, rises more, wider spread
      this.tickFireParticles(
        f.smoke,
        f.smokeAges,
        f.vel,
        dt,
        1.4,
        f.radius * 1.1,
        0.9,
        0.08
      );
      const smokeMat = f.smoke.material as THREE.PointsMaterial;
      smokeMat.opacity = 0.35 + Math.sin(f.age * 5) * 0.08;

      let hit = false;
      if (foe && f.mesh.position.distanceTo(foe) < 1.2) {
        this.rt.cbs!.onDamageFoeHp(f.damage);
        hit = true;
      }
      const groundY = this.rt.floorY(f.mesh.position.x, f.mesh.position.z) ?? 0;
      if (hit || f.mesh.position.y <= groundY + 0.2) {
        this._impact.copy(f.mesh.position);
        this.rt.snapFloor(this._impact);
        this.spawnImpactBurst(this._impact, f.patchR);
        fireImpactPlume(
          this.rt.root,
          this._impact,
          f.patchR,
          1.15 + f.damage / 30
        );
        this.zones.pushFirePatch(this._impact, f.patchR, f.patchTtl);
        this.rt.dispose(f.mesh);
        f.alive = false;
        continue;
      }
      still.push(f);
    }
    this.fireballs = still;
  }

  /** Age/recycle local-space particle cloud attached to fireball group. */
  tickFireParticles(
    pts: THREE.Points,
    ages: Float32Array,
    vel: THREE.Vector3,
    dt: number,
    ageRate: number,
    spawnR: number,
    rise: number,
    jitter: number
  ): void {
    const posAttr = pts.geometry.getAttribute('position') as THREE.BufferAttribute;
    const n = ages.length;
    for (let i = 0; i < n; i++) {
      ages[i]! += dt * ageRate;
      if (ages[i]! >= 1) {
        ages[i] = Math.random() * 0.15;
        posAttr.setXYZ(
          i,
          (Math.random() - 0.5) * spawnR,
          (Math.random() - 0.5) * spawnR * 0.6,
          (Math.random() - 0.5) * spawnR
        );
      } else {
        const ox = posAttr.getX(i);
        const oy = posAttr.getY(i);
        const oz = posAttr.getZ(i);
        // Trail behind flight direction (local ≈ world while group unrotated)
        posAttr.setXYZ(
          i,
          ox - vel.x * dt * 0.1 + (Math.random() - 0.5) * jitter,
          oy - vel.y * dt * 0.1 + rise * dt,
          oz - vel.z * dt * 0.1 + (Math.random() - 0.5) * jitter
        );
      }
    }
    posAttr.needsUpdate = true;
  }

  spawnImpactBurst(pos: THREE.Vector3, radius: number): void {
    // Layer 1: bright embers
    const EMBER = 48;
    const emberPos = new Float32Array(EMBER * 3);
    const emberVel: THREE.Vector3[] = [];
    for (let i = 0; i < EMBER; i++) {
      const th = Math.random() * Math.PI * 2;
      const ph = Math.random() * Math.PI * 0.55;
      const sp = 3 + Math.random() * 6;
      emberVel.push(
        new THREE.Vector3(
          Math.cos(th) * Math.sin(ph) * sp,
          Math.cos(ph) * sp * 1.1,
          Math.sin(th) * Math.sin(ph) * sp
        )
      );
      emberPos[i * 3] = pos.x;
      emberPos[i * 3 + 1] = pos.y + 0.15;
      emberPos[i * 3 + 2] = pos.z;
    }
    const emberGeo = new THREE.BufferGeometry();
    emberGeo.setAttribute('position', new THREE.BufferAttribute(emberPos, 3));
    const embers = new THREE.Points(
      emberGeo,
      new THREE.PointsMaterial({
        color: 0xffdd55,
        size: 0.2 + radius * 0.04,
        transparent: true,
        opacity: 1,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        sizeAttenuation: true,
      })
    );
    this.rt.root.add(embers);

    // Layer 2: dark smoke puff
    const SMOKE = 28;
    const smokePos = new Float32Array(SMOKE * 3);
    const smokeVel: THREE.Vector3[] = [];
    for (let i = 0; i < SMOKE; i++) {
      const th = Math.random() * Math.PI * 2;
      const sp = 0.8 + Math.random() * 1.8;
      smokeVel.push(
        new THREE.Vector3(
          Math.cos(th) * sp,
          1.2 + Math.random() * 2,
          Math.sin(th) * sp
        )
      );
      smokePos[i * 3] = pos.x + (Math.random() - 0.5) * 0.3;
      smokePos[i * 3 + 1] = pos.y + 0.1;
      smokePos[i * 3 + 2] = pos.z + (Math.random() - 0.5) * 0.3;
    }
    const smokeGeo = new THREE.BufferGeometry();
    smokeGeo.setAttribute('position', new THREE.BufferAttribute(smokePos, 3));
    const smoke = new THREE.Points(
      smokeGeo,
      new THREE.PointsMaterial({
        color: 0x2a1810,
        size: 0.45 + radius * 0.08,
        transparent: true,
        opacity: 0.55,
        depthWrite: false,
        sizeAttenuation: true,
      })
    );
    this.rt.root.add(smoke);

    // Flash light
    const flash = new THREE.PointLight(0xff8800, 4 + radius, 12, 2);
    flash.position.copy(pos);
    flash.position.y += 0.4;
    this.rt.root.add(flash);

    let t = 0;
    const step = (frameDt: number) => {
      t += frameDt;
      const eAttr = embers.geometry.getAttribute(
        'position'
      ) as THREE.BufferAttribute;
      for (let i = 0; i < EMBER; i++) {
        const v = emberVel[i]!;
        v.y -= 12 * frameDt;
        eAttr.setXYZ(
          i,
          eAttr.getX(i) + v.x * frameDt,
          eAttr.getY(i) + v.y * frameDt,
          eAttr.getZ(i) + v.z * frameDt
        );
      }
      eAttr.needsUpdate = true;
      (embers.material as THREE.PointsMaterial).opacity = Math.max(
        0,
        1 - t / 0.65
      );
      (embers.material as THREE.PointsMaterial).size =
        (0.2 + radius * 0.04) * (1 - t * 0.7);

      const sAttr = smoke.geometry.getAttribute(
        'position'
      ) as THREE.BufferAttribute;
      for (let i = 0; i < SMOKE; i++) {
        const v = smokeVel[i]!;
        v.multiplyScalar(1 - 1.2 * frameDt);
        sAttr.setXYZ(
          i,
          sAttr.getX(i) + v.x * frameDt,
          sAttr.getY(i) + v.y * frameDt,
          sAttr.getZ(i) + v.z * frameDt
        );
      }
      sAttr.needsUpdate = true;
      (smoke.material as THREE.PointsMaterial).opacity = Math.max(
        0,
        0.55 * (1 - t / 0.9)
      );
      (smoke.material as THREE.PointsMaterial).size =
        (0.45 + radius * 0.08) * (1 + t * 1.4);

      flash.intensity = Math.max(0, (4 + radius) * (1 - t / 0.35));

      if (t < 0.9) requestAnimationFrame(() => step(1 / 60));
      else {
        this.rt.dispose(embers);
        this.rt.dispose(smoke);
        this.rt.root.remove(flash);
        flash.dispose();
      }
    };
    requestAnimationFrame(() => step(1 / 60));
  }


}
