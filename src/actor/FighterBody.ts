/**
 * Shared locomotion body — FEEL jump/roll/air-dodge/sprint/crouch + dungeon slide.
 * Momentum loco: Quake/TF-lite accelerate + friction (no set-velocity snap),
 * rate-limited facing, double jump. No input, no camera, no rig.
 * Driven by MoveIntent each frame.
 * Crowd control: first-class BodyLock (stun / void fall loop).
 */
import * as THREE from 'three';
import type { AirClipLatch } from '../anim/locoGraph';
import { FEEL } from '../data/feel';
import type { DungeonMap } from '../world/dungeonTypes';
import { getActiveSurfaceCollision } from '../world/surfaceCollision';
import {
  airLandCatchMeters,
  MESH_AIR_LAND_BAND,
  MESH_AIR_LAND_CATCH_MAX,
  MESH_GROUND_STICK,
  MESH_MAX_Y_SNAP,
  MESH_STEP_BUDGET,
  resolveFeetAndHead,
  snapYToward,
} from '../world/meshVertical';
import {
  sampleFloorHeight,
  sampleFloorHeightBelow,
  slideMove,
} from '../world/walkable';
import {
  LIMB_CRUNCH_CORE_R,
  LIMB_CRUNCH_HEAD_PEEK,
  LIMB_CRUNCH_STAND_H,
  limbCrunchScale,
  noneLock,
  wrapVoidY,
  type BodyLock,
  type BodyLockRequest,
} from './BodyLock';
import type { MoveIntent } from './MoveIntent';

export interface FighterBodyOptions {
  groundY?: number;
  dungeon?: DungeonMap | null;
  /** Default spawn used on map-fall recovery when dungeon set. */
  voidRespawn?: 'player' | 'opponent' | 'none';
}

export class FighterBody {
  readonly position = new THREE.Vector3(0, 0, 0);
  readonly velocity = new THREE.Vector3();
  /** Last wish used for fling / facing (world XZ). */
  readonly wish = new THREE.Vector3();

  facing = 0;
  grounded = true;
  crouching = false;
  sprinting = false;
  rolling = false;
  fastFalling = false;

  /** Public for anim / systems that need roll latch. */
  rollTimer = 0;
  rollCd = 0;
  airDodgeTimer = 0;
  airDodgeCd = 0;
  readonly rollDir = new THREE.Vector3(0, 0, -1);
  readonly airDodgeDir = new THREE.Vector3(0, 0, -1);

  jumpSeq = 0;
  airTime = 0;
  airClip: AirClipLatch = null;
  lastJumpSeq = 0;
  usingDiveLand = false;
  rollTimeScale = 1;
  airDodgeTimeScale = 1;
  /** >0 while fling-driven air dodge. */
  airDodgeSpeedOverride = 0;

  /** ARCH-012: short horizontal knock window (melee push etc.). */
  private knockT = 0;
  private knockDirX = 0;
  private knockDirZ = 0;
  private knockSpeed = 8;

  private lock: BodyLock = noneLock();
  /** Seconds remaining to honor an early jump press (pre-land). */
  private jumpBufferT = 0;
  /** Seconds remaining of ground-jump grace after walk-off. */
  private coyoteT = 0;
  /** Extra mid-air jumps remaining (reset on land). */
  private airJumpsRemaining = 1;
  private casting = false;
  private externalMoveMult = 1;
  private dungeon: DungeonMap | null;
  private groundY: number;
  private voidRespawn: 'player' | 'opponent' | 'none';
  /** Optional clip durations for time-scale (from CharacterRig). */
  private clipDuration: (key: string) => number = () => 0;

  constructor(opts: FighterBodyOptions = {}) {
    this.dungeon = opts.dungeon ?? null;
    this.groundY = opts.groundY ?? 0;
    this.voidRespawn = opts.voidRespawn ?? 'player';
    this.position.y = this.groundY;
  }

  get bodyLock(): BodyLock {
    return this.lock;
  }

