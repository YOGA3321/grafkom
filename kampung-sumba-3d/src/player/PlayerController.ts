import * as THREE from "three";
import type { InputSystem } from "./InputSystem";
import type { LadderZone, PhysicsWorld } from "../world/PhysicsWorld";
import type { VillageLayout } from "../types";
import type { SeatSlot } from "../world/VillageSeats";
import { PLAYER_VARIANTS, SumbaCharacterRig, type CharacterPose, type Gender } from "../characters/SumbaAttire";

export type CameraMode = "fps" | "tps" | "bird";

function lerpAngle(current: number, target: number, factor: number): number {
  let diff = ((target - current + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return current + diff * factor;
}

/**
 * Multi-mode kinematic player controller:
 * - FPS (Orang Pertama): bebas clipping di dalam rumah & tangga loteng
 * - TPS (Orang Ketiga): melihat karakter berbaju adat Sumba + spring-arm anti-tembus dinding
 * - Bird's-Eye (Perspektif Burung): tampilan udara kampung adat & karakter yang dikontrol
 */
export class PlayerController {
  readonly feet = new THREE.Vector3();
  readonly avatarGroup = new THREE.Group();
  yaw = 0;
  pitch = 0;
  grounded = false;

  private mode: CameraMode = "fps";
  private genderValue: Gender = "male";
  private avatarYaw = 0;
  private poseValue: CharacterPose = "stand";
  private greetTimer = 0;
  private eyeHeight = 1.62;

  private vy = 0;
  private bobPhase = 0;
  private jumpBuffer = 0;
  private coyote = 0;
  private tpsDistance = 4.2;
  private birdDistance = 24;
  private birdPitch = 0.88; // ~50° aerial angle showing village layout + player attire
  private pulseTime = 0;

  private readonly camera: THREE.PerspectiveCamera;
  private readonly input: InputSystem;
  private readonly physics: PhysicsWorld;
  private readonly spawn: THREE.Vector3;
  private readonly spawnYaw: number;
  private readonly velocity = new THREE.Vector3();
  private climbZone: LadderZone | null = null;

  private readonly rigs: Record<Gender, SumbaCharacterRig>;
  private readonly birdRing: THREE.Mesh;

  // Reusable scratch vectors (zero per-frame GC allocations)
  private readonly desiredMove = new THREE.Vector3();
  private readonly camTargetPos = new THREE.Vector3();
  private readonly camCurrentPos = new THREE.Vector3();
  private readonly camLookAt = new THREE.Vector3();
  private readonly camCurrentLook = new THREE.Vector3();
  private readonly pivot = new THREE.Vector3();
  private snapCam = true;

  constructor(
    scene: THREE.Scene,
    camera: THREE.PerspectiveCamera,
    input: InputSystem,
    physics: PhysicsWorld,
    layout: VillageLayout,
  ) {
    this.camera = camera;
    this.input = input;
    this.physics = physics;

    // Prebuild both male (Hinggi/Tera/Katopo) and female (Lau/Kabakil/Tiduhai) player avatars
    this.avatarGroup.name = "player-sumba-avatar";
    this.rigs = {
      male: new SumbaCharacterRig(PLAYER_VARIANTS.male, "player-male"),
      female: new SumbaCharacterRig(PLAYER_VARIANTS.female, "player-female"),
    };
    this.avatarGroup.add(this.rigs.male.root, this.rigs.female.root);

    // Subtle glowing marker ring under player feet in Bird's-Eye mode so player is unmistakable from above
    const ringGeo = new THREE.RingGeometry(0.62, 0.88, 28);
    ringGeo.rotateX(-Math.PI / 2);
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0xf4b94b,
      transparent: true,
      opacity: 0.82,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.birdRing = new THREE.Mesh(ringGeo, ringMat);
    this.birdRing.position.y = 0.08;
    this.birdRing.renderOrder = 3;
    this.avatarGroup.add(this.birdRing);
    scene.add(this.avatarGroup);

    const [sx, , sz] = layout.spawn.pos;
    const ground = physics.groundHeight(sx, sz);
    this.feet.set(sx, ground + 0.08, sz);
    this.spawn = this.feet.clone();

    const [lx, , lz] = layout.spawn.lookAt;
    this.yaw = Math.atan2(-(lx - sx), -(lz - sz));
    this.avatarYaw = this.yaw;
    this.spawnYaw = this.yaw;
    this.pitch = -0.02;

    this.applyGenderVisibility();
    this.applyModeState();
    this.syncAvatar(0);
    this.syncCamera(0, 1);
  }

  get cameraMode(): CameraMode {
    return this.mode;
  }

  get gender(): Gender {
    return this.genderValue;
  }

  get isMoving(): boolean {
    return this.velocity.lengthSq() > 0.4;
  }

  get speed(): number {
    return Math.hypot(this.velocity.x, this.velocity.z);
  }

  get isClimbing(): boolean {
    return this.climbZone !== null;
  }

  get isSitting(): boolean {
    return this.poseValue !== "stand";
  }

  get pose(): CharacterPose {
    return this.poseValue;
  }

  sitOnSeat(seat: SeatSlot): void {
    this.feet.copy(seat.pos);
    this.velocity.set(0, 0, 0);
    this.vy = 0;
    this.climbZone = null;
    this.avatarYaw = seat.yaw;
    this.poseValue = seat.pose;
    this.grounded = true;
  }

  toggleSit(nearbySeat: SeatSlot | null): { pose: CharacterPose; seatLabel?: string } {
    if (this.poseValue !== "stand") {
      this.poseValue = "stand";
      return { pose: "stand" };
    }
    if (this.climbZone || !this.grounded) return { pose: "stand" };
    if (nearbySeat) {
      this.sitOnSeat(nearbySeat);
      return { pose: nearbySeat.pose, seatLabel: nearbySeat.label };
    }
    this.velocity.set(0, 0, 0);
    this.poseValue = "sit-ground";
    return { pose: "sit-ground" };
  }

  triggerGreet(): void {
    this.greetTimer = 2.1;
  }

  setCameraMode(next: CameraMode): void {
    if (this.mode === next) return;
    const prev = this.mode;
    this.mode = next;
    if (prev === "fps") {
      this.camCurrentPos.copy(this.camera.position);
      this.camCurrentLook.set(this.feet.x, this.feet.y + 1.35, this.feet.z);
    }
    if (next === "tps") {
      this.pitch = THREE.MathUtils.clamp(this.pitch, -0.78, 0.35);
      if (Math.abs(this.pitch) < 0.05) this.pitch = -0.22;
    } else if (next === "fps") {
      this.pitch = THREE.MathUtils.clamp(this.pitch, -1.2, 1.2);
      this.snapCam = true;
    }
    this.applyModeState();
  }

  cycleCameraMode(): CameraMode {
    const order: CameraMode[] = ["fps", "tps", "bird"];
    const next = order[(order.indexOf(this.mode) + 1) % order.length];
    this.setCameraMode(next);
    return next;
  }

  setGender(next: Gender): void {
    if (this.genderValue === next) return;
    this.genderValue = next;
    this.applyGenderVisibility();
  }

  toggleGender(): Gender {
    const next: Gender = this.genderValue === "male" ? "female" : "male";
    this.setGender(next);
    return next;
  }

  private applyGenderVisibility(): void {
    this.rigs.male.root.visible = this.genderValue === "male";
    this.rigs.female.root.visible = this.genderValue === "female";
  }

  private applyModeState(): void {
    this.avatarGroup.visible = this.mode !== "fps";
    this.birdRing.visible = this.mode === "bird";
    this.input.setFreeCursorMode(this.mode === "bird");
  }

  private syncAvatar(dt: number): void {
    this.avatarGroup.position.copy(this.feet);
    this.avatarGroup.rotation.y = this.avatarYaw;

    if (this.birdRing.visible) {
      this.pulseTime += dt;
      const s = 1 + Math.sin(this.pulseTime * 3.8) * 0.1;
      this.birdRing.scale.set(s, 1, s);
    }

    const activeRig = this.rigs[this.genderValue];
    activeRig.updateAnimation(dt, {
      speed: this.speed,
      sprint: this.input.sprint,
      grounded: this.grounded,
      climbing: this.climbZone !== null,
      talking: false,
      pose: this.poseValue,
      greeting: this.greetTimer > 0,
    });
  }

  private syncCamera(bob: number, dt: number): void {
    const targetEye =
      this.poseValue === "sit-ground" ? 0.96 : this.poseValue === "sit-bench" ? 1.2 : 1.62;
    this.eyeHeight += (targetEye - this.eyeHeight) * Math.min(1, dt * 10);

    if (this.mode === "fps") {
      this.camera.position.set(this.feet.x, this.feet.y + this.eyeHeight + bob, this.feet.z);
      this.camera.rotation.set(this.pitch, this.yaw, 0, "YXZ");
      this.camCurrentPos.copy(this.camera.position);
      return;
    }

    const smooth = this.snapCam ? 1 : Math.min(1, dt * 11);
    this.snapCam = false;

    if (this.mode === "tps") {
      const pivotH = this.eyeHeight - 0.14;
      this.pivot.set(this.feet.x, this.feet.y + pivotH, this.feet.z);
      const cp = Math.cos(this.pitch);
      const sp = Math.sin(this.pitch);
      const sy = Math.sin(this.yaw);
      const cy = Math.cos(this.yaw);

      // Desired camera behind player along yaw/pitch
      const ox = sy * cp * this.tpsDistance;
      const oy = -sp * this.tpsDistance + 0.35;
      const oz = cy * cp * this.tpsDistance;
      this.camTargetPos.set(this.pivot.x + ox, this.pivot.y + oy, this.pivot.z + oz);

      // Prevent camera from clipping through house walls, roofs, or terrain
      const hitToi = this.physics.raycastCamera(this.pivot, this.camTargetPos);
      if (hitToi !== null) {
        const fullDist = this.pivot.distanceTo(this.camTargetPos);
        const safeDist = Math.max(0.85, hitToi - 0.28);
        if (safeDist < fullDist && fullDist > 0.01) {
          const ratio = safeDist / fullDist;
          this.camTargetPos.lerpVectors(this.pivot, this.camTargetPos, ratio);
        }
      }

      // Keep camera slightly above terrain
      const camGround = this.physics.groundHeight(this.camTargetPos.x, this.camTargetPos.z);
      if (this.camTargetPos.y < camGround + 0.35) {
        this.camTargetPos.y = camGround + 0.35;
      }

      this.camLookAt.set(this.feet.x, this.feet.y + pivotH - 0.1, this.feet.z);
    } else {
      // Bird's-Eye Perspective (elevated aerial view tracking controlled character)
      const horiz = Math.cos(this.birdPitch) * this.birdDistance;
      const height = Math.sin(this.birdPitch) * this.birdDistance;
      this.camTargetPos.set(
        this.feet.x + Math.sin(this.yaw) * horiz,
        this.feet.y + 1.2 + height,
        this.feet.z + Math.cos(this.yaw) * horiz,
      );
      this.camLookAt.set(this.feet.x, this.feet.y + 0.95, this.feet.z);
    }

    if (smooth >= 1) {
      this.camCurrentPos.copy(this.camTargetPos);
      this.camCurrentLook.copy(this.camLookAt);
    } else {
      this.camCurrentPos.lerp(this.camTargetPos, smooth);
      this.camCurrentLook.lerp(this.camLookAt, smooth);
    }

    this.camera.position.copy(this.camCurrentPos);
    this.camera.lookAt(this.camCurrentLook);
  }

  update(dt: number): void {
    const look = this.input.takeLook();
    const zoom = this.input.takeZoom();
    const sens = this.input.isTouch ? 0.0032 : 0.0021;

    this.yaw -= look.x * sens;
    if (this.mode === "bird") {
      this.birdPitch = THREE.MathUtils.clamp(this.birdPitch + look.y * sens * 0.85, 0.52, 1.34);
      if (zoom !== 0) {
        this.birdDistance = THREE.MathUtils.clamp(this.birdDistance + zoom * 2.4, 11, 46);
      }
    } else if (this.mode === "tps") {
      this.pitch = THREE.MathUtils.clamp(this.pitch - look.y * sens, -0.82, 0.45);
      if (zoom !== 0) {
        this.tpsDistance = THREE.MathUtils.clamp(this.tpsDistance + zoom * 0.45, 2.5, 7.2);
      }
    } else {
      this.pitch -= look.y * sens;
      const limit = Math.PI / 2 - 0.12;
      this.pitch = Math.max(-limit, Math.min(limit, this.pitch));
    }

    if (this.greetTimer > 0) this.greetTimer = Math.max(0, this.greetTimer - dt);

    const move = this.input.move;
    const jumpPressed = this.input.takeJump();
    if (this.poseValue !== "stand") {
      if (Math.hypot(move.x, move.y) > 0.15 || jumpPressed) {
        this.poseValue = "stand";
      } else {
        this.velocity.set(0, 0, 0);
        this.syncAvatar(dt);
        this.syncCamera(0, dt);
        return;
      }
    }

    const forwardX = -Math.sin(this.yaw);
    const forwardZ = -Math.cos(this.yaw);
    const rightX = Math.cos(this.yaw);
    const rightZ = -Math.sin(this.yaw);

    const ladder = this.physics.ladderAt(this.feet);
    if (ladder && move.y > 0.2) this.climbZone = ladder;
    if (this.climbZone) {
      const z = this.climbZone;
      const atTop = this.feet.y >= z.max.y - 0.15;
      const atBottom = this.feet.y <= z.min.y + 0.05;
      if ((atTop && move.y > 0.2) || (atBottom && move.y < -0.2) || Math.abs(move.y) < 0.12) {
        this.climbZone = null;
      }
    }

    const baseSpeed = this.input.sprint ? 6.5 : 3.95;
    const speed = this.climbZone ? 0 : baseSpeed;

    const wishX = (forwardX * move.y + rightX * move.x) * speed;
    const wishZ = (forwardZ * move.y + rightZ * move.x) * speed;

    const hasInput = Math.hypot(wishX, wishZ) > 0.01;
    const accel = this.grounded || ladder ? (hasInput ? 13 : 20) : hasInput ? 5.5 : 3;
    const k = Math.min(1, accel * dt);
    this.velocity.x += (wishX - this.velocity.x) * k;
    this.velocity.z += (wishZ - this.velocity.z) * k;

    if (this.climbZone) {
      this.vy = move.y * 2.4;
    } else {
      const g = this.vy < 0 ? 34 : 26;
      this.vy -= g * dt;
      if (jumpPressed) this.jumpBuffer = 0.26;
      this.coyote = this.grounded ? 0.1 : Math.max(0, this.coyote - dt);
      if (this.jumpBuffer > 0 && this.coyote > 0) {
        this.vy = 7.6;
        this.jumpBuffer = 0;
        this.coyote = 0;
        this.grounded = false;
      }
    }
    this.jumpBuffer = Math.max(0, this.jumpBuffer - dt);
    this.vy = Math.max(this.vy, -38);

    this.desiredMove.set(this.velocity.x * dt, this.vy * dt, this.velocity.z * dt);
    const result = this.physics.movePlayer(this.feet, this.desiredMove);
    const dx = result.position.x - this.feet.x;
    const dz = result.position.z - this.feet.z;
    this.feet.copy(result.position);
    this.grounded = result.grounded;

    if (Math.abs(dx) < Math.abs(this.desiredMove.x) * 0.35) this.velocity.x *= 0.4;
    if (Math.abs(dz) < Math.abs(this.desiredMove.z) * 0.35) this.velocity.z *= 0.4;
    if (this.grounded && this.vy < 0) this.vy = -1.2;

    if (this.feet.y < -8) {
      this.feet.copy(this.spawn);
      this.vy = 0;
    }

    const speedNow = Math.hypot(this.velocity.x, this.velocity.z);
    if (this.climbZone) {
      this.avatarYaw = lerpAngle(this.avatarYaw, this.yaw, Math.min(1, dt * 10));
    } else if (speedNow > 0.35) {
      const moveYaw = Math.atan2(-this.velocity.x, -this.velocity.z);
      this.avatarYaw = lerpAngle(this.avatarYaw, moveYaw, Math.min(1, dt * 12));
    } else if (this.mode === "fps") {
      this.avatarYaw = this.yaw;
    }

    if (this.grounded && speedNow > 0.6) {
      this.bobPhase += dt * (this.input.sprint ? 12 : 8.4);
    } else {
      this.bobPhase += dt * 2;
    }
    const bob = this.grounded ? Math.sin(this.bobPhase) * Math.min(0.045, speedNow * 0.008) : 0;

    this.syncAvatar(dt);
    this.syncCamera(bob, dt);
  }

  /** Kembali ke titik awal kampung (tombol R). */
  respawn(): void {
    const ground = this.physics.groundHeight(this.spawn.x, this.spawn.z);
    this.feet.set(this.spawn.x, ground + 0.08, this.spawn.z);
    this.velocity.set(0, 0, 0);
    this.vy = 0;
    this.poseValue = "stand";
    this.greetTimer = 0;
    this.yaw = this.spawnYaw;
    this.avatarYaw = this.spawnYaw;
    this.pitch = this.mode === "tps" ? -0.22 : -0.02;
    this.snapCam = true;
    this.syncAvatar(0);
    this.syncCamera(0, 1);
  }

  /** Arah pandang untuk raycast interaksi. */
  lookDirection(target = new THREE.Vector3()): THREE.Vector3 {
    return this.camera.getWorldDirection(target);
  }

  dispose(): void {
    this.birdRing.geometry.dispose();
    (this.birdRing.material as THREE.Material).dispose();
  }
}
