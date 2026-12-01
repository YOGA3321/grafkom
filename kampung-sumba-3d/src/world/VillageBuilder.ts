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

/**
 * Detail permukaan tanpa UV: noise world-space yang menggeser normal dan
 * menggelapkan albedo. Membuat jerami/bambu/tanah tidak lagi bidang rata.
 */
type SurfaceKind = "house" | "ground" | "road" | "generic";

/** Tekstur detail tileable (grayscale) untuk tanah/jalan, dibuat saat runtime. */
function makeDetailTexture(kind: "ground" | "road"): THREE.DataTexture {
  const S = 256;
  const data = new Uint8Array(S * S * 4);
  const rand = (x: number, y: number): number => {
    const n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
    return n - Math.floor(n);
  };
  const smooth = (x: number, y: number): number => {
    let v = 0;
    let w = 0;
    for (let dy = -2; dy <= 2; dy++) {
      for (let dx = -2; dx <= 2; dx++) {
        const k = 1 / (1 + Math.abs(dx) + Math.abs(dy));
        v += rand((x + dx + S) % S, (y + dy + S) % S) * k;
        w += k;
      }
    }
    return v / w;
  };
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const coarse = smooth(x >> 3, y >> 3);
      const fine = rand(x, y);
      let v = 0.55 + coarse * 0.5 + fine * 0.18;
      if (kind === "road") v = 0.45 + coarse * 0.35 + fine * 0.4;
      v = Math.max(0, Math.min(1, v));
      const b = Math.round(90 + v * 165);
      const i = (y * S + x) * 4;
      data[i] = b;
      data[i + 1] = kind === "ground" ? Math.round(b * 0.98) : Math.round(b * 0.94);
      data[i + 2] = kind === "ground" ? Math.round(b * 0.86) : Math.round(b * 0.84);
      data[i + 3] = 255;
    }
  }
  const tex = new THREE.DataTexture(data, S, S, THREE.RGBAFormat);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}

