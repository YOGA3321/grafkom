import * as THREE from "three";
import RAPIER from "@dimforge/rapier3d-compat";
import type { CollidersFile, CylinderCollider, HousePlacement } from "../types";

export interface LadderZone {
  min: THREE.Vector3;
  max: THREE.Vector3;
  house: HousePlacement;
}

export interface PhysicsWorldInput {
  terrain: THREE.Object3D;
  roads: THREE.Object3D;
  /** Mesh gabungan kubur batu, tiang batu, dan tembok (sudah di-bake ke ruang dunia). */
  props: THREE.Object3D;
  houses: HousePlacement[];
  colliders: CollidersFile;
  /** Collider silinder tambahan (batang pohon). */
  decorativeColliders?: CylinderCollider[];
}

interface Box {
  center: THREE.Vector3;
  half: THREE.Vector3;
  min: THREE.Vector3;
  max: THREE.Vector3;
}

function boxFrom(min: THREE.Vector3, max: THREE.Vector3): Box {
  return {
    center: min.clone().add(max).multiplyScalar(0.5),
    half: max.clone().sub(min).multiplyScalar(0.5),
    min: min.clone(),
    max: max.clone(),
  };
}

/** Konversi bbox Blender (Z-up) ke Box lokal Three.js (Y-up). */
function toThreeBox(min: [number, number, number], max: [number, number, number]): Box {
  return boxFrom(
    new THREE.Vector3(min[0], min[2], -max[1]),
    new THREE.Vector3(max[0], max[2], -min[1]),
  );
}

/**
 * Rapier3D: trimesh terrain + jalan + props (kubur batu/tiang/tembok) + silinder
 * batang pohon + proxy collider per rumah (lantai, 4 dinding
 * dengan pintu depan, tangga beranda, tangga belakang, dek, loteng) + character controller.
 */
export class PhysicsWorld {
  /** Dekorasi solid untuk pemain, tapi diabaikan raycast ketinggian tanah. */
  private static readonly DECOR_GROUP = 0x0002ffff;
  /** Query raycast tanah: hanya collider grup 1 (terrain, jalan, rumah). */
  private static readonly GROUND_RAY_GROUP = 0xffff0001;

  readonly world: RAPIER.World;
  readonly ladderZones: LadderZone[] = [];

  private readonly controller: RAPIER.KinematicCharacterController;
  private readonly playerBody: RAPIER.RigidBody;
  private readonly playerCollider: RAPIER.Collider;
  private accumulator = 0;
  private readonly fixed = 1 / 60;

  private constructor(world: RAPIER.World) {
    this.world = world;
    this.controller = world.createCharacterController(0.06);
    this.controller.enableAutostep(0.45, 0.04, true);
    this.controller.enableSnapToGround(0.45);
    this.controller.setMaxSlopeClimbAngle((68 * Math.PI) / 180);
    this.controller.setMinSlopeSlideAngle((73 * Math.PI) / 180);
    this.controller.setApplyImpulsesToDynamicBodies(false);

    this.playerBody = world.createRigidBody(
      RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(0, 3, 0),
    );
    this.playerCollider = world.createCollider(
      RAPIER.ColliderDesc.capsule(0.6, 0.34).setFriction(0.2),
      this.playerBody,
    );
  }

  static async create(input: PhysicsWorldInput): Promise<PhysicsWorld> {
    await RAPIER.init();
    const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
    world.timestep = 1 / 60;
    const physics = new PhysicsWorld(world);
    physics.buildStaticMesh(input.terrain);
    physics.buildStaticMesh(input.roads);
    // props batu/tiang/tembok: satu trimesh statis, ditandai sebagai dekorasi
    physics.buildStaticMesh(input.props, true);
    physics.buildCylinders(input.decorativeColliders ?? []);
    physics.buildHouses(input.houses, input.colliders);
    world.step();
    return physics;
  }

