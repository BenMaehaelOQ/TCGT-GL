/**
 * Player driver: InputMap + camera → MoveIntent → FighterBody + loco anim.
 * Physics lives in FighterBody (shared with future rival AI).
 */
import * as THREE from 'three';
import type { CharacterRig } from '../model/CharacterRig';
import { moveAxisFromCodes } from '../input/bindings';
import type { InputMap } from '../input/InputMap';
import type { ThirdPersonCamera } from '../camera/ThirdPersonCamera';
import type { DungeonMap } from '../world/dungeonTypes';
import { RadiantOutline } from '../vfx/RadiantOutline';
import type { BodyLockRequest } from './BodyLock';
import { driveLocoVisual } from './driveLocoVisual';
import { FighterBody } from './FighterBody';
import type { MoveIntent } from './MoveIntent';
// THREE.WebGLRenderer / Scene / Camera used by smoke outline overlay

export interface PlayerControllerOptions {
  /** @deprecated void-stage only — dungeon supersedes. */
  arenaRadius?: number;
  groundY?: number;
  dungeon?: DungeonMap | null;
}

/**
 * Camera-relative third-person player. Locomotion delegated to FighterBody.
 */
export class PlayerController {
  private readonly body: FighterBody;
  private rig: CharacterRig;
  private readonly input: InputMap;
  private readonly camera: ThirdPersonCamera;
  private attackTimer = 0;
  /** Radiant silhouette while inside opaque smoke FOW. */
  private readonly smokeOutline = new RadiantOutline();
  /** Reused in buildIntent — no per-frame Vector3 alloc. */
  private readonly wishScratch = new THREE.Vector3();

  constructor(
    rig: CharacterRig,
    input: InputMap,
    camera: ThirdPersonCamera,
    opts: PlayerControllerOptions = {}
  ) {
    this.rig = rig;
    this.input = input;
    this.camera = camera;
    this.body = new FighterBody({
      groundY: opts.groundY ?? 0,
      dungeon: opts.dungeon ?? null,
      voidRespawn: 'player',
    });
    this.body.setClipDurationProvider((key) => this.rig.clipDuration(key as never) || 0);
    this.smokeOutline.attach(this.rig.root);
    this.syncTransform();
  }

  // —— Public surface (same as pre-extract for callers) ——

  get position(): THREE.Vector3 {
    return this.body.position;
  }

  get velocity(): THREE.Vector3 {
    return this.body.velocity;
  }

  get facing(): number {
    return this.body.facing;
  }
  set facing(v: number) {
    this.body.facing = v;
  }

  get grounded(): boolean {
    return this.body.grounded;
  }
  set grounded(v: boolean) {
    this.body.grounded = v;
  }

  get crouching(): boolean {
    return this.body.crouching;
  }

  get sprinting(): boolean {
    return this.body.sprinting;
  }

  get rolling(): boolean {
    return this.body.rolling;
  }

  get fastFalling(): boolean {
    return this.body.fastFalling;
  }

  /** Shared body for systems / future AI parity tests. */
  get fighterBody(): FighterBody {
    return this.body;
  }

  setRig(rig: CharacterRig): void {
    this.smokeOutline.dispose();
    this.rig = rig;
    this.smokeOutline.attach(this.rig.root);
    this.body.setClipDurationProvider((key) => this.rig.clipDuration(key as never) || 0);
    this.syncTransform();
  }

  /**
   * Smoke FOW — screen-space single-line silhouette outline.
   * Call paintSmokeOutlineOverlay after the main render when active.
   */
  setSmokeOutline(on: boolean): void {
    this.smokeOutline.setActive(on);
  }

  /** True when the smoke silhouette overlay should composite this frame. */
  get smokeOutlineActive(): boolean {
    return this.smokeOutline.active;
  }

  /**
   * Composite Sobel outline of the player onto the backbuffer (after main render).
   */
  paintSmokeOutlineOverlay(
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    camera: THREE.Camera
  ): void {
    this.smokeOutline.paintOverlay(renderer, scene, camera);
  }

  setDungeon(dungeon: DungeonMap | null): void {
    this.body.setDungeon(dungeon);
  }

  respawnAt(
    spawn?: { x: number; y: number; z: number },
    facing?: number
  ): void {
    this.body.respawnAt(spawn, facing);
    this.syncTransform();
  }

  get iFrames(): boolean {
    return this.body.iFrames;
  }

  /** Crowd-control lock (rival void / stun). */
  applyBodyLock(req: BodyLockRequest): void {
    this.body.applyLock(req);
    this.syncTransform();
  }

