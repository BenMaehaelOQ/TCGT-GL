import * as THREE from 'three';
import { FEEL } from '../data/feel';

export interface WardShieldVisual {
  channeling: boolean;
  /** Live absorb bank (rings + dome). */
  absorb: number;
}

/** One hex ring per charge — tied to FEEL.wardMaxCharges. */
const MAX_RINGS = FEEL.wardMaxCharges;
/** Dome vertical span (theta from top). */
const DOME_THETA = Math.PI * 0.62;
/** Edge-to-edge belts: 10 rings fill the dome. */
const RING_THETA = DOME_THETA / MAX_RINGS;
/** Hexes around the circumference (lower = bigger plates). */
const HEXES_AROUND = 7;

const DOME_R = 1.45;
const DOME_Y = 1.65 * 0.55;
const SHARD_COUNT = 36;
const SHARD_LIFE = 0.72;

/**
 * Ward VFX:
 * - 1 hex ring per charge (max 10), stacked bottom→top across the full dome.
 * - Armed: soft dome + staggered opposite spin.
 * - Full break: dome fractures into triangles that fly radially outward.
 */
export class WardShield {
  /** Player-follow shield (dome + rings). */
  readonly root = new THREE.Group();
  /**
   * World-space FX (shatter shards). Must be scene-rooted separately so
   * fragments do not drag with the player after break (B1).
   */
  readonly worldFx = new THREE.Group();

  private readonly dome: THREE.Mesh;
  private readonly rim: THREE.Mesh;
  private readonly rings: HexRing[] = [];
  private readonly protoMap: THREE.DataTexture;

  private readonly triGeo: THREE.BufferGeometry;
  private shards: Shard[] = [];

  private pulse = 0;
  private lastShown = 0;
  private flashT = 0;
  private readonly matPool: THREE.MeshBasicMaterial[] = [];

  constructor() {
    this.root.name = 'ward-shield';
    this.root.visible = false;
    this.worldFx.name = 'ward-world-fx';

    const R = DOME_R;
    const y = DOME_Y;

    this.protoMap = makeSingleHexRowTexture(0x66ddff, 0.95);
    this.protoMap.wrapS = THREE.RepeatWrapping;
    this.protoMap.wrapT = THREE.ClampToEdgeWrapping;
    this.protoMap.center.set(0.5, 0.5);

    this.dome = new THREE.Mesh(
      new THREE.SphereGeometry(R, 28, 18, 0, Math.PI * 2, 0, DOME_THETA),
      new THREE.MeshBasicMaterial({
        color: 0x4ec8ff,
        transparent: true,
        opacity: 0.16,
        side: THREE.DoubleSide,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      })
    );
    this.dome.position.set(0, y, 0);
    this.dome.visible = false;
    this.root.add(this.dome);

    this.rim = new THREE.Mesh(
      new THREE.TorusGeometry(R * 0.78, 0.04, 8, 36),
      new THREE.MeshBasicMaterial({
        color: 0xc4f4ff,
        transparent: true,
        opacity: 0.5,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      })
    );
    this.rim.rotation.x = Math.PI / 2;
    this.rim.position.set(0, 0.12, 0);
    this.rim.visible = false;
    this.root.add(this.rim);

    for (let i = 0; i < MAX_RINGS; i++) {
      const thetaStart = DOME_THETA - (i + 1) * RING_THETA;
      this.rings.push(
        makeHexRing(i, R * 1.04, y, thetaStart, RING_THETA, this.protoMap)
      );
      this.root.add(this.rings[i]!.mesh);
    }

    this.triGeo = makeTriangleGeometry(0.22);
  }