  private buildStaticMesh(obj: THREE.Object3D, decorative = false): void {
    obj.updateWorldMatrix(true, false);
    obj.traverse((child) => {
      const mesh = child as THREE.Mesh;
      if (!mesh.isMesh || !mesh.geometry) return;
      const geo = mesh.geometry as THREE.BufferGeometry;
      const posAttr = geo.attributes.position as THREE.BufferAttribute | undefined;
      const index = geo.index;
      if (!posAttr || !index) return;

      const matrix = mesh.matrixWorld;
      const verts = new Float32Array(posAttr.count * 3);
      const v = new THREE.Vector3();
      for (let i = 0; i < posAttr.count; i++) {
        v.fromBufferAttribute(posAttr, i).applyMatrix4(matrix);
        verts[i * 3] = v.x;
        verts[i * 3 + 1] = v.y;
        verts[i * 3 + 2] = v.z;
      }
      const indices = new Uint32Array(index.count);
      for (let i = 0; i < index.count; i++) indices[i] = index.getX(i);

      const desc = RAPIER.ColliderDesc.trimesh(verts, indices).setFriction(0.9);
      if (decorative) desc.setCollisionGroups(PhysicsWorld.DECOR_GROUP);
      const body = this.world.createRigidBody(RAPIER.RigidBodyDesc.fixed());
      this.world.createCollider(desc, body);
    });
  }

  /** Tiang lentera & batang pohon sebagai silinder solid. */
  private buildCylinders(specs: CylinderCollider[]): void {
    if (!specs.length) return;
    const body = this.world.createRigidBody(RAPIER.RigidBodyDesc.fixed());
    for (const s of specs) {
      const desc = RAPIER.ColliderDesc.cylinder(Math.max(0.02, s.height / 2), Math.max(0.03, s.radius))
        .setTranslation(s.x, s.y, s.z)
        .setFriction(0.8)
        .setCollisionGroups(PhysicsWorld.DECOR_GROUP);
      this.world.createCollider(desc, body);
    }
  }