  get activeAnim(): string {
    return this.rig.activeClip ?? '—';
  }

  hasAnim(key: Parameters<CharacterRig['hasClip']>[0]): boolean {
    return this.rig.hasClip(key);
  }

  playMeleeAttack(duration = 0.7): void {
    this.attackTimer = duration;
  }

  get isAttacking(): boolean {
    return this.attackTimer > 0;
  }

  setCasting(on: boolean): void {
    this.body.setCasting(on);
  }

  get isCasting(): boolean {
    return this.body.isCasting;
  }

  setExternalMoveMult(mult: number): void {
    this.body.setExternalMoveMult(mult);
  }

  fling(dir: THREE.Vector3 | null, strength: number): void {
    this.body.fling(dir, strength);
  }

  /** ARCH-012: body-level linear knock. */
  knockLinear(dirX: number, dirZ: number, speed: number): void {
    this.body.knockLinear(dirX, dirZ, speed);
  }

  /** Cancel melee latch / cast pose so blast owns the body. */
  interruptCombat(): void {
    this.attackTimer = 0;
    this.body.setCasting(false);
  }

  applyBlastFling(dir: THREE.Vector3 | null, strength: number): void {
    this.interruptCombat();
    this.body.fling(dir, strength);
  }

  applyBlastKnock(dirX: number, dirZ: number, speed: number): void {
    this.interruptCombat();
    this.body.knockLinear(dirX, dirZ, speed);
  }

  /** ARCH-012: hard XZ place. */
  placeXZ(x: number, z: number): void {
    this.body.placeXZ(x, z);
    this.syncTransform();
  }

  syncRoot(): void {
    this.syncTransform();
  }

  update(dt: number): void {
    this.attackTimer = Math.max(0, this.attackTimer - dt);

    const intent = this.buildIntent();
    this.body.update(dt, intent);

    const hasMove =
      intent.wishX * intent.wishX + intent.wishZ * intent.wishZ > 1e-6;
    const hSpeed = Math.hypot(this.body.velocity.x, this.body.velocity.z);
    this.syncTransform();
    driveLocoVisual({
      body: this.body,
      rig: this.rig,
      dt,
      hasMove,
      hSpeed,
      attacking: this.attackTimer > 0,
      casting: this.body.isCasting,
    });
    this.smokeOutline.tick(dt);
  }

  /**
   * ARCH-005: drive loco visual without wish input (body lock / freefall / crunch).
   */
  tickVisual(dt: number): void {
    this.attackTimer = Math.max(0, this.attackTimer - dt);
    const hSpeed = Math.hypot(this.body.velocity.x, this.body.velocity.z);
    this.syncTransform();
    driveLocoVisual({
      body: this.body,
      rig: this.rig,
      dt,
      hasMove: false,
      hSpeed,
      attacking: this.attackTimer > 0,
      casting: this.body.isCasting,
    });
    this.smokeOutline.tick(dt);
  }

  private buildIntent(): MoveIntent {
    const doubleTap = this.input.consumeDoubleTap();
    const shiftDodge = this.input.consumeDodgeTap();
    const jumpPressed = this.input.consumeJumpTap();
    const crouchHeld = this.input.crouch;
    // Run is default — no hold-sprint. sprintHeld kept true for loco RunFast.
    const sprintHeld = !crouchHeld;

    const axis = moveAxisFromCodes(this.input.down);
    const hasMove = axis.x !== 0 || axis.z !== 0;
    const fwd = this.camera.forwardFlat;
    const right = this.camera.rightFlat;
    let wishX = 0;
    let wishZ = 0;
    if (hasMove) {
      this.wishScratch
        .copy(fwd)
        .multiplyScalar(-axis.z)
        .addScaledVector(right, axis.x);
      if (this.wishScratch.lengthSq() > 1e-6) {
        this.wishScratch.normalize();
        wishX = this.wishScratch.x;
        wishZ = this.wishScratch.z;
      }
    }

    return {
      wishX,
      wishZ,
      jumpPressed,
      crouchHeld,
      sprintHeld,
      dodgePressed: !!doubleTap || shiftDodge,
      idleFaceX: fwd.x,
      idleFaceZ: fwd.z,
    };
  }

  private syncTransform(): void {
    this.rig.root.position.copy(this.body.position);
    this.rig.root.rotation.y = this.body.facing;
    // ARCH-006: squash skeleton only — gear on rig.root stays unscaled
    const s = this.body.visualScale;
    this.rig.setVisualScale(s.x, s.y, s.z);
  }
}