function addSurfaceDetail(material: THREE.Material, kind: SurfaceKind = "generic"): void {
  const m = material as THREE.MeshStandardMaterial;
  if (!m || !m.isMeshStandardMaterial) return;
  const shade =
    kind === "house"
      ? `float strands = sin(vWPos.y * 46.0 + dNoise(vWPos * 3.0) * 7.0);
         float grain = dNoise(vWPos * 6.0) * 0.45 + dNoise(vWPos * 19.0) * 0.3 + strands * 0.25;
         diffuseColor.rgb *= 0.86 + 0.24 * grain;`
      : kind === "ground"
        ? `float patch = dNoise(vWPos * 0.35) * 0.6 + dNoise(vWPos * 1.1) * 0.4;
           float speck = dNoise(vWPos * 24.0);
           diffuseColor.rgb *= 0.78 + 0.30 * patch + 0.12 * speck;`
        : kind === "road"
          ? `float gravel = dNoise(vWPos * 9.0) * 0.45 + dNoise(vWPos * 31.0) * 0.35 + dNoise(vWPos * 70.0) * 0.2;
             diffuseColor.rgb *= 0.74 + 0.42 * gravel;`
          : `float grain = dNoise(vWPos * 7.0) * 0.65 + dNoise(vWPos * 21.0) * 0.35;
             diffuseColor.rgb *= 0.90 + 0.18 * grain;`;

  const detailTex = kind === "ground" || kind === "road" ? makeDetailTexture(kind) : null;
  const detailScale = kind === "road" ? 1.1 : 0.32;

  m.onBeforeCompile = (shader) => {
    if (detailTex) {
      shader.uniforms.uDetail = { value: detailTex };
      shader.uniforms.uDetailScale = { value: detailScale };
    }
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vWPos;")
      .replace(
        "#include <project_vertex>",
        "#include <project_vertex>\nvWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;",
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
        varying vec3 vWPos;
        uniform sampler2D uDetail;
        uniform float uDetailScale;
        float dHash(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
        float dNoise(vec3 p) {
          vec3 i = floor(p); vec3 f = fract(p); f = f * f * (3.0 - 2.0 * f);
          return mix(
            mix(mix(dHash(i), dHash(i + vec3(1,0,0)), f.x), mix(dHash(i + vec3(0,1,0)), dHash(i + vec3(1,1,0)), f.x), f.y),
            mix(mix(dHash(i + vec3(0,0,1)), dHash(i + vec3(1,0,1)), f.x), mix(dHash(i + vec3(0,1,1)), dHash(i + vec3(1,1,1)), f.x), f.y),
            f.z);
        }`,
      )
      .replace(
        "#include <color_fragment>",
        "#include <color_fragment>\n" +
          shade +
          (detailTex
            ? `\nvec3 dtl = texture2D(uDetail, vWPos.xz * uDetailScale).rgb;
               diffuseColor.rgb *= mix(vec3(1.0), dtl * 1.85, 0.8);`
            : ""),
      )
      .replace(
        "#include <normal_fragment_maps>",
        `#include <normal_fragment_maps>
        float relief = dNoise(vWPos * 5.0) * 0.6 + dNoise(vWPos * 15.0) * 0.4;
        normal = normalize(normal + vec3((relief - 0.5) * 0.45, (relief - 0.5) * 0.3, 0.0));`,
      );
  };
  m.customProgramCacheKey = () => `vcol-detail-${kind}`;
  m.needsUpdate = true;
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
  readonly roads: THREE.Mesh;
  readonly houses: HousePlacement[];
  readonly interactables: THREE.Object3D[] = [];

  private readonly quality: QualityManager;
  private readonly lod0: THREE.InstancedMesh;
  private readonly lod1: THREE.InstancedMesh;
  private readonly interior: THREE.Object3D;
  private readonly lanternMaterial: THREE.MeshStandardMaterial | null = null;
  private lanternGlow: THREE.Points | null = null;
  private readonly lanternPositions: THREE.Vector3[] = [];
  private readonly lanternSpots: THREE.SpotLight[] = [];
  private nightFactor = 0;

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
    fixDrawRange(bundle.gltfs.get("jalan_kampung")!.scene);
    fixDrawRange(bundle.gltfs.get("pohon_depan")!.scene);
    fixDrawRange(bundle.gltfs.get("pohon_belakang")!.scene);
    fixDrawRange(bundle.gltfs.get("rumah_interior_hd")!.scene);

    const lod0Mesh = firstMesh(bundle.gltfs.get("rumah_eksterior_lod0")!.scene);
    const lod1Mesh = firstMesh(bundle.gltfs.get("rumah_eksterior_lod1")!.scene);

    addSurfaceDetail(materialOf(lod0Mesh), "house");
    addSurfaceDetail(materialOf(lod1Mesh), "house");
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
        addSurfaceDetail(materialOf(m), "generic");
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
    this.buildLanternGlow(lanternRoot);

    // -------- terrain + jalan
    const terrainRoot = bundle.gltfs.get("terrain_kampung")!.scene;
    terrainRoot.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh) {
        m.castShadow = false;
        m.receiveShadow = true;
        addSurfaceDetail(materialOf(m), "ground");
      }
    });
    this.group.add(terrainRoot);
    this.terrain = firstMesh(terrainRoot);

    // -------- jalan (mesh terpisah, 8 cm di atas terrain)
    const roadsRoot = bundle.gltfs.get("jalan_kampung")!.scene;
    roadsRoot.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh) {
        m.castShadow = false;
        m.receiveShadow = true;
        m.material = (m.material as THREE.Material).clone();
        addSurfaceDetail(m.material as THREE.Material, "road");
        (m.material as THREE.MeshStandardMaterial).polygonOffset = true;
        (m.material as THREE.MeshStandardMaterial).polygonOffsetFactor = -2;
        (m.material as THREE.MeshStandardMaterial).polygonOffsetUnits = -2;
      }
    });
    this.group.add(roadsRoot);
    this.roads = firstMesh(roadsRoot);

    // -------- interior HD (satu instance, dipindah ke rumah terdekat)
    this.interior = new THREE.Group();
    this.interior.name = "interior-hd";
    this.interior.add(bundle.gltfs.get("rumah_interior_hd")!.scene);
    for (let i = 0; i < 4; i++) {
      const spot = new THREE.SpotLight(0xffb066, 0, 26, Math.PI / 3.4, 0.55, 1.4);
      spot.target.position.set(0, -1, 0);
      this.group.add(spot);
      this.group.add(spot.target);
      this.lanternSpots.push(spot);
    }

    this.interior.visible = false;
    this.interior.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh) {
        m.castShadow = false;
        m.receiveShadow = true;
        addSurfaceDetail(materialOf(m), "house");
      }
    });
    this.group.add(this.interior);
  }

  /** Glow aditif di tiap titik lentera supaya nyala malam terbaca tanpa bloom pass. */
  private buildLanternGlow(root: THREE.Object3D): void {
    root.updateWorldMatrix(true, true);
    const pts: THREE.Vector3[] = [];
    const seen = new Set<string>();
    const v = new THREE.Vector3();
    root.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      const pos = mesh.geometry.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < pos.count; i += 3) {
        v.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld);
        const key = `${Math.round(v.x / 1.2)}:${Math.round(v.y / 1.2)}:${Math.round(v.z / 1.2)}`;
        if (seen.has(key)) continue;
        seen.add(key);
        pts.push(v.clone());
      }
    });
    if (!pts.length) return;

    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 64;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const g = ctx.createRadialGradient(32, 32, 2, 32, 32, 32);
    g.addColorStop(0, "rgba(255,214,150,1)");
    g.addColorStop(0.35, "rgba(255,170,80,0.55)");
    g.addColorStop(1, "rgba(255,140,40,0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 64, 64);
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;

    const geo = new THREE.BufferGeometry().setFromPoints(pts);
    const mat = new THREE.PointsMaterial({
      map: tex,
      color: 0xffc27a,
      size: 2.6,
      sizeAttenuation: true,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.lanternGlow = new THREE.Points(geo, mat);
    this.lanternGlow.frustumCulled = false;
    this.group.add(this.lanternGlow);
    this.lanternPositions.push(...pts);
  }

  private buildTrees(key: ModelKey, trees: TreePlacement[], bundle: AssetBundle): void {
    if (!trees.length) return;
    const mesh = firstMesh(bundle.gltfs.get(key)!.scene);
    addSurfaceDetail(materialOf(mesh));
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
    this.updateLanternLight(camera);
    void dt;
  }

  /**
   * 4 SpotLight mengikuti 4 lentera terdekat ke kamera (bukan ke pemain),
   * jadi lentera yang sedang dilihat dari jauh tetap punya kolam cahaya.
   */
  private updateLanternLight(camera: THREE.PerspectiveCamera): void {
    if (!this.lanternPositions.length || !this.lanternSpots.length) return;
    const sorted = [...this.lanternPositions]
      .map((p) => ({ p, d: p.distanceToSquared(camera.position) }))
      .sort((a, b) => a.d - b.d)
      .slice(0, this.lanternSpots.length);

    for (let i = 0; i < this.lanternSpots.length; i++) {
      const spot = this.lanternSpots[i];
      const item = sorted[i];
      if (!item) {
        spot.intensity = 0;
        continue;
      }
      spot.position.copy(item.p).add(new THREE.Vector3(0, 0.15, 0));
      spot.target.position.set(item.p.x, item.p.y - 2.2, item.p.z);
      spot.target.updateMatrixWorld();
      // makin jauh, makin redup, tapi tetap terlihat sampai ~70 m
      const dist = Math.sqrt(item.d);
      const falloff = THREE.MathUtils.clamp(1 - (dist - 12) / 60, 0.15, 1);
      spot.intensity = this.nightFactor * 26 * falloff;
    }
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
        if (activeDist > 23) this.hideInterior();
        return;
      }
      // sedang di dalam rumah lama -> jangan ganti sampai pemain benar-benar keluar
      if (activeDist < insideTolerance) return;
      // pindah hanya kalau rumah baru jelas lebih dekat atau rumah lama sudah lewat 19 m
      if (activeDist <= 19 && nearestDist > activeDist - 4) return;
      this.hideInterior();
    }

    if (nearestDist > 20) return;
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
    this.nightFactor = factor;
    if (this.lanternMaterial) {
      this.lanternMaterial.emissiveIntensity = 0.05 + factor * 6.5;
      this.lanternMaterial.emissive.setRGB(1, 0.62, 0.26);
    }
    if (this.lanternGlow) {
      const mat = this.lanternGlow.material as THREE.PointsMaterial;
      mat.opacity = 0.04 + factor * 0.96;
    }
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
