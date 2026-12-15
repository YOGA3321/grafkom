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
  /** Grup pemain: bertumbukan dengan dunia (0x0001) & dekorasi (0x0002), mengabaikan collider khusus kamera (0x0004). */
  private static readonly PLAYER_GROUP = 0x00010003;
  /** Dekorasi solid untuk pemain & kamera, tapi diabaikan raycast ketinggian tanah. */
  private static readonly DECOR_GROUP = 0x0002ffff;
  /** Collider atap & menara khusus kamera TPS (tidak mengganggu gerak pemain/tangga maupun raycast tanah). */
  private static readonly CAMERA_ROOF_GROUP = 0x00040008;
  /** Query kamera TPS: mengecek dunia (0x0001), dekorasi (0x0002), dan atap/menara rumah (0x0004). */
  private static readonly CAMERA_QUERY_GROUP = 0x00080007;
  /** Query raycast tanah: hanya collider grup 1 (terrain, jalan, lantai rumah). */
  private static readonly GROUND_RAY_GROUP = 0xffff0001;
  private static readonly IDENTITY_ROT = { x: 0, y: 0, z: 0, w: 1 };

  readonly world: RAPIER.World;
  readonly ladderZones: LadderZone[] = [];

  private readonly controller: RAPIER.KinematicCharacterController;
  private readonly playerBody: RAPIER.RigidBody;
  private readonly playerCollider: RAPIER.Collider;
  private readonly camProbeBall = new RAPIER.Ball(0.22);
  private readonly ceilProbeBall = new RAPIER.Ball(0.18);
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
      RAPIER.ColliderDesc.capsule(0.6, 0.34)
        .setFriction(0.2)
        .setCollisionGroups(PhysicsWorld.PLAYER_GROUP),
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

  /** Bidang miring atap sepanjang sumbu Z (depan/belakang) khusus penahan kamera TPS. */
  private addCameraRoofSlopeZ(
    body: RAPIER.RigidBody,
    widthX: number,
    z0: number,
    y0: number,
    z1: number,
    y1: number,
    thickness = 0.12,
  ): void {
    const dz = z1 - z0;
    const dy = y1 - y0;
    const len = Math.hypot(dz, dy);
    const angle = Math.atan2(dy, -dz);
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), angle);
    this.world.createCollider(
      RAPIER.ColliderDesc.cuboid(widthX / 2, thickness / 2, len / 2)
        .setTranslation(0, (y0 + y1) / 2, (z0 + z1) / 2)
        .setRotation(q)
        .setCollisionGroups(PhysicsWorld.CAMERA_ROOF_GROUP),
      body,
    );
  }

  /** Bidang miring atap sepanjang sumbu X (kanan/kiri) khusus penahan kamera TPS. */
  private addCameraRoofSlopeX(
    body: RAPIER.RigidBody,
    depthZ: number,
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    thickness = 0.12,
  ): void {
    const dx = x1 - x0;
    const dy = y1 - y0;
    const len = Math.hypot(dx, dy);
    const angle = Math.atan2(dy, dx);
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), angle);
    this.world.createCollider(
      RAPIER.ColliderDesc.cuboid(len / 2, thickness / 2, depthZ / 2)
        .setTranslation((x0 + x1) / 2, (y0 + y1) / 2, 0)
        .setRotation(q)
        .setCollisionGroups(PhysicsWorld.CAMERA_ROOF_GROUP),
      body,
    );
  }

  /**
   * 8 bidang miring atap Uma Mbatangu (4 lereng bawah + 4 menara atas + penutup puncak)
   * sesuai profil rangka bambu dalam, agar kamera TPS tidak pernah menembus atap/rangka.
   */
  private addHouseRoofCameraColliders(body: RAPIER.RigidBody): void {
    // 1. Lereng atap bawah (dari cucuran beranda Y≈2.15 menuju pangkal menara Y≈4.85)
    this.addCameraRoofSlopeZ(body, 11.6, 7.25, 2.15, 1.95, 4.80);
    this.addCameraRoofSlopeZ(body, 11.6, -7.25, 2.15, -1.95, 4.80);
    this.addCameraRoofSlopeX(body, 12.6, 7.80, 2.20, 2.20, 4.90);
    this.addCameraRoofSlopeX(body, 12.6, -7.80, 2.20, -2.20, 4.90);

    // 2. Menara atap tengah di atas loteng (Y≈4.75 menuju puncak menara Y≈12.50)
    this.addCameraRoofSlopeZ(body, 5.1, 2.25, 4.75, 0.65, 12.50);
    this.addCameraRoofSlopeZ(body, 5.1, -2.25, 4.75, -0.65, 12.50);
    this.addCameraRoofSlopeX(body, 4.5, 2.55, 4.80, 1.25, 12.50);
    this.addCameraRoofSlopeX(body, 4.5, -2.55, 4.80, -1.25, 12.50);

    // 3. Penutup bubungan puncak menara
    this.world.createCollider(
      RAPIER.ColliderDesc.cuboid(1.35, 0.1, 0.7)
        .setTranslation(0, 12.45, 0)
        .setCollisionGroups(PhysicsWorld.CAMERA_ROOF_GROUP),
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
        // Meja bambu huruf U asli (3 lengan terpisah; bagian tengah X∈[-1.15,1.15], Z∈[-1.75,1.05] terbuka & bisa diinjak)
        // Lengan depan (+Z, di depan pintu masuk, tinggi meja Y=1.00..1.90)
        this.addBox(body, new THREE.Vector3(0, 1.45, 1.535), new THREE.Vector3(2.22, 0.45, 0.485), 0.7);
        // Lengan kiri (-X) & kanan (+X)
        this.addBox(body, new THREE.Vector3(-1.685, 1.45, -0.45), new THREE.Vector3(0.535, 0.45, 1.50), 0.7);
        this.addBox(body, new THREE.Vector3(1.685, 1.45, -0.45), new THREE.Vector3(0.535, 0.45, 1.50), 0.7);

        // 4 pilar utama (Kambaniru) dari lantai panggung hingga dasar loteng (Y=1.00..6.13)
        const pillarCoords: Array<[number, number]> = [
          [-1.7, -1.5],
          [1.7, -1.5],
          [-1.7, 1.5],
          [1.7, 1.5],
        ];
        for (const [px, pz] of pillarCoords) {
          this.world.createCollider(
            RAPIER.ColliderDesc.cylinder(2.55, 0.24)
              .setTranslation(px, 3.56, pz)
              .setFriction(0.8),
            body,
          );
        }

        // Dipan bambu bilik tidur (kiri-belakang, Y=1.00..1.56)
        this.addBox(body, new THREE.Vector3(-4.0, 1.28, -3.525), new THREE.Vector3(1.05, 0.28, 0.875), 0.8);

        // Tungku api tradisional Rapu (sisi kiri, Y=1.00..1.65 — > autostep 0.45 m agar pemain tidak menginjak bara)
        this.addBox(body, new THREE.Vector3(-4.05, 1.325, 0.9), new THREE.Vector3(0.7, 0.325, 0.75), 0.8);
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

      this.addHouseRoofCameraColliders(body);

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

  /**
   * Cek tinggi langit-langit / atap / loteng tepat di atas tubuh pemain agar pivot kamera TPS
   * otomatis merunduk di bawah atap miring rendah (mis. tepi dek belakang) dan tidak tembus keluar.
   */
  probeCameraCeiling(x: number, yStart: number, z: number, maxUpDist: number, radius = 0.18): number | null {
    if (maxUpDist <= 0.01) return null;
    const ball = radius === 0.18 ? this.ceilProbeBall : new RAPIER.Ball(radius);
    const hit = this.world.castShape(
      { x, y: yStart, z },
      PhysicsWorld.IDENTITY_ROT,
      { x: 0, y: 1, z: 0 },
      ball,
      0,
      maxUpDist,
      false,
      undefined,
      PhysicsWorld.CAMERA_QUERY_GROUP,
      this.playerCollider,
      this.playerBody,
    );
    return hit ? hit.time_of_impact : null;
  }

  /**
   * Sphere-cast + raycast lengan kamera TPS dari pivot ke arah kamera;
   * mengembalikan jarak aman bebas tembus dinding, lantai, loteng, maupun atap miring.
   */
  castCameraArm(
    origin: THREE.Vector3,
    dir: THREE.Vector3,
    maxDist: number,
    radius = 0.22,
  ): number {
    if (maxDist <= 0.01) return 0;
    let safeDist = maxDist;

    const ball = radius === 0.22 ? this.camProbeBall : new RAPIER.Ball(radius);
    const shapeHit = this.world.castShape(
      { x: origin.x, y: origin.y, z: origin.z },
      PhysicsWorld.IDENTITY_ROT,
      { x: dir.x, y: dir.y, z: dir.z },
      ball,
      0,
      maxDist,
      false,
      undefined,
      PhysicsWorld.CAMERA_QUERY_GROUP,
      this.playerCollider,
      this.playerBody,
    );
    if (shapeHit) {
      safeDist = Math.min(safeDist, Math.max(0, shapeHit.time_of_impact - 0.03));
    }

    const ray = new RAPIER.Ray(
      { x: origin.x, y: origin.y, z: origin.z },
      { x: dir.x, y: dir.y, z: dir.z },
    );
    const rayHit = this.world.castRay(
      ray,
      maxDist,
      false,
      undefined,
      PhysicsWorld.CAMERA_QUERY_GROUP,
      this.playerCollider,
      this.playerBody,
    );
    if (rayHit) {
      safeDist = Math.min(safeDist, Math.max(0, rayHit.timeOfImpact - radius));
    }

    return safeDist;
  }

  /** Raycast kamera TPS agar tidak menembus dinding/lantai/atap; mengembalikan jarak aman atau null. */
  raycastCamera(from: THREE.Vector3, to: THREE.Vector3): number | null {
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const dz = to.z - from.z;
    const dist = Math.hypot(dx, dy, dz);
    if (dist < 0.01) return null;
    const inv = 1 / dist;
    const dir = new THREE.Vector3(dx * inv, dy * inv, dz * inv);
    const safe = this.castCameraArm(from, dir, dist);
    return safe < dist ? safe : null;
  }

  /** Gerakkan capsule pemain; mengembalikan posisi kaki baru. */
  movePlayer(current: THREE.Vector3, desired: THREE.Vector3): { position: THREE.Vector3; grounded: boolean } {
    // sinkronkan body ke posisi sekarang (capsule center = kaki + 0.94)
    this.playerBody.setTranslation({ x: current.x, y: current.y + 0.94, z: current.z }, true);
    this.controller.computeColliderMovement(
      this.playerCollider,
      {
        x: desired.x,
        y: desired.y,
        z: desired.z,
      },
      undefined,
      PhysicsWorld.PLAYER_GROUP,
    );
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