  /**
   * Full bank break: dome → triangular shards in **world space**, flying
   * radially outward from the ward center (do not parent under player root).
   */
  playShatter(
    worldPos: THREE.Vector3,
    facing: number,
    strength: number = FEEL.wardMaxCharges
  ): void {
    this.clearShards();

    // Hide live shield immediately
    this.dome.visible = false;
    this.rim.visible = false;
    for (const r of this.rings) r.mesh.visible = false;
    this.lastShown = 0;
    this.root.visible = false;

    const frac = Math.max(
      0.25,
      Math.min(1, strength / Math.max(1, FEEL.wardMaxCharges))
    );
    const n = Math.round(SHARD_COUNT * (0.55 + frac * 0.45));
    const center = new THREE.Vector3(
      worldPos.x,
      worldPos.y + DOME_Y,
      worldPos.z
    );
    // Yaw so dome sample matches facing (local +Z/−Z convention)
    const cos = Math.cos(facing);
    const sin = Math.sin(facing);

    for (let i = 0; i < n; i++) {
      const u = i / n;
      const phi = u * Math.PI * 2 + (i % 3) * 0.4;
      const theta = 0.12 + (DOME_THETA - 0.18) * ((i * 0.618) % 1);
      const r = DOME_R * 1.02;
      // Local dome sample (facing = 0)
      const lx = r * Math.sin(theta) * Math.cos(phi);
      const ly = r * Math.cos(theta) * 0.55;
      const lz = r * Math.sin(theta) * Math.sin(phi);
      // Rotate XZ by facing into world
      const wx = worldPos.x + lx * cos + lz * sin;
      const wy = worldPos.y + DOME_Y + ly;
      const wz = worldPos.z - lx * sin + lz * cos;

      const radial = new THREE.Vector3(wx - center.x, wy - center.y, wz - center.z);
      if (radial.lengthSq() < 1e-8) radial.set(0, 1, 0);
      radial.normalize();

      const speed = 4.2 + frac * 3.5 + (i % 5) * 0.35;
      const mesh = new THREE.Mesh(
        this.triGeo,
        this.allocMat(i % 2 === 0 ? 0x7adfff : 0xc4f4ff)
      );
      mesh.position.set(wx, wy, wz);
      mesh.lookAt(wx + radial.x, wy + radial.y, wz + radial.z);
      mesh.rotateX(Math.PI * 0.5 + (i % 4) * 0.2);
      const s0 = 0.7 + (i % 5) * 0.12;
      mesh.scale.setScalar(s0);

      this.worldFx.add(mesh);
      this.shards.push({
        mesh,
        vx: radial.x * speed,
        vy: radial.y * speed * 0.85 + 0.8,
        vz: radial.z * speed,
        spinX: (i % 2 === 0 ? 1 : -1) * (6 + (i % 5)),
        spinY: (i % 3 === 0 ? 1 : -1) * (5 + (i % 4)),
        spinZ: (i % 2 === 0 ? -1 : 1) * (4 + (i % 6)),
        life: SHARD_LIFE * (0.85 + (i % 4) * 0.05),
        maxLife: SHARD_LIFE,
        baseScale: s0,
        pooled: true,
      });
    }
  }

  /** Drop in-flight shatter (match reset). */
  clearWorldFx(): void {
    this.clearShards();
  }

  /** Brief rim/dome flare when absorb eats damage. */
  flashHit(): void {
    this.flashT = Math.max(this.flashT, 0.22);
  }