  private addRamp(
    body: RAPIER.RigidBody,
    width: number,
    z0: number,
    y0: number,
    z1: number,
    y1: number,
    x = 0,
    friction = 1.0,
  ): void {
    const dz = z1 - z0;
    const dy = y1 - y0;
    const len = Math.hypot(dz, dy);
    const angle = Math.atan2(dy, -dz);
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), angle);
    this.world.createCollider(
      RAPIER.ColliderDesc.cuboid(width / 2, 0.08, len / 2)
        .setTranslation(x, (y0 + y1) / 2, (z0 + z1) / 2)
        .setRotation(q)
        .setFriction(friction),
      body,
    );
  }

  private addBox(body: RAPIER.RigidBody, center: THREE.Vector3, half: THREE.Vector3, friction = 0.85): void {
    if (half.x <= 0.001 || half.y <= 0.001 || half.z <= 0.001) return;
    this.world.createCollider(
      RAPIER.ColliderDesc.cuboid(half.x, half.y, half.z)
        .setTranslation(center.x, center.y, center.z)
        .setFriction(friction),
      body,
    );
  }

  private buildHouses(houses: HousePlacement[], colliders: CollidersFile): void {
    const parts = colliders.parts;
    const floor = parts.floor ? toThreeBox(parts.floor.min, parts.floor.max) : null;
    const walls = parts.walls ? toThreeBox(parts.walls.min, parts.walls.max) : null;
    const front = parts.front_stairs ? toThreeBox(parts.front_stairs.min, parts.front_stairs.max) : null;
    const back = parts.back_stairs ? toThreeBox(parts.back_stairs.min, parts.back_stairs.max) : null;
    const loft = parts.loft_floor ? toThreeBox(parts.loft_floor.min, parts.loft_floor.max) : null;
    const deck = parts.back_deck ? toThreeBox(parts.back_deck.min, parts.back_deck.max) : null;
    const ladder = parts.loft_ladder ? toThreeBox(parts.loft_ladder.min, parts.loft_ladder.max) : null;

    for (const house of houses) {
      const body = this.world.createRigidBody(
        RAPIER.RigidBodyDesc.fixed()
          .setTranslation(house.pos[0], house.pos[1], house.pos[2])
          .setRotation(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), house.rotY)),
      );

      if (floor) {
        // pangkas tepi depan lantai sampai ujung atas ramp (sisi dalam tangga)
        const fMin = new THREE.Vector3(floor.min.x, floor.min.y, floor.min.z);
        const fMax = new THREE.Vector3(floor.max.x, floor.max.y, front ? front.min.z + 0.05 : floor.max.z);
        const slab = boxFrom(fMin, fMax);
        this.addBox(body, slab.center, slab.half, 0.95);
      }

      if (walls) {
        const t = 0.16;
        const cx = walls.center.x;
        const cz = walls.center.z;
        const hx = walls.half.x;
        const hz = walls.half.z;
        const hy = walls.half.y;
        const cy = walls.center.y;
        // dinding kiri & kanan
        this.addBox(body, new THREE.Vector3(cx - hx + t, cy, cz), new THREE.Vector3(t, hy, hz));
        this.addBox(body, new THREE.Vector3(cx + hx - t, cy, cz), new THREE.Vector3(t, hy, hz));
        // dinding belakang
        this.addBox(body, new THREE.Vector3(cx, cy, cz - hz + t), new THREE.Vector3(hx, hy, t));
        // dinding depan (sisi +Z) dengan bukaan pintu sesuai posisi mesh (-2.10..-1.18 m)
        const doorCenter = -1.64;
        const doorHalf = 0.56;
        const wallMinX = cx - hx;
        const wallMaxX = cx + hx;
        const doorMinX = Math.max(wallMinX, doorCenter - doorHalf);
        const doorMaxX = Math.min(wallMaxX, doorCenter + doorHalf);
        const leftHalf = (doorMinX - wallMinX) / 2;
        const rightHalf = (wallMaxX - doorMaxX) / 2;
        if (leftHalf > 0.1) {
          this.addBox(
            body,
            new THREE.Vector3((wallMinX + doorMinX) / 2, cy, cz + hz - t),
            new THREE.Vector3(leftHalf, hy, t),
          );
        }
        if (rightHalf > 0.1) {
          this.addBox(
            body,
            new THREE.Vector3((doorMaxX + wallMaxX) / 2, cy, cz + hz - t),
            new THREE.Vector3(rightHalf, hy, t),
          );
        }
        // meja huruf U di tengah rumah (tidak bisa ditembus)
        this.addBox(body, new THREE.Vector3(cx, 1.55, cz), new THREE.Vector3(1.9, 0.55, 1.7), 0.7);
      }

      // tangga beranda -> ramp dari kaki tangga (z luar) ke tepi lantai.
      // Arah harus naik menuju rumah, bukan sebaliknya.
      if (front) {
        const topZ = front.min.z;
        const topY = floor ? floor.max.y : 1.0;
        // mulai sedikit di bawah/di luar tangga supaya ujung ramp tidak menjadi
        // dinding kecil yang menahan karakter (autostep gagal di tepi miring)
        this.addRamp(
          body,
          front.half.x * 2,
          front.max.z + 0.9,
          front.min.y - 0.45,
          topZ,
          topY,
          front.center.x,
        );
      }

      // tangga belakang -> ramp menuju dek
      if (back) {
        this.addRamp(
          body,
          Math.max(back.half.x * 2, 0.8),
          back.max.z,
          1.0,
          back.min.z,
          3.0,
          back.center.x,
        );
      }

      if (deck) {
        // dek belakang pada Y 2.68 (platform)
        this.addBox(
          body,
          new THREE.Vector3(deck.center.x, 3.0, deck.center.z),
          new THREE.Vector3(Math.abs(deck.half.x), 0.08, Math.abs(deck.half.z)),
          0.9,
        );
      }

      if (loft) {
        // lubang hatch di atas tangga loteng (x>0.8, z -1.05..0.1)
        const y = loft.center.y;
        const hy = loft.half.y;
        const slab = (xmin: number, xmax: number, zmin: number, zmax: number): void => {
          if (xmax - xmin < 0.05 || zmax - zmin < 0.05) return;
          const b = boxFrom(
            new THREE.Vector3(xmin, y - hy, zmin),
            new THREE.Vector3(xmax, y + hy, zmax),
          );
          this.addBox(body, b.center, b.half, 0.9);
        };
        const holeX = 0.8;
        const holeZ0 = -1.05;
        const holeZ1 = 0.1;
        slab(loft.min.x, holeX, loft.min.z, loft.max.z);
        slab(holeX, loft.max.x, loft.min.z, holeZ0);
        slab(holeX, loft.max.x, holeZ1, loft.max.z);

        // pagar tak terlihat di tepi loteng: pemain tidak bisa jalan keluar rumah
        const railH = 1.15;
        const t = 0.08;
        const topY = y + hy + railH / 2;
        this.addBox(
          body,
          new THREE.Vector3(loft.min.x + t, topY, loft.center.z),
          new THREE.Vector3(t, railH / 2, loft.half.z),
        );
        this.addBox(
          body,
          new THREE.Vector3(loft.max.x - t, topY, loft.center.z),
          new THREE.Vector3(t, railH / 2, loft.half.z),
        );
        this.addBox(
          body,
          new THREE.Vector3(loft.center.x, topY, loft.min.z + t),
          new THREE.Vector3(loft.half.x, railH / 2, t),
        );
        this.addBox(
          body,
          new THREE.Vector3(loft.center.x, topY, loft.max.z - t),
          new THREE.Vector3(loft.half.x, railH / 2, t),
        );
      }

      if (ladder) {
        const min = ladder.min.clone().add(new THREE.Vector3(house.pos[0], house.pos[1], house.pos[2]));
        const max = ladder.max.clone().add(new THREE.Vector3(house.pos[0], house.pos[1], house.pos[2]));
        // rotasi zona mengikuti rumah
        const center = min.clone().add(max).multiplyScalar(0.5);
        const offset = center.clone().sub(new THREE.Vector3(house.pos[0], house.pos[1], house.pos[2]));
        offset.applyAxisAngle(new THREE.Vector3(0, 1, 0), house.rotY);
        const worldCenter = new THREE.Vector3(house.pos[0], house.pos[1], house.pos[2]).add(offset);
        const half = max.clone().sub(min).multiplyScalar(0.5);
        this.ladderZones.push({
          min: worldCenter.clone().sub(half),
          max: worldCenter.clone().add(half),
          house,
        });
      }

    }
  }

  /** Cari tinggi tanah di (x,z) dengan raycast dari langit (mengabaikan pemain & dekorasi). */
  groundHeight(x: number, z: number): number {
    const ray = new RAPIER.Ray({ x, y: 300, z }, { x: 0, y: -1, z: 0 });
    const hit = this.world.castRay(
      ray,
      400,
      true,
      undefined,
      PhysicsWorld.GROUND_RAY_GROUP,
      this.playerCollider,
      this.playerBody,
    );
    return hit ? 300 - hit.timeOfImpact : 0;
  }

  /** Raycast kamera TPS agar tidak menembus dinding/lantai/atap; mengembalikan jarak aman atau null. */
  raycastCamera(from: THREE.Vector3, to: THREE.Vector3): number | null {
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const dz = to.z - from.z;
    const dist = Math.hypot(dx, dy, dz);
    if (dist < 0.01) return null;
    const ray = new RAPIER.Ray(
      { x: from.x, y: from.y, z: from.z },
      { x: dx / dist, y: dy / dist, z: dz / dist },
    );
    const hit = this.world.castRay(ray, dist, true, undefined, undefined, this.playerCollider, this.playerBody);
    return hit ? hit.timeOfImpact : null;
  }

  /** Gerakkan capsule pemain; mengembalikan posisi kaki baru. */
  movePlayer(current: THREE.Vector3, desired: THREE.Vector3): { position: THREE.Vector3; grounded: boolean } {
    // sinkronkan body ke posisi sekarang (capsule center = kaki + 0.94)
    this.playerBody.setTranslation({ x: current.x, y: current.y + 0.94, z: current.z }, true);
    this.controller.computeColliderMovement(this.playerCollider, {
      x: desired.x,
      y: desired.y,
      z: desired.z,
    });
    const corrected = this.controller.computedMovement();
    const next = new THREE.Vector3(
      current.x + corrected.x,
      current.y + corrected.y,
      current.z + corrected.z,
    );
    this.playerBody.setNextKinematicTranslation({ x: next.x, y: next.y + 0.94, z: next.z });
    return { position: next, grounded: this.controller.computedGrounded() };
  }

  step(dt: number): void {
    this.accumulator += dt;
    let guard = 0;
    while (this.accumulator >= this.fixed && guard < 4) {
      this.world.step();
      this.accumulator -= this.fixed;
      guard++;
    }
  }

  /** Zona tangga loteng yang sedang ditempati (null bila tidak). */
  ladderAt(p: THREE.Vector3): LadderZone | null {
    for (const z of this.ladderZones) {
      if (p.x >= z.min.x && p.x <= z.max.x && p.z >= z.min.z && p.z <= z.max.z && p.y >= z.min.y - 0.4 && p.y <= z.max.y) {
        return z;
      }
    }
    return null;
  }

  dispose(): void {
    this.world.free();
  }
}