  /**
   * Apply or refresh a crowd-control lock.
   * - stun: max remaining ttl; ignored while void_loop / limb_crunch active
   * - void_loop: system owns duration; body owns Y-wrap freefall
   * - limb_crunch: black-hole pin + mesh squash (not void freefall)
   * - none: clear + soft-land if leaving void/crunch
   */
  applyLock(req: BodyLockRequest): void {
    if (req.kind === 'none') {
      this.clearLock();
      return;
    }
    if (req.kind === 'stun') {
      if (this.lock.kind === 'void_loop' || this.lock.kind === 'limb_crunch')
        return;
      const prev = this.lock.kind === 'stun' ? this.lock.ttl : 0;
      this.lock = { kind: 'stun', ttl: Math.max(prev, req.duration) };
      this.velocity.set(0, 0, 0);
      this.rolling = false;
      this.airDodgeTimer = 0;
      this.airDodgeSpeedOverride = 0;
      // Zap plant: glue to closest support below feet (not crown/story snap).
      // No floor under XZ → displace to map lowest floor + regular strike HP
      // (CombatLoop consumes flag) — not void insta-kill.
      this.stunDisplacedThisLock = false;
      this.plantStunFeet();
      return;
    }
    if (req.kind === 'limb_crunch') {
      const entering = this.lock.kind !== 'limb_crunch';
      const age =
        this.lock.kind === 'limb_crunch' ? this.lock.age : 0;
      this.lock = {
        kind: 'limb_crunch',
        ttl: Math.max(0, req.duration),
        cx: req.cx,
        cz: req.cz,
        coreY: req.coreY,
        age,
      };
      this.rolling = false;
      this.airDodgeTimer = 0;
      this.airDodgeSpeedOverride = 0;
      this.crouching = false;
      this.sprinting = false;
      this.fastFalling = false;
      this.grounded = false;
      this.velocity.set(0, 0, 0);
      this.wish.set(0, 0, 0);
      // Hit-react pose — limbs thrash, not freefall loop
      this.airClip = 'airDodge';
      this.airDodgeTimeScale = 2.2;
      // Feet low enough that head sits above the black shell
      const sc = limbCrunchScale(age);
      const bodyH = LIMB_CRUNCH_STAND_H * sc.y;
      const headTarget =
        req.coreY + LIMB_CRUNCH_CORE_R + LIMB_CRUNCH_HEAD_PEEK;
      this.position.x = req.cx;
      this.position.z = req.cz;
      this.position.y = headTarget - bodyH;
      if (entering) this.airTime = 0;
      return;
    }
    // void_loop
    const entering = this.lock.kind !== 'void_loop';
    this.lock = {
      kind: 'void_loop',
      ttl: Math.max(0, req.duration),
      cx: req.cx,
      cz: req.cz,
      portalBottomY: req.portalBottomY,
      portalTopY: req.portalTopY,
    };
    this.rolling = false;
    this.airDodgeTimer = 0;
    this.airDodgeSpeedOverride = 0;
    this.crouching = false;
    this.sprinting = false;
    this.fastFalling = false;
    this.grounded = false;
    this.velocity.x = 0;
    this.velocity.z = 0;
    // Air-dodge pose for the whole loop (visual freefall; XZ motion still pinned)
    this.airClip = 'airDodge';
    if (entering) {
      const seed = req.seedVy ?? 3;
      this.velocity.y = -Math.abs(seed);
      // Start mid-shaft so the first wrap feels immediate
      const mid =
        (req.portalBottomY + req.portalTopY) * 0.5;
      this.position.x = req.cx;
      this.position.z = req.cz;
      this.position.y = mid;
      this.airTime = 0;
      // Stretch AirDodge clip across lock window so it reads as a long fall
      const clipDur = this.clipDuration('AirDodge') || 0.9;
      const window = Math.max(0.3, req.duration);
      this.airDodgeTimeScale = clamp(clipDur / window, 0.25, 4);
    } else {
      this.position.x = req.cx;
      this.position.z = req.cz;
    }
  }

  clearLock(): void {
    const wasHeld =
      this.lock.kind === 'void_loop' || this.lock.kind === 'limb_crunch';
    this.lock = noneLock();
    if (wasHeld) {
      this.landFromControl();
    }
  }

  /** Mesh squash scale for limb_crunch (1,1,1 otherwise). */
  get visualScale(): { x: number; y: number; z: number } {
    if (this.lock.kind !== 'limb_crunch') return { x: 1, y: 1, z: 1 };
    return limbCrunchScale(this.lock.age);
  }

  setDungeon(dungeon: DungeonMap | null): void {
    this.dungeon = dungeon;
  }

  setClipDurationProvider(fn: (key: string) => number): void {
    this.clipDuration = fn;
  }

  setCasting(on: boolean): void {
    this.casting = on;
  }

  get isCasting(): boolean {
    return this.casting;
  }

  setExternalMoveMult(mult: number): void {
    this.externalMoveMult =
      Number.isFinite(mult) && mult > 0 ? mult : 1;
  }

  get iFrames(): boolean {
    return this.rolling || this.airDodgeTimer > 0;
  }

  get groundYSample(): number {
    return this.groundY;
  }

  /**
   * Snap to spawn. Uses dungeon player/opponent spawn when spawn omitted.
   */
  respawnAt(
    spawn?: { x: number; y: number; z: number },
    facing?: number
  ): void {
    if (spawn) {
      this.position.set(spawn.x, spawn.y, spawn.z);
    } else if (this.dungeon) {
      const s =
        this.voidRespawn === 'opponent'
          ? this.dungeon.opponentSpawn
          : this.dungeon.playerSpawn;
      this.position.set(s.x, s.y, s.z);
    } else {
      this.position.set(0, this.groundY, 0);
    }
    const faceDefault =
      this.voidRespawn === 'opponent'
        ? this.dungeon?.opponentFacing
        : this.dungeon?.playerFacing;
    this.facing = facing ?? faceDefault ?? 0;
    this.velocity.set(0, 0, 0);
    this.rolling = false;
    this.airDodgeTimer = 0;
    this.airDodgeSpeedOverride = 0;
    this.grounded = true;
    this.airClip = null;
    this.airTime = 0;
    this.airJumpsRemaining = 1;
    this.jumpBufferT = 0;
    this.coyoteT = FEEL.coyoteTime;
    this.fastFalling = false;
    this.crouching = false;
    this.sprinting = false;
  }

