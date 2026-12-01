import * as THREE from "three";
import type { AssetBundle, HousePlacement, TreePlacement } from "../types";
import type { QualityManager } from "../core/QualityManager";
import type { ModelKey } from "../core/AssetManager";

function firstMesh(root: THREE.Object3D): THREE.Mesh {
  let found: THREE.Mesh | null = null;
  root.traverse((o) => {
    if (!found && (o as THREE.Mesh).isMesh) found = o as THREE.Mesh;
  });
  if (!found) throw new Error("GLB tidak berisi mesh");
  return found;
}

/**
 * Sebagian mesh hasil gltf-transform punya drawRange.count = null, sehingga
 * renderer menggambar 0 triangle. Normalisasi ke seluruh index.
 */
function fixDrawRange(root: THREE.Object3D): void {
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh || !mesh.geometry) return;
    const geo = mesh.geometry;
    const total = geo.index ? geo.index.count : geo.attributes.position.count;
    if (!Number.isFinite(geo.drawRange.count) || geo.drawRange.count <= 0) {
      geo.setDrawRange(0, total);
    }
  });
}

function materialOf(mesh: THREE.Mesh): THREE.Material {
  return Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
}

/**
 * File GLB memakai KHR_mesh_quantization: posisi int16 ternormalisasi + skala
 * pada node. InstancedMesh hanya memakai geometry, jadi transform node di-bake
 * dulu dan atribut dikonversi ke float agar presisi tidak hilang.
 */
function bakedGeometry(mesh: THREE.Mesh): THREE.BufferGeometry {
  const src = mesh.geometry;
  const geo = new THREE.BufferGeometry();
  for (const [name, attr] of Object.entries(src.attributes)) {
    const a = attr as THREE.BufferAttribute;
    const itemSize = a.itemSize;
    const out = new Float32Array(a.count * itemSize);
    for (let i = 0; i < a.count; i++) {
      out[i * itemSize] = a.getX(i);
      if (itemSize > 1) out[i * itemSize + 1] = a.getY(i);
      if (itemSize > 2) out[i * itemSize + 2] = a.getZ(i);
      if (itemSize > 3) out[i * itemSize + 3] = a.getW(i);
    }
    geo.setAttribute(name, new THREE.BufferAttribute(out, itemSize));
  }
  if (src.index) geo.setIndex(src.index.clone());
  mesh.updateWorldMatrix(true, false);
  geo.applyMatrix4(mesh.matrixWorld);
  geo.computeBoundingBox();
  geo.computeBoundingSphere();
  return geo;
}

/**
 * 15 rumah sebagai dua pool InstancedMesh (LOD0/LOD1) dengan frustum test
 * per-instance, plus streaming interior HD ber-histeresis.
 */
export class VillageBuilder {
  readonly group = new THREE.Group();
  readonly terrain: THREE.Mesh;
  readonly houses: HousePlacement[];
  readonly interactables: THREE.Object3D[] = [];

  private readonly quality: QualityManager;
  private readonly lod0: THREE.InstancedMesh;
  private readonly lod1: THREE.InstancedMesh;
  private readonly interior: THREE.Object3D;
  private readonly lanternMaterial: THREE.MeshStandardMaterial | null = null;

  private readonly frustum = new THREE.Frustum();
  private readonly projScreen = new THREE.Matrix4();
  private readonly sphere = new THREE.Sphere();
  private readonly matrix = new THREE.Matrix4();
  private readonly quat = new THREE.Quaternion();
  private readonly pos = new THREE.Vector3();
  private readonly scaleOne = new THREE.Vector3(1, 1, 1);

  private lastCamPos = new THREE.Vector3(1e9, 1e9, 1e9);
  private lastCamQuat = new THREE.Quaternion(0, 0, 0, -1);
  private activeHouse = -1;
  private dirty = true;
  private lastCamera: THREE.PerspectiveCamera | null = null;