  /**
   * Partial bank loss: small radial triangle pop (not full dome shatter).
   * @param fromAbsorb prior bank · @param toAbsorb remaining (>0)
   */
  playChip(
    worldPos: THREE.Vector3,
    facing: number,
    fromAbsorb: number,
    toAbsorb: number
  ): void {
    const lost = Math.max(0, Math.floor(fromAbsorb) - Math.floor(toAbsorb));
    if (lost <= 0) return;
    this.flashHit();
    const n = Math.min(14, 3 + lost * 3);
    const center = new THREE.Vector3(
      worldPos.x,
      worldPos.y + DOME_Y,
      worldPos.z
    );
    const cos = Math.cos(facing);
    const sin = Math.sin(facing);
    // Spawn near the rings that just dropped (upper of remaining → lost band)
    const band = Math.max(0, Math.floor(toAbsorb));
    for (let i = 0; i < n; i++) {
      const phi = (i / n) * Math.PI * 2 + band * 0.3;
      const theta =
        DOME_THETA - (band + 0.5 + (i % 3) * 0.15) * RING_THETA;
      const th = Math.max(0.1, Math.min(DOME_THETA - 0.05, theta));
      const r = DOME_R * 1.05;
      const lx = r * Math.sin(th) * Math.cos(phi);
      const ly = r * Math.cos(th) * 0.55;
      const lz = r * Math.sin(th) * Math.sin(phi);
      const wx = worldPos.x + lx * cos + lz * sin;
      const wy = worldPos.y + DOME_Y + ly;
      const wz = worldPos.z - lx * sin + lz * cos;
      const radial = new THREE.Vector3(
        wx - center.x,
        wy - center.y,
        wz - center.z
      );
      if (radial.lengthSq() < 1e-8) radial.set(0, 1, 0);
      radial.normalize();
      const speed = 3.2 + lost * 0.4 + (i % 4) * 0.25;
      const mesh = new THREE.Mesh(this.triGeo, this.allocMat(0xa8f0ff));
      mesh.position.set(wx, wy, wz);
      mesh.lookAt(wx + radial.x, wy + radial.y, wz + radial.z);
      mesh.scale.setScalar(0.55);
      this.worldFx.add(mesh);
      this.shards.push({
        mesh,
        vx: radial.x * speed,
        vy: radial.y * speed * 0.7 + 0.5,
        vz: radial.z * speed,
        spinX: (i % 2 === 0 ? 1 : -1) * 8,
        spinY: (i % 2 === 0 ? -1 : 1) * 6,
        spinZ: 5,
        life: 0.45,
        maxLife: 0.45,
        baseScale: 0.55,
        pooled: true,
      });
    }
  }

  update(
    pos: THREE.Vector3,
    facing: number,
    dt: number,
    visual: WardShieldVisual
  ): void {
    const channeling = visual.channeling;
    const absorb = Math.max(0, visual.absorb);
    const n = Math.min(MAX_RINGS, Math.floor(absorb + 1e-6));
    const showDome = !channeling && absorb > 0;
    const shieldOn = n > 0 || showDome;

    this.root.visible = shieldOn;
    this.root.position.copy(pos);
    this.root.rotation.y = facing;

    if (this.flashT > 0) this.flashT = Math.max(0, this.flashT - dt);
    this.tickShards(dt);

    if (!shieldOn) {
      this.dome.visible = false;
      this.rim.visible = false;
      for (const r of this.rings) r.mesh.visible = false;
      this.lastShown = 0;
      return;
    }

    this.pulse += dt * 3.4;

    if (n > this.lastShown) {
      for (let i = this.lastShown; i < n; i++) this.rings[i]!.popT = 0.28;
    }
    this.lastShown = n;

    const swim = channeling ? 1.1 : 1.35;
    this.updateRings(n, dt, swim, !channeling);

    this.dome.visible = showDome;
    this.rim.visible = showDome;
    if (showDome) this.updateDome(n / MAX_RINGS);
    else {
      // Channeling flash still hits rings
      this.applyFlashToVisible(n);
    }
  }

  private tickShards(dt: number): void {
    if (!this.shards.length) return;
    const still: Shard[] = [];
    for (const s of this.shards) {
      s.life -= dt;
      if (s.life <= 0) {
        this.worldFx.remove(s.mesh);
        if (s.pooled) this.freeMat(s.mesh.material as THREE.MeshBasicMaterial);
        else (s.mesh.material as THREE.Material).dispose();
        continue;
      }
      const t = 1 - s.life / s.maxLife;
      // World-space integration (parent is scene-fixed)
      s.mesh.position.x += s.vx * dt;
      s.mesh.position.y += s.vy * dt;
      s.mesh.position.z += s.vz * dt;
      s.vx *= 1 - 1.8 * dt;
      s.vz *= 1 - 1.8 * dt;
      s.vy -= 6.5 * dt;
      s.mesh.rotation.x += s.spinX * dt;
      s.mesh.rotation.y += s.spinY * dt;
      s.mesh.rotation.z += s.spinZ * dt;
      const fade = Math.max(0, 1 - t * t);
      (s.mesh.material as THREE.MeshBasicMaterial).opacity = 0.9 * fade;
      s.mesh.scale.setScalar(s.baseScale * (1 + t * 0.35));
      still.push(s);
    }
    this.shards = still;
  }