  /**
   * Integrate one frame from intent. Same FEEL path as legacy PlayerController.
   * Active BodyLock short-circuits normal loco (stun freeze / void wrap).
   */
  update(dt: number, intent: MoveIntent): void {
    this.rollCd = Math.max(0, this.rollCd - dt);
    this.airDodgeCd = Math.max(0, this.airDodgeCd - dt);

    if (this.lock.kind === 'stun') {
      this.tickStunLock(dt);
      return;
    }
    if (this.lock.kind === 'void_loop') {
      this.tickVoidLoop(dt);
      return;
    }
    if (this.lock.kind === 'limb_crunch') {
      this.tickLimbCrunch(dt);
      return;
    }
    // ARCH-012: body-owned knock slide (AI/controllers skip wish while knocking)
    if (this.knockT > 0) {
      this.tickKnock(dt);
      return;
    }

    const crouchHeld = intent.crouchHeld;
    const sprintHeld = intent.sprintHeld && !crouchHeld;

    const floorY = this.sampleFloor() ?? this.groundY;
    this.groundY = floorY;

    this.wish.set(intent.wishX, 0, intent.wishZ);
    if (this.wish.lengthSq() > 1e-6) this.wish.normalize();
    else this.wish.set(0, 0, 0);
    const hasMove = this.wish.lengthSq() > 1e-6;

    // Dodge (roll ground / air-dodge air)
    if (
      intent.dodgePressed &&
      !this.rolling &&
      this.airDodgeTimer <= 0 &&
      !this.casting
    ) {
      const dir = this.resolveDodgeDir(intent);
      if (this.grounded && this.rollCd <= 0) {
        this.beginRoll(dir);
      } else if (!this.grounded && this.airDodgeCd <= 0) {
        this.beginAirDodge(dir);
      }
    }

    this.tickJump(dt, intent.jumpPressed, crouchHeld);

    if (this.rolling) {
      this.rollTimer -= dt;
      this.velocity.x = this.rollDir.x * FEEL.rollSpeed;
      this.velocity.z = this.rollDir.z * FEEL.rollSpeed;
      if (this.rollTimer <= 0) {
        this.rolling = false;
        this.rollCd = FEEL.rollCooldown;
        this.velocity.x *= 0.65;
        this.velocity.z *= 0.65;
      }
    } else if (this.airDodgeTimer > 0) {
      this.airDodgeTimer -= dt;
      const adSpd =
        this.airDodgeSpeedOverride > 0
          ? this.airDodgeSpeedOverride
          : FEEL.airDodgeSpeed;
      this.velocity.x = this.airDodgeDir.x * adSpd;
      this.velocity.z = this.airDodgeDir.z * adSpd;
      if (this.airDodgeTimer <= 0) {
        this.airDodgeCd = FEEL.airDodgeCooldown;
        this.airDodgeSpeedOverride = 0;
      }
    } else {
      let maxSpeed = FEEL.moveSpeed;
      this.crouching = crouchHeld && this.grounded && !this.casting;
      // Run is default grounded move; sprintHeld only gates anim (player always true)
      this.sprinting =
        this.grounded &&
        !this.crouching &&
        !this.casting &&
        (sprintHeld || hasMove);

      if (this.casting) maxSpeed *= FEEL.channelMoveMult;
      else if (this.crouching) maxSpeed *= FEEL.crouchMult;
      else if (this.grounded) maxSpeed *= FEEL.sprintMult; // always run when upright
      maxSpeed *= this.externalMoveMult;

      // Quake/TF lite: friction on ground, then accelerate toward wish*maxSpeed
      if (this.grounded) {
        this.applyGroundFriction(dt);
      }
      if (hasMove) {
        const accel = this.grounded ? FEEL.groundAccel : FEEL.airAccel;
        this.accelerateXZ(this.wish.x, this.wish.z, maxSpeed, accel, dt);
      }
    }

    if (!this.grounded) {
      this.airTime += dt;
      let g = FEEL.gravity;
      const pastApex = this.velocity.y <= 0;
      if (crouchHeld && pastApex) {
        g *= FEEL.fastFallGravityMult;
        this.fastFalling = true;
      }
      this.velocity.y -= g * dt;
    } else {
      this.airTime = 0;
      if (!crouchHeld) this.fastFalling = false;
    }

    const dx = this.velocity.x * dt;
    const dz = this.velocity.z * dt;
    if (this.dungeon) {
      const slid = slideMove(
        this.dungeon,
        this.position.x,
        this.position.z,
        dx,
        dz,
        { grounded: this.grounded, bodyY: this.position.y }
      );
      if (Math.abs(slid.x - this.position.x) < Math.abs(dx) * 0.25) {
        this.velocity.x = 0;
      }
      if (Math.abs(slid.z - this.position.z) < Math.abs(dz) * 0.25) {
        this.velocity.z = 0;
      }
      this.position.x = slid.x;
      this.position.z = slid.z;
    } else {
      this.position.x += dx;
      this.position.z += dz;
    }

    this.position.y += this.velocity.y * dt;
    this.applyVerticalSolid(dt);

    const hSpeed = Math.hypot(this.velocity.x, this.velocity.z);
    if (this.rolling || this.airDodgeTimer > 0) {
      const d = this.rolling ? this.rollDir : this.airDodgeDir;
      this.facing = Math.atan2(d.x, d.z);
    } else if (hasMove && hSpeed > 0.15) {
      // Rate-limit facing toward wish — no hard 45° mesh snap
      this.turnFacingToward(
        Math.atan2(this.wish.x, this.wish.z),
        FEEL.faceTurnRate * dt
      );
    } else if (
      this.grounded &&
      hSpeed < 0.15 &&
      intent.idleFaceX != null &&
      intent.idleFaceZ != null
    ) {
      const fx = intent.idleFaceX;
      const fz = intent.idleFaceZ;
      if (fx * fx + fz * fz > 1e-6) {
        this.facing = Math.atan2(fx, fz);
      }
    }
  }