  constructor(scene: THREE.Scene, bundle: AssetBundle, quality: QualityManager) {
    this.quality = quality;
    this.houses = bundle.layout.houses;
    this.group.name = "village";
    scene.add(this.group);

    fixDrawRange(bundle.gltfs.get("rumah_eksterior_lod0")!.scene);
    fixDrawRange(bundle.gltfs.get("rumah_eksterior_lod1")!.scene);
    fixDrawRange(bundle.gltfs.get("environment_props")!.scene);
    fixDrawRange(bundle.gltfs.get("lanterns")!.scene);
    fixDrawRange(bundle.gltfs.get("terrain_kampung")!.scene);
    fixDrawRange(bundle.gltfs.get("pohon_depan")!.scene);
    fixDrawRange(bundle.gltfs.get("pohon_belakang")!.scene);
    fixDrawRange(bundle.gltfs.get("rumah_interior_hd")!.scene);

    const lod0Mesh = firstMesh(bundle.gltfs.get("rumah_eksterior_lod0")!.scene);
    const lod1Mesh = firstMesh(bundle.gltfs.get("rumah_eksterior_lod1")!.scene);

    this.lod0 = new THREE.InstancedMesh(bakedGeometry(lod0Mesh), materialOf(lod0Mesh), this.houses.length);
    this.lod1 = new THREE.InstancedMesh(bakedGeometry(lod1Mesh), materialOf(lod1Mesh), this.houses.length);
    for (const pool of [this.lod0, this.lod1]) {
      pool.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      pool.frustumCulled = false;
      pool.castShadow = pool === this.lod0;
      pool.receiveShadow = true;
      pool.count = 0;
      this.group.add(pool);
    }

    // -------- pohon (instanced per jenis)
    this.buildTrees("pohon_depan", bundle.layout.trees.filter((t) => t.type === "depan"), bundle);
    this.buildTrees("pohon_belakang", bundle.layout.trees.filter((t) => t.type === "belakang"), bundle);

    // -------- properti statis (kubur batu, tiang, tembok)
    const propsRoot = bundle.gltfs.get("environment_props")!.scene;
    propsRoot.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh) {
        m.castShadow = true;
        m.receiveShadow = true;
      }
    });
    this.group.add(propsRoot);
    this.interactables.push(propsRoot);

    // -------- lentera jalan (emissive malam)
    const lanternRoot = bundle.gltfs.get("lanterns")!.scene;
    let lanternMat: THREE.MeshStandardMaterial | null = null;
    lanternRoot.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      m.receiveShadow = true;
      const mat = materialOf(m);
      if (mat instanceof THREE.MeshStandardMaterial) {
        mat.emissive.setRGB(1, 0.62, 0.26);
        mat.emissiveIntensity = 0.08;
        lanternMat = mat;
      }
    });
    this.lanternMaterial = lanternMat;
    this.group.add(lanternRoot);
    this.interactables.push(lanternRoot);

    // -------- terrain + jalan
    const terrainRoot = bundle.gltfs.get("terrain_kampung")!.scene;
    terrainRoot.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh) {
        m.castShadow = false;
        m.receiveShadow = true;
      }
    });
    this.group.add(terrainRoot);
    this.terrain = firstMesh(terrainRoot);

    // -------- interior HD (satu instance, dipindah ke rumah terdekat)
    this.interior = new THREE.Group();
    this.interior.name = "interior-hd";
    this.interior.add(bundle.gltfs.get("rumah_interior_hd")!.scene);
    this.interior.visible = false;
    this.interior.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh) {
        m.castShadow = false;
        m.receiveShadow = true;
      }
    });
    this.group.add(this.interior);
  }

  private buildTrees(key: ModelKey, trees: TreePlacement[], bundle: AssetBundle): void {
    if (!trees.length) return;
    const mesh = firstMesh(bundle.gltfs.get(key)!.scene);
    const inst = new THREE.InstancedMesh(bakedGeometry(mesh), materialOf(mesh), trees.length);
    inst.castShadow = true;
    inst.receiveShadow = true;
    inst.frustumCulled = false;
    trees.forEach((t, i) => {
      this.pos.set(t.pos[0], t.pos[1], t.pos[2]);
      this.quat.setFromAxisAngle(new THREE.Vector3(0, 1, 0), t.rotY);
      this.scaleOne.setScalar(t.scale);
      this.matrix.compose(this.pos, this.quat, this.scaleOne);
      inst.setMatrixAt(i, this.matrix);
    });
    this.scaleOne.set(1, 1, 1);
    inst.instanceMatrix.needsUpdate = true;
    this.group.add(inst);
  }

  get interiorVisible(): boolean {
    return this.interior.visible;
  }

  get activeHouseId(): number {
    return this.activeHouse >= 0 ? this.houses[this.activeHouse].id : -1;
  }

  /** Panggil tiap frame; frustum/LOD hanya dihitung ulang saat kamera berubah. */
  get isInside(): boolean {
    if (!this.interior.visible || this.activeHouse < 0 || !this.lastCamera) return false;
    return this.houseDistance(this.activeHouse, this.lastCamera) <= 10.5;
  }

  update(camera: THREE.PerspectiveCamera, dt: number, playerInsideTolerance = 10.5): void {
    this.lastCamera = camera;
    const moved = camera.position.distanceToSquared(this.lastCamPos) > 0.16;
    const rotated = this.lastCamQuat.angleTo(camera.quaternion) > 0.012;
    if (!moved && !rotated && !this.dirty) {
      this.updateInterior(camera, playerInsideTolerance);
      return;
    }
    this.lastCamPos.copy(camera.position);
    this.lastCamQuat.copy(camera.quaternion);
    this.dirty = false;

    this.projScreen.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    this.frustum.setFromProjectionMatrix(this.projScreen);

    let n0 = 0;
    let n1 = 0;
    const lod0Dist = this.quality.settings.lod0Distance;

    for (const house of this.houses) {
      this.sphere.center.set(house.pos[0], house.pos[1] + 6.5, house.pos[2]);
      this.sphere.radius = 12.5;
      if (!this.frustum.intersectsSphere(this.sphere)) continue;

      const dist = Math.hypot(camera.position.x - house.pos[0], camera.position.z - house.pos[2]);
      this.pos.set(house.pos[0], house.pos[1], house.pos[2]);
      this.quat.setFromAxisAngle(new THREE.Vector3(0, 1, 0), house.rotY);
      this.matrix.compose(this.pos, this.quat, this.scaleOne);

      if (dist < lod0Dist) {
        this.lod0.setMatrixAt(n0++, this.matrix);
      } else {
        this.lod1.setMatrixAt(n1++, this.matrix);
      }
    }

    this.lod0.count = n0;
    this.lod1.count = n1;
    this.lod0.instanceMatrix.needsUpdate = n0 > 0;
    this.lod1.instanceMatrix.needsUpdate = n1 > 0;

    this.updateInterior(camera, playerInsideTolerance);
    void dt;
  }

  private houseDistance(i: number, camera: THREE.PerspectiveCamera): number {
    const h = this.houses[i];
    return Math.hypot(camera.position.x - h.pos[0], camera.position.z - h.pos[2]);
  }

  private hideInterior(): void {
    this.interior.visible = false;
    this.activeHouse = -1;
  }

  /**
   * Zona 2 + histeresis:
   * - < 10.5 m: selalu tampil (kamera boleh menoleh 360° di dalam rumah)
   * - 10.5–16 m: tampil hanya bila rumah masuk frustum
   * - dilepas setelah > 19 m
   */
  private updateInterior(camera: THREE.PerspectiveCamera, insideTolerance: number): void {
    if (this.quality.settings.maxInteriors <= 0) {
      if (this.activeHouse >= 0) this.hideInterior();
      return;
    }

    let nearest = -1;
    let nearestDist = Infinity;
    for (let i = 0; i < this.houses.length; i++) {
      const d = this.houseDistance(i, camera);
      if (d < nearestDist) {
        nearestDist = d;
        nearest = i;
      }
    }
    if (nearest < 0) return;

    if (this.activeHouse >= 0) {
      const activeDist = this.houseDistance(this.activeHouse, camera);
      if (this.activeHouse === nearest) {
        if (activeDist > 19) this.hideInterior();
        return;
      }
      // sedang di dalam rumah lama -> jangan ganti sampai pemain benar-benar keluar
      if (activeDist < insideTolerance) return;
      // pindah hanya kalau rumah baru jelas lebih dekat atau rumah lama sudah lewat 19 m
      if (activeDist <= 19 && nearestDist > activeDist - 4) return;
      this.hideInterior();
    }

    if (nearestDist > 16) return;
    const house = this.houses[nearest];
    if (nearestDist > insideTolerance) {
      this.sphere.center.set(house.pos[0], house.pos[1] + 3.2, house.pos[2]);
      this.sphere.radius = 8.5;
      if (!this.frustum.intersectsSphere(this.sphere)) return;
    }

    this.interior.position.set(house.pos[0], house.pos[1], house.pos[2]);
    this.interior.rotation.set(0, house.rotY, 0);
    this.interior.visible = true;
    this.activeHouse = nearest;
  }

  /** 0 = siang, 1 = malam. Mengatur emissive lentera tanpa menambah lampu. */
  setNightFactor(factor: number): void {
    if (!this.lanternMaterial) return;
    this.lanternMaterial.emissiveIntensity = 0.05 + factor * 3.2;
    this.lanternMaterial.emissive.setRGB(1, 0.62, 0.26);
  }

  invalidate(): void {
    this.dirty = true;
  }

  dispose(): void {
    this.group.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh) {
        m.geometry?.dispose();
        const mats = Array.isArray(m.material) ? m.material : [m.material];
        for (const mat of mats) mat?.dispose();
      }
    });
  }
}