  private clearShards(): void {
    for (const s of this.shards) {
      this.worldFx.remove(s.mesh);
      if (s.pooled) this.freeMat(s.mesh.material as THREE.MeshBasicMaterial);
      else (s.mesh.material as THREE.Material).dispose();
    }
    this.shards.length = 0;
  }

  private allocMat(color: number): THREE.MeshBasicMaterial {
    const m =
      this.matPool.pop() ??
      new THREE.MeshBasicMaterial({
        transparent: true,
        side: THREE.DoubleSide,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
    m.color.setHex(color);
    m.opacity = 0.9;
    m.visible = true;
    return m;
  }

  private freeMat(m: THREE.MeshBasicMaterial): void {
    m.opacity = 0;
    if (this.matPool.length < 48) this.matPool.push(m);
    else m.dispose();
  }

  private applyFlashToVisible(shown: number): void {
    if (this.flashT <= 0) return;
    const boost = (this.flashT / 0.22) * 0.35;
    for (let i = 0; i < shown; i++) {
      const mat = this.rings[i]!.mesh.material as THREE.MeshBasicMaterial;
      mat.opacity = Math.min(0.95, mat.opacity + boost);
    }
  }

  private updateRings(
    shown: number,
    dt: number,
    swim: number,
    armed: boolean
  ): void {
    for (let i = 0; i < MAX_RINGS; i++) {
      const row = this.rings[i]!;
      const on = i < shown;
      row.mesh.visible = on;
      if (!on) continue;

      if (row.popT > 0) row.popT = Math.max(0, row.popT - dt);
      const pop = row.popT > 0 ? 1 + row.popT * 0.22 : 1;

      const dir = i % 2 === 0 ? 1 : -1;
      const spinRate = armed ? row.spin * 1.2 : row.spin;
      row.mesh.rotation.y += dir * spinRate * swim * dt;

      row.map.offset.x = (row.map.offset.x + dir * row.scroll * swim * dt) % 1;

      row.mesh.scale.setScalar(pop);
      const mat = row.mesh.material as THREE.MeshBasicMaterial;
      let op =
        (armed ? 0.52 : 0.44) +
        Math.sin(this.pulse * 1.25 + i) * 0.1 +
        (row.popT > 0 ? row.popT * 0.3 : 0);
      if (this.flashT > 0) op = Math.min(0.95, op + (this.flashT / 0.22) * 0.4);
      mat.opacity = op;
    }
  }

  private updateDome(frac: number): void {
    const f = Math.max(0.1, Math.min(1, frac));
    const breath = 1 + Math.sin(this.pulse) * 0.025;
    const size = (0.92 + f * 0.14) * breath;
    this.dome.scale.setScalar(size);
    this.rim.scale.setScalar(size * 1.02);
    const flash = this.flashT > 0 ? (this.flashT / 0.22) * 0.35 : 0;
    (this.dome.material as THREE.MeshBasicMaterial).opacity =
      0.1 + f * 0.12 + Math.sin(this.pulse * 1.3) * 0.03 + flash;
    (this.rim.material as THREE.MeshBasicMaterial).opacity =
      0.32 + f * 0.22 + Math.sin(this.pulse * 1.9) * 0.08 + flash;
    this.applyFlashToVisible(Math.round(frac * MAX_RINGS));
  }

  dispose(): void {
    this.clearShards();
    for (const m of this.matPool) m.dispose();
    this.matPool.length = 0;
    this.triGeo.dispose();
    this.dome.geometry.dispose();
    (this.dome.material as THREE.Material).dispose();
    this.rim.geometry.dispose();
    (this.rim.material as THREE.Material).dispose();
    this.protoMap.dispose();
    for (const r of this.rings) {
      r.mesh.geometry.dispose();
      (r.mesh.material as THREE.Material).dispose();
      r.map.dispose();
    }
  }
}

interface Shard {
  mesh: THREE.Mesh;
  vx: number;
  vy: number;
  vz: number;
  spinX: number;
  spinY: number;
  spinZ: number;
  life: number;
  maxLife: number;
  baseScale: number;
  pooled: boolean;
}

interface HexRing {
  mesh: THREE.Mesh;
  map: THREE.DataTexture;
  spin: number;
  scroll: number;
  popT: number;
}

function makeTriangleGeometry(size: number): THREE.BufferGeometry {
  const s = size;
  const h = (s * Math.sqrt(3)) / 2;
  const geo = new THREE.BufferGeometry();
  const positions = new Float32Array([
    0,
    h * 0.62,
    0,
    -s * 0.5,
    -h * 0.38,
    0,
    s * 0.5,
    -h * 0.38,
    0,
  ]);
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.computeVertexNormals();
  return geo;
}

function makeHexRing(
  index: number,
  radius: number,
  y: number,
  thetaStart: number,
  thetaLength: number,
  protoMap: THREE.DataTexture
): HexRing {
  const map = protoMap.clone();
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.ClampToEdgeWrapping;
  map.center.set(0.5, 0.5);
  map.repeat.set(HEXES_AROUND, 1);
  map.offset.set(index * 0.05, 0);
  map.needsUpdate = true;

  const color = new THREE.Color().setHSL(0.52 + index * 0.006, 0.9, 0.66);
  const mesh = new THREE.Mesh(
    new THREE.SphereGeometry(
      radius,
      56,
      4,
      0,
      Math.PI * 2,
      Math.max(0, thetaStart),
      thetaLength
    ),
    new THREE.MeshBasicMaterial({
      color,
      map,
      transparent: true,
      opacity: 0.5,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    })
  );
  mesh.position.set(0, y, 0);
  mesh.visible = false;
  mesh.name = `ward-hex-ring-${index}`;

  return {
    mesh,
    map,
    spin: 0.4 + (index % 4) * 0.05,
    scroll: 0.09 + (index % 3) * 0.02,
    popT: 0,
  };
}

/** One horizontal row of large hex cells; transparent outside that row. */
function makeSingleHexRowTexture(
  edgeRgb: number,
  edgeAlpha: number
): THREE.DataTexture {
  const w = 256;
  const h = 64;
  const data = new Uint8Array(w * h * 4);
  const er = (edgeRgb >> 16) & 0xff;
  const eg = (edgeRgb >> 8) & 0xff;
  const eb = edgeRgb & 0xff;
  const ea = Math.round(edgeAlpha * 255);

  const rowCy = 0.5;
  const rx = 0.46;
  const ry = 0.46;

  for (let py = 0; py < h; py++) {
    for (let px = 0; px < w; px++) {
      const u = px / w;
      const v = py / h;
      const dx = (u - 0.5) / rx;
      const dy = (v - rowCy) / ry;
      const ax = Math.abs(dx);
      const ay = Math.abs(dy);
      const d = Math.max(ay, ax * 0.5 + ay * 0.5, ax * 0.866);
      const edge = 0.12;
      const onEdge = d > 1 - edge && d < 1 + edge * 0.4;
      const i = (py * w + px) * 4;
      if (onEdge) {
        data[i] = er;
        data[i + 1] = eg;
        data[i + 2] = eb;
        data[i + 3] = ea;
      } else if (d < 1 - edge * 0.4) {
        data[i] = er;
        data[i + 1] = eg;
        data[i + 2] = eb;
        data[i + 3] = Math.round(ea * 0.2);
      } else {
        data[i] = 0;
        data[i + 1] = 0;
        data[i + 2] = 0;
        data[i + 3] = 0;
      }
    }
  }

  const tex = new THREE.DataTexture(data, w, h, THREE.RGBAFormat);
  tex.needsUpdate = true;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