  /**
   * Quake accelerate on XZ: add along wishDir up to wishSpeed, capped by accel.
   */
  private accelerateXZ(
    wishX: number,
    wishZ: number,
    wishSpeed: number,
    accel: number,
    dt: number
  ): void {
    const currentSpeed = this.velocity.x * wishX + this.velocity.z * wishZ;
    const addSpeed = wishSpeed - currentSpeed;
    if (addSpeed <= 0) return;
    let accelSpeed = accel * wishSpeed * dt;
    if (accelSpeed > addSpeed) accelSpeed = addSpeed;
    this.velocity.x += accelSpeed * wishX;
    this.velocity.z += accelSpeed * wishZ;
  }

  /** Ground friction — soft stop / traction (no hard zero). */
  private applyGroundFriction(dt: number): void {
    const speed = Math.hypot(this.velocity.x, this.velocity.z);
    if (speed < 1e-4) {
      this.velocity.x = 0;
      this.velocity.z = 0;
      return;
    }
    const stopSpeed = 1;
    const control = speed < stopSpeed ? stopSpeed : speed;
    const drop = control * FEEL.groundFriction * dt;
    const newSpeed = Math.max(0, speed - drop);
    const scale = newSpeed / speed;
    this.velocity.x *= scale;
    this.velocity.z *= scale;
  }

  /** Shortest-path turn of `facing` toward `target` by at most `maxStep` rad. */
  private turnFacingToward(target: number, maxStep: number): void {
    // atan2 wrap → [-π, π]
    const delta = Math.atan2(
      Math.sin(target - this.facing),
      Math.cos(target - this.facing)
    );
    this.facing += clamp(delta, -maxStep, maxStep);
  }

  beginRoll(dir: THREE.Vector3): void {
    this.rolling = true;
    this.rollTimer = FEEL.rollDuration;
    this.rollDir.copy(dir);
    this.rollDir.y = 0;
    if (this.rollDir.lengthSq() < 1e-6) this.rollDir.set(0, 0, -1);
    else this.rollDir.normalize();

    const clipDur =
      this.clipDuration('RollDodge') || FEEL.rollDuration;
    this.rollTimeScale = clamp(
      clipDur / Math.max(0.12, FEEL.rollDuration),
      0.35,
      3.5
    );
  }

  beginAirDodge(dir: THREE.Vector3): void {
    this.airDodgeTimer = FEEL.airDodgeDuration;
    this.airClip = 'airDodge';
    this.airDodgeDir.copy(dir);
    this.airDodgeDir.y = 0;
    if (this.airDodgeDir.lengthSq() < 1e-6) this.airDodgeDir.set(0, 0, -1);
    else this.airDodgeDir.normalize();

    const g = this.fastFalling
      ? FEEL.gravity * FEEL.fastFallGravityMult
      : FEEL.gravity;
    const y = Math.max(0, this.position.y - this.groundY);
    const v = this.velocity.y;
    const disc = v * v + 2 * g * y;
    let ttl: number = FEEL.airDodgeDuration;
    if (disc >= 0 && g > 0) {
      ttl = Math.max(0.12, (-v + Math.sqrt(disc)) / g);
    }
    const clipDur = this.clipDuration('AirDodge') || 0.9;
    const window = Math.max(FEEL.airDodgeDuration, Math.min(ttl, 1.2));
    this.airDodgeTimeScale = clamp(clipDur / window, 0.35, 4);
  }

