import * as THREE from "three";
import type { InputSystem } from "./InputSystem";
import type { LadderZone, PhysicsWorld } from "../world/PhysicsWorld";
import type { VillageLayout } from "../types";

/** First-person kinematic controller: jalan, lari, lompat, tangga, dan panjat loteng. */
export class PlayerController {
  readonly feet = new THREE.Vector3();
  yaw = 0;
  pitch = 0;
  grounded = false;

  private vy = 0;
  private bobPhase = 0;
  private jumpBuffer = 0;
  private coyote = 0;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly input: InputSystem;
  private readonly physics: PhysicsWorld;
  private readonly spawn: THREE.Vector3;
  private readonly spawnYaw: number;
  private readonly velocity = new THREE.Vector3();
  private climbZone: LadderZone | null = null;

  constructor(camera: THREE.PerspectiveCamera, input: InputSystem, physics: PhysicsWorld, layout: VillageLayout) {
    this.camera = camera;
    this.input = input;
    this.physics = physics;

    const [sx, , sz] = layout.spawn.pos;
    const ground = physics.groundHeight(sx, sz);
    this.feet.set(sx, ground + 0.08, sz);
    this.spawn = this.feet.clone();

    const [lx, , lz] = layout.spawn.lookAt;
    this.yaw = Math.atan2(-(lx - sx), -(lz - sz));
    this.spawnYaw = this.yaw;
    this.pitch = -0.02;
    this.syncCamera(0);
  }

  get isMoving(): boolean {
    return this.velocity.lengthSq() > 0.4;
  }

  get speed(): number {
    return Math.hypot(this.velocity.x, this.velocity.z);
  }

  private syncCamera(bob: number): void {
    this.camera.position.set(this.feet.x, this.feet.y + 1.62 + bob, this.feet.z);
    this.camera.rotation.set(this.pitch, this.yaw, 0, "YXZ");
  }

  update(dt: number): void {
    const look = this.input.takeLook();
    const sens = this.input.isTouch ? 0.0032 : 0.0021;
    this.yaw -= look.x * sens;
    this.pitch -= look.y * sens;
    const limit = Math.PI / 2 - 0.12;
    this.pitch = Math.max(-limit, Math.min(limit, this.pitch));

    const move = this.input.move;
    const forwardX = -Math.sin(this.yaw);
    const forwardZ = -Math.cos(this.yaw);
    const rightX = Math.cos(this.yaw);
    const rightZ = -Math.sin(this.yaw);

    const ladder = this.physics.ladderAt(this.feet);
    // masuk mode panjat saat menekan maju di zona tangga loteng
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

    // akselerasi/decelerasi terpisah: start tidak "ngebut" mendadak, stop tidak melayang
    const hasInput = Math.hypot(wishX, wishZ) > 0.01;
    const accel = this.grounded || ladder ? (hasInput ? 13 : 20) : hasInput ? 5.5 : 3;
    const k = Math.min(1, accel * dt);
    this.velocity.x += (wishX - this.velocity.x) * k;
    this.velocity.z += (wishZ - this.velocity.z) * k;

    if (this.climbZone) {
      this.vy = move.y * 2.4;
    } else {
      // gravitasi 2x lebih kuat saat jatuh supaya lompat terasa responsif
      const g = this.vy < 0 ? 34 : 26;
      this.vy -= g * dt;
      if (this.input.takeJump()) this.jumpBuffer = 0.26;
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

    const desired = new THREE.Vector3(this.velocity.x * dt, this.vy * dt, this.velocity.z * dt);
    const result = this.physics.movePlayer(this.feet, desired);
    const moved = result.position.clone().sub(this.feet);
    this.feet.copy(result.position);
    this.grounded = result.grounded;

    // hentikan velocity bila tertahan dinding
    if (Math.abs(moved.x) < Math.abs(desired.x) * 0.35) this.velocity.x *= 0.4;
    if (Math.abs(moved.z) < Math.abs(desired.z) * 0.35) this.velocity.z *= 0.4;
    // vy hanya dinolkan saat benar-benar mendarat; jangan saat masih jatuh
    if (this.grounded && this.vy < 0) this.vy = -1.2;

    // jangan pernah jatuh menembus dunia
    if (this.feet.y < -8) {
      this.feet.copy(this.spawn);
      this.vy = 0;
    }

    const speedNow = Math.hypot(this.velocity.x, this.velocity.z);
    if (this.grounded && speedNow > 0.6) {
      this.bobPhase += dt * (this.input.sprint ? 12 : 8.4);
    } else {
      this.bobPhase += dt * 2;
    }
    const bob = this.grounded ? Math.sin(this.bobPhase) * Math.min(0.045, speedNow * 0.008) : 0;
    this.syncCamera(bob);
  }

  /** Kembali ke titik awal kampung (tombol "Titik awal" / tombol R). */
  respawn(): void {
    const ground = this.physics.groundHeight(this.spawn.x, this.spawn.z);
    this.feet.set(this.spawn.x, ground + 0.08, this.spawn.z);
    this.velocity.set(0, 0, 0);
    this.vy = 0;
    this.yaw = this.spawnYaw;
    this.pitch = -0.02;
    this.syncCamera(0);
  }

  /** Arah pandang untuk raycast interaksi. */
  lookDirection(target = new THREE.Vector3()): THREE.Vector3 {
    return this.camera.getWorldDirection(target);
  }
}