  /** True while short knock window is active (skip AI wish). */
  get isKnocking(): boolean {
    return this.knockT > 0;
  }

  /**
   * Blast / detonate owns the body — stun must not eat the next frames
   * (raincloud applies stun then detonate fling on the same strike).
   * Does not clear void_loop / limb_crunch.
   */
  private clearStunForBlast(): void {
    if (this.lock.kind === 'stun') this.lock = noneLock();
  }

  /**
   * ARCH-012: linear XZ knock impulse (suction / detonate / ability callbacks).
   *
   * Grounded / non-fling: arms knockT for a sustained slide (not a 1-frame poke).
   * Already air-dodging (e.g. detonate fling first): only upgrades XZ speed/dir —
   * does **not** arm knockT (that path would stomp loft + AirDodge clip).
   */
  knockLinear(dirX: number, dirZ: number, speed: number): void {
    const len = Math.hypot(dirX, dirZ);
    if (len < 1e-6 || !(speed > 0)) return;
    const nx = dirX / len;
    const nz = dirZ / len;
    this.clearStunForBlast();

    // Compose with active fling/air-dodge: XZ boost only, keep loft + clip
    if (this.airDodgeTimer > 0) {
      const horiz = Math.max(this.airDodgeSpeedOverride, speed);
      this.airDodgeSpeedOverride = horiz;
      this.airDodgeDir.set(nx, 0, nz);
      this.velocity.x = nx * horiz;
      this.velocity.z = nz * horiz;
      this.knockDirX = nx;
      this.knockDirZ = nz;
      this.knockSpeed = horiz;
      // leave knockT alone (usually 0 after fling)
      return;
    }

    this.velocity.x = nx * speed;
    this.velocity.z = nz * speed;
    this.grounded = false;
    this.knockDirX = nx;
    this.knockDirZ = nz;
    this.knockSpeed = speed;
    // Longer window at higher speeds (detonate reads as a real blast shove)
    this.knockT = Math.min(0.55, Math.max(0.2, 0.14 + speed * 0.01));
  }

  /**
   * ARCH-012: hard XZ place (event horizon clamp). Y unchanged.
   */
  placeXZ(x: number, z: number): void {
    this.position.x = x;
    this.position.z = z;
  }

  /**
   * ARCH-012: short knock slide away from a world point (melee push).
   * Body integrates for knockT seconds; controllers skip AI while isKnocking.
   */
  knockAwayFrom(fromX: number, fromZ: number, strength = 3.8): void {
    let dx = this.position.x - fromX;
    let dz = this.position.z - fromZ;
    const len = Math.hypot(dx, dz);
    if (len < 1e-6) {
      dx = 0;
      dz = 1;
    } else {
      dx /= len;
      dz /= len;
    }
    this.knockDirX = dx;
    this.knockDirZ = dz;
    this.knockSpeed = Math.max(2, strength * 2.1);
    this.knockT = 0.28;
  }

  private tickKnock(dt: number): void {
    this.knockT = Math.max(0, this.knockT - dt);
    const saveMult = this.externalMoveMult;
    const saveT = this.knockT;
    this.externalMoveMult = Math.max(
      0.05,
      this.knockSpeed / FEEL.moveSpeed
    );
    // Clear knock latch so update integrates wish once (no re-entry)
    this.knockT = 0;
    this.update(dt, {
      wishX: this.knockDirX,
      wishZ: this.knockDirZ,
      jumpPressed: false,
      crouchHeld: false,
      sprintHeld: false,
      dodgePressed: false,
    });
    this.knockT = saveT;
    this.externalMoveMult = saveMult;
  }

  /**
   * Arm buffer from jumpPressed; coyote + buffer consume → ground or double jump.
   * Stale presses expire after FEEL.jumpBuffer (do not fire on a later plant).
   */
  private tickJump(dt: number, jumpPressed: boolean, crouchHeld: boolean): void {
    if (this.grounded) this.coyoteT = FEEL.coyoteTime;
    else this.coyoteT = Math.max(0, this.coyoteT - dt);

    if (jumpPressed) this.jumpBufferT = FEEL.jumpBuffer;

    if (this.jumpBufferT > 0 && !this.rolling && !this.casting) {
      const canGroundJump =
        (this.grounded || this.coyoteT > 0) && !crouchHeld;
      if (canGroundJump) {
        this.beginJump('ground');
      } else if (!this.grounded && this.airJumpsRemaining > 0) {
        this.beginJump('double');
      }
    }
    if (this.jumpBufferT > 0) {
      this.jumpBufferT = Math.max(0, this.jumpBufferT - dt);
    }
  }

  private beginJump(kind: 'ground' | 'double'): void {
    this.jumpBufferT = 0;
    this.jumpSeq += 1;
    this.airTime = 0;
    this.airClip = 'jump';
    this.fastFalling = false;
    this.grounded = false;

    if (kind === 'ground') {
      this.velocity.y = FEEL.jumpSpeed;
      this.coyoteT = 0;
      return;
    }

    this.velocity.y = FEEL.doubleJumpSpeed;
    this.airJumpsRemaining -= 1;
    // Refresh air-dodge after double jump so you can always AD post-DJ
    this.airDodgeCd = 0;
    this.airDodgeTimer = 0;
    this.airDodgeSpeedOverride = 0;
  }

  /**
   * Tornado / external loft — same as legacy PlayerController.fling.
   */
  fling(dir: THREE.Vector3 | null, strength: number): void {
    const d = new THREE.Vector3();
    // Prefer explicit blast dir first (detonate / ability), then motion hints
    if (dir && dir.lengthSq() > 1e-6) {
      d.set(dir.x, 0, dir.z);
    } else {
      const curH = Math.hypot(this.velocity.x, this.velocity.z);
      if (curH > 0.35) {
        d.set(this.velocity.x, 0, this.velocity.z);
      } else if (this.wish.lengthSq() > 1e-6) {
        d.copy(this.wish);
      } else {
        d.set(-Math.sin(this.facing), 0, -Math.cos(this.facing));
      }
    }
    if (d.lengthSq() < 1e-6) d.set(0, 0, -1);
    else d.normalize();

    // Blast owns body: drop stun (else tickStunLock zeros loft next frame)
    this.clearStunForBlast();
    // Clear ground-knock slide so air-dodge owns the next frames
    this.knockT = 0;
    this.rolling = false;
    this.fastFalling = false;
    this.usingDiveLand = false;
    this.grounded = false;
    this.airTime = 0;
    this.facing = Math.atan2(d.x, d.z);

    const curH = Math.hypot(this.velocity.x, this.velocity.z);
    const boost = Math.max(
      curH + strength,
      FEEL.moveSpeed + strength * 0.85,
      FEEL.airDodgeSpeed + strength * 0.35,
      strength * 1.35
    );
    this.airDodgeSpeedOverride = boost;
    this.beginAirDodge(d);
    this.velocity.x = d.x * boost;
    this.velocity.z = d.z * boost;
    this.velocity.y = Math.max(strength * 1.05, FEEL.jumpSpeed * 0.85);
  }

  private resolveDodgeDir(intent: MoveIntent): THREE.Vector3 {
    const d = new THREE.Vector3();
    if (
      intent.dodgeX != null &&
      intent.dodgeZ != null &&
      intent.dodgeX * intent.dodgeX + intent.dodgeZ * intent.dodgeZ > 1e-6
    ) {
      d.set(intent.dodgeX, 0, intent.dodgeZ);
    } else if (this.wish.lengthSq() > 1e-6) {
      d.copy(this.wish);
    } else {
      d.set(-Math.sin(this.facing), 0, -Math.cos(this.facing));
    }
    d.y = 0;
    if (d.lengthSq() < 1e-6) d.set(0, 0, -1);
    else d.normalize();
    return d;
  }

  private tickStunLock(dt: number): void {
    if (this.lock.kind !== 'stun') return;
    this.lock.ttl -= dt;
    this.velocity.set(0, 0, 0);
    this.wish.set(0, 0, 0);
    this.rolling = false;
    this.airDodgeTimer = 0;
    // Stay glued to support **below** feet (slopes OK; no upward crown snap)
    this.plantStunFeet();
    if (this.lock.ttl <= 0) {
      this.lock = noneLock();
    }
  }

  /**
   * Plant stun feet to closest support at/below body.
   * No floor under XZ → drop to map lowest floor Y and latch one-shot
   * displace damage (regular raincloud HP, not void kill).
   */
  private plantStunFeet(): void {
    if (!this.dungeon) {
      this.position.y = this.groundY;
      this.grounded = true;
      return;
    }
    const y = sampleFloorHeightBelow(
      this.dungeon,
      this.position.x,
      this.position.z,
      this.position.y + 0.15,
      14
    );
    if (y != null) {
      this.position.y = y;
      this.groundY = y;
      this.grounded = true;
      return;
    }
    // Open void under feet: same-tier electric damage + drop to lowest floor
    const lowest = this.sampleLowestFloorY();
    this.position.y = lowest;
    this.groundY = lowest;
    this.grounded = true;
    if (!this.stunDisplacedThisLock) {
      this.stunDisplacedThisLock = true;
      this.pendingStunDisplace = true;
    }
  }

  /** Map lowest walkable floor Y (mesh world or heightfield min). */
  private sampleLowestFloorY(): number {
    const surf = getActiveSurfaceCollision();
    const mw =
      surf?.meshIsAuthoritative && (surf.mesh ?? surf.cannon)
        ? (surf.mesh ?? surf.cannon)!
        : null;
    if (mw && Number.isFinite(mw.lowestFloorY)) return mw.lowestFloorY;
    if (this.dungeon?.floorHeights) {
      let min = Infinity;
      for (let i = 0; i < this.dungeon.floorHeights.length; i++) {
        const h = this.dungeon.floorHeights[i]!;
        if (Number.isFinite(h) && h < min) min = h;
      }
      if (Number.isFinite(min)) return min;
    }
    return this.groundY;
  }

  /**
   * True once after stun plant had no support under feet and displaced to
   * lowest floor (CombatLoop applies raincloud-tier HP).
   */
  private pendingStunDisplace = false;
  /** Per-stun-lock latch so tick doesn't re-damage every frame. */
  private stunDisplacedThisLock = false;

  /** Consume stun void-displace latch (CombatLoop applies regular strike HP). */
  consumeStunDisplace(): boolean {
    if (!this.pendingStunDisplace) return false;
    this.pendingStunDisplace = false;
    return true;
  }

  /**
   * Fall-loop CC: pin XZ to shaft, gravity, Y-wrap between portals.
   * Duration is owned by VoidPortalSystem (re-applies lock each tick).
   */
  private tickVoidLoop(dt: number): void {
    if (this.lock.kind !== 'void_loop') return;
    const L = this.lock;
    // Duration owned by VoidPortalSystem (re-applies each tick). Safety expire:
    if (L.ttl <= 0) {
      this.clearLock();
      return;
    }

    this.wish.set(0, 0, 0);
    this.position.x = L.cx;
    this.position.z = L.cz;
    this.velocity.x = 0;
    this.velocity.z = 0;
    this.grounded = false;
    this.airTime += dt;
    // Hold air-dodge latch so loco keeps AirDodge (one-shot holds last frame)
    this.airClip = 'airDodge';

    // Half-speed fall loop (gravity + terminal) — slower wrap cadence
    const fallScale = 0.5;
    this.velocity.y -= FEEL.gravity * fallScale * dt;
    // Cap terminal so multi-wrap/frame stays rare
    const terminal = -FEEL.jumpSpeed * 1.85 * fallScale;
    if (this.velocity.y < terminal) this.velocity.y = terminal;

    this.position.y += this.velocity.y * dt;
    const wr = wrapVoidY(
      this.position.y,
      this.velocity.y,
      L.portalBottomY,
      L.portalTopY
    );
    this.position.y = wr.y;
    // No floor snap while locked — shaft is non-euclidean
  }

  /**
   * Black-hole limb crunch: body folds into the singularity while the head
   * stays just above the black shell (readable “someone’s in there” indicator).
   */
  private tickLimbCrunch(dt: number): void {
    if (this.lock.kind !== 'limb_crunch') return;
    const L = this.lock;
    if (L.ttl <= 0) {
      this.clearLock();
      return;
    }
    L.age += dt;
    this.wish.set(0, 0, 0);
    this.velocity.set(0, 0, 0);
    this.grounded = false;
    this.airTime += dt;
    this.airClip = 'airDodge';

    const sc = limbCrunchScale(L.age);
    const bodyH = LIMB_CRUNCH_STAND_H * sc.y;
    // Head world Y ≈ feetY + bodyH (feet origin). Keep head outside the black ball.
    const headTarget =
      L.coreY + LIMB_CRUNCH_CORE_R + LIMB_CRUNCH_HEAD_PEEK;
    const feetY = headTarget - bodyH;

    // Small thrash, tighter as they get more compacted
    const spin = L.age * 12;
    const jitter = Math.max(0.015, 0.16 * (1 - Math.min(1, L.age / 1.2)));
    this.position.x = L.cx + Math.cos(spin) * jitter;
    this.position.z = L.cz + Math.sin(spin) * jitter;
    this.position.y = feetY + Math.sin(spin * 1.5) * jitter * 0.25;
    this.facing += dt * (7 + L.age * 5);
  }

  /** Soft land under current XZ after leaving void_loop / limb_crunch. */
  private landFromControl(): void {
    const floorY = this.sampleFloor() ?? this.groundY;
    this.groundY = floorY;
    this.position.y = floorY;
    this.velocity.set(0, 0, 0);
    this.grounded = true;
    this.airClip = null;
    this.airTime = 0;
    this.airJumpsRemaining = 1;
    this.fastFalling = false;
    this.airDodgeTimeScale = 1;
  }

  /**
   * Vertical solid after Y integrate — mesh: feet+head resolve; else heightfield plant.
   * @param dt frame step — expands air land catch so dive landings don't tunnel crowns
   */
  private applyVerticalSolid(dt = 1 / 60): void {
    const wasGrounded = this.grounded;
    const wasAir = !wasGrounded;
    const surf = getActiveSurfaceCollision();
    const mw =
      surf?.meshIsAuthoritative && (surf.mesh ?? surf.cannon)
        ? (surf.mesh ?? surf.cannon)!
        : null;

    if (mw) {
      const r = resolveFeetAndHead({
        cw: mw,
        x: this.position.x,
        z: this.position.z,
        y: this.position.y,
        vy: this.velocity.y,
        wasGrounded,
        dt,
      });
      this.position.y = r.y;
      this.velocity.y = r.vy;
      this.grounded = r.grounded;
      if (r.supportY != null) this.groundY = r.supportY;

      if (r.grounded) {
        this.airClip = null;
        this.airJumpsRemaining = 1;
        if (wasAir) {
          this.velocity.x *= FEEL.landSpeedRetain;
          this.velocity.z *= FEEL.landSpeedRetain;
          if (this.fastFalling && this.rollCd <= 0 && !this.rolling) {
            const dir =
              this.wish.lengthSq() > 1e-6
                ? this.wish.clone()
                : new THREE.Vector3(
                    -Math.sin(this.facing),
                    0,
                    -Math.cos(this.facing)
                  );
            this.beginRoll(dir);
          }
        }
        this.fastFalling = false;
      } else if (
        this.dungeon &&
        this.position.y < this.groundY - Math.max(12, this.groundY + 30)
      ) {
        this.voidRespawnNow();
      }
      return;
    }

    // —— Heightfield / non-mesh toys ——
    const landedY = this.sampleFloor();
    if (landedY == null) {
      this.grounded = false;
      if (
        this.dungeon &&
        this.position.y < this.groundY - Math.max(12, this.groundY + 30)
      ) {
        this.voidRespawnNow();
      }
      return;
    }
    this.groundY = landedY;
    const dy = this.position.y - landedY;
    // Same authority as mesh resolve — dive expands air catch with |vy|·dt
    let onSupport: boolean;
    let landSnap = MESH_MAX_Y_SNAP;
    if (wasGrounded) {
      if (Math.abs(dy) <= MESH_GROUND_STICK) {
        onSupport = true;
      } else if (Math.abs(dy) <= MESH_STEP_BUDGET) {
        onSupport = true;
        landSnap = MESH_STEP_BUDGET;
      } else {
        onSupport = false;
      }
    } else if (this.velocity.y <= 0) {
      const { above, pen } = airLandCatchMeters(
        this.velocity.y,
        MESH_GROUND_STICK,
        dt,
        MESH_AIR_LAND_CATCH_MAX
      );
      const airAbove = Math.max(MESH_AIR_LAND_BAND, above);
      onSupport = dy <= airAbove + 1e-4 && dy >= -pen - 1e-4;
      if (onSupport) {
        landSnap = Math.max(
          MESH_MAX_Y_SNAP,
          Math.min(MESH_AIR_LAND_CATCH_MAX, pen)
        );
      }
    } else {
      onSupport = false;
    }
    if (onSupport) {
      this.position.y = snapYToward(
        this.position.y,
        landedY,
        landSnap
      );
      if (Math.abs(this.position.y - landedY) <= 1e-3) {
        this.position.y = landedY;
      }
      this.velocity.y = 0;
      this.grounded = true;
      this.airClip = null;
      this.airJumpsRemaining = 1;
      if (wasAir) {
        this.velocity.x *= FEEL.landSpeedRetain;
        this.velocity.z *= FEEL.landSpeedRetain;
        if (this.fastFalling && this.rollCd <= 0 && !this.rolling) {
          const dir =
            this.wish.lengthSq() > 1e-6
              ? this.wish.clone()
              : new THREE.Vector3(
                  -Math.sin(this.facing),
                  0,
                  -Math.cos(this.facing)
                );
          this.beginRoll(dir);
        }
      }
      this.fastFalling = false;
    } else {
      this.grounded = false;
    }
  }

  private voidRespawnNow(): void {
    if (!this.dungeon) return;
    if (this.voidRespawn === 'player') {
      this.respawnAt(this.dungeon.playerSpawn, this.dungeon.playerFacing);
    } else if (this.voidRespawn === 'opponent') {
      this.respawnAt(this.dungeon.opponentSpawn, this.dungeon.opponentFacing);
    }
  }

  /** Same-frame plant cache (slide + land often re-query same XZ). */
  private plantCacheX = Number.NaN;
  private plantCacheZ = Number.NaN;
  private plantCacheBodyY = Number.NaN;
  private plantCacheY: number | null = null;

  private sampleFloor(): number | null {
    if (!this.dungeon) return this.groundY;
    const x = this.position.x;
    const z = this.position.z;
    const bodyY = this.position.y;
    // ~2cm / 5cm body — avoid identical plant queries per tick
    if (
      Math.abs(x - this.plantCacheX) < 0.02 &&
      Math.abs(z - this.plantCacheZ) < 0.02 &&
      Math.abs(bodyY - this.plantCacheBodyY) < 0.05
    ) {
      return this.plantCacheY;
    }
    const y = sampleFloorHeight(this.dungeon, x, z, {
      bodyY,
      grounded: this.grounded,
    });
    this.plantCacheX = x;
    this.plantCacheZ = z;
    this.plantCacheBodyY = bodyY;
    this.plantCacheY = y;
    return y;
  }
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}
