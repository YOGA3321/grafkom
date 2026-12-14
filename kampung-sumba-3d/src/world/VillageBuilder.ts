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
    // bounding volume dari geometry terkuantisasi tidak mencerminkan skala node
    // (terrain 700 m bisa dianggap radius ~1 m lalu ter-cull); matikan culling
    // untuk mesh besar yang selalu terlihat.
    if (total > 20000) mesh.frustumCulled = false;
  });
}

/**
 * Detail permukaan tanpa UV: noise world-space yang menggeser normal dan
 * menggelapkan albedo. Membuat jerami/bambu/tanah tidak lagi bidang rata.
 */
type SurfaceKind = "house" | "ground" | "road" | "generic";

function addSurfaceDetail(material: THREE.Material, kind: SurfaceKind = "generic"): void {
  const m = material as THREE.MeshStandardMaterial;
  if (!m || !m.isMeshStandardMaterial) return;
  const shade =
    kind === "house"
      ? `float strands = sin(vWPos.y * 46.0 + dNoise(vWPos * 3.0) * 7.0);
         float grain = dNoise(vWPos * 6.0) * 0.45 + dNoise(vWPos * 19.0) * 0.3 + strands * 0.25;
         diffuseColor.rgb *= 0.90 + 0.14 * grain;`
      : kind === "ground"
        ? `float gPatch = dNoise(vWPos * 0.22) * 0.6 + dNoise(vWPos * 0.9) * 0.4;
           float gSpeck = dNoise(vWPos * 26.0);
           diffuseColor.rgb *= 0.93 + 0.09 * gPatch + 0.035 * gSpeck;`
        : kind === "road"
          ? `float gravel = dNoise(vWPos * 9.0) * 0.45 + dNoise(vWPos * 31.0) * 0.35 + dNoise(vWPos * 70.0) * 0.2;
             diffuseColor.rgb *= 0.74 + 0.42 * gravel;`
          : `float grain = dNoise(vWPos * 7.0) * 0.65 + dNoise(vWPos * 21.0) * 0.35;
             diffuseColor.rgb *= 0.90 + 0.18 * grain;`;

  m.onBeforeCompile = (shader) => {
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
        float dHash(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
        float dNoise(vec3 p) {
          vec3 i = floor(p); vec3 f = fract(p); f = f * f * (3.0 - 2.0 * f);
          return mix(
            mix(mix(dHash(i), dHash(i + vec3(1,0,0)), f.x), mix(dHash(i + vec3(0,1,0)), dHash(i + vec3(1,1,0)), f.x), f.y),
            mix(mix(dHash(i + vec3(0,0,1)), dHash(i + vec3(1,0,1)), f.x), mix(dHash(i + vec3(0,1,1)), dHash(i + vec3(1,1,1)), f.x), f.y),
            f.z);
        }`,
      )
      .replace("#include <color_fragment>", "#include <color_fragment>\n" + shade);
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
  readonly props: THREE.Mesh;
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
  private lanternOff: boolean[] = [];
  private lanternVertexGroup: Int32Array | null = null;
  private lanternOnAttr: THREE.BufferAttribute | null = null;
  private lampBudget = 4;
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
  private lastFocusPos = new THREE.Vector3(1e9, 1e9, 1e9);

  constructor(scene: THREE.Scene, bundle: AssetBundle, quality: QualityManager) {
    quality.addEventListener("change", () => this.setLampBudget(quality.settings.lampBudget));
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
    const propsSrc = firstMesh(bundle.gltfs.get("environment_props")!.scene);
    const propsMat = materialOf(propsSrc);
    addSurfaceDetail(propsMat, "generic");
    const propsMesh = new THREE.Mesh(bakedGeometry(propsSrc), propsMat);
    propsMesh.name = "environment_props";
    propsMesh.castShadow = true;
    propsMesh.receiveShadow = true;
    propsMesh.frustumCulled = true;
    this.group.add(propsMesh);
    this.props = propsMesh;
    this.interactables.push(propsMesh);

    // -------- lentera jalan (emissive malam)
    const lanternSrc = firstMesh(bundle.gltfs.get("lanterns")!.scene);
    const lanternMat = materialOf(lanternSrc) as THREE.MeshStandardMaterial;
    lanternMat.emissive.setRGB(1, 0.62, 0.26);
    lanternMat.emissiveIntensity = 0.08;
    this.lanternMaterial = lanternMat;
    const lanternMesh = new THREE.Mesh(bakedGeometry(lanternSrc), lanternMat);
    lanternMesh.name = "lanterns";
    lanternMesh.receiveShadow = true;
    lanternMesh.frustumCulled = true;
    this.group.add(lanternMesh);
    this.interactables.push(lanternMesh);
    this.buildLanternGlow(lanternMesh);

    // -------- terrain + jalan (geometry di-bake ke float; node GLTF yang
    // terkuantisasi tidak bisa digambar langsung oleh renderer)
    const terrainSrc = firstMesh(bundle.gltfs.get("terrain_kampung")!.scene);
    const terrainMat = materialOf(terrainSrc).clone() as THREE.MeshStandardMaterial;
    addSurfaceDetail(terrainMat, "road");
    const terrainMesh = new THREE.Mesh(bakedGeometry(terrainSrc), terrainMat);
    terrainMesh.name = "terrain_kampung";
    terrainMesh.castShadow = false;
    terrainMesh.receiveShadow = true;
    terrainMesh.frustumCulled = true;
    this.group.add(terrainMesh);
    this.terrain = terrainMesh;

    const roadsSrc = firstMesh(bundle.gltfs.get("jalan_kampung")!.scene);
    const roadsMat = materialOf(roadsSrc).clone() as THREE.MeshStandardMaterial;
    // jalur tanah di Blender lebih terang; vertex color terbakar AO membuatnya
    // nyaris hitam di bayangan, jadi angkat albedo-nya.
    roadsMat.color.setRGB(1.32, 1.26, 1.14);
    roadsMat.polygonOffset = true;
    roadsMat.polygonOffsetFactor = -2;
    roadsMat.polygonOffsetUnits = -2;
    addSurfaceDetail(roadsMat, "road");
    const roadsMesh = new THREE.Mesh(bakedGeometry(roadsSrc), roadsMat);
    roadsMesh.name = "jalan_kampung";
    roadsMesh.castShadow = false;
    roadsMesh.receiveShadow = true;
    roadsMesh.frustumCulled = true;
    this.group.add(roadsMesh);
    this.roads = roadsMesh;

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

    this.buildHouseSteps(bundle);
  }

  /**
   * Pijakan tangga depan: model rumah hanya punya balok miring tanpa anak
   * tangga yang terbaca, sementara collider-nya ramp. Board kayu ini ditempel
   * tepat di bidang ramp (tiap papan menyentuh permukaan collider di titik
   * tengahnya) supaya kaki pemain tidak tampak melayang.
   */
  private buildHouseSteps(bundle: AssetBundle): void {
    const fs = bundle.colliders.parts.front_stairs;
    if (!fs) return;
    // samakan dengan ramp collider di PhysicsWorld (mulai 0.9 m di luar,
    // 0.45 m di bawah tanah) supaya pijakan menempel persis di bidang fisik
    const zBottom = -fs.min[1] + 0.9;
    const zTop = -fs.max[1];
    const yTop = bundle.colliders.parts.floor?.max[2] ?? 1.0;
    const yBottom = fs.min[2] - 0.45;
    const houses = bundle.layout.houses;
    const N = 7;
    const width = 2.4;
    const geo = new THREE.BoxGeometry(1, 1, 1);
    const mat = new THREE.MeshStandardMaterial({ color: 0x4a3420, roughness: 0.92, metalness: 0 });
    const inst = new THREE.InstancedMesh(geo, mat, houses.length * N);
    const m = new THREE.Matrix4();
    const s = new THREE.Vector3();
    const p = new THREE.Vector3();
    const run = zBottom - zTop;
    const rise = yTop - yBottom;
    let k = 0;
    for (const house of houses) {
      const rot = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), house.rotY);
      for (let i = 0; i < N; i++) {
        const t = (i + 0.5) / N;
        const y = yBottom + rise * t;
        const z = zBottom - run * t;
        p.set(fs.min[0] + (fs.max[0] - fs.min[0]) / 2, y - 0.13, z).applyQuaternion(rot);
        p.add(new THREE.Vector3(house.pos[0], house.pos[1], house.pos[2]));
        s.set(width, 0.3, (run / N) * 0.92);
        inst.setMatrixAt(k++, m.compose(p, rot, s));
      }
    }
    inst.count = k;
    inst.instanceMatrix.needsUpdate = true;
    inst.castShadow = true;
    inst.receiveShadow = true;
    inst.frustumCulled = false;
    this.group.add(inst);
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
      size: 1.9,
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
    this.setupLanternToggle(root as THREE.Mesh);
    this.buildLanternPosts();
  }

  /**
   * Siapkan state per-lentera. Karena semua bola kaca digabung dalam satu mesh
   * dengan satu material, status nyala/mati dititipkan sebagai atribut vertex
   * `lanternOn` yang dikalikan ke emissive di shader. Glow memakai vertex color
   * (hitam = tak terlihat pada additive blending).
   */
  private setupLanternToggle(mesh: THREE.Mesh): void {
    const n = this.lanternPositions.length;
    if (!n) return;
    this.lanternOff = new Array<boolean>(n).fill(false);

    const pos = mesh.geometry.attributes.position as THREE.BufferAttribute;
    const groups = new Int32Array(pos.count);
    const p = new THREE.Vector3();
    for (let i = 0; i < pos.count; i++) {
      p.fromBufferAttribute(pos, i);
      let best = 0;
      let bestD = Infinity;
      for (let j = 0; j < n; j++) {
        const d = this.lanternPositions[j].distanceToSquared(p);
        if (d < bestD) {
          bestD = d;
          best = j;
        }
      }
      groups[i] = best;
    }
    this.lanternVertexGroup = groups;
    this.lanternOnAttr = new THREE.BufferAttribute(new Float32Array(pos.count).fill(1), 1);
    mesh.geometry.setAttribute("lanternOn", this.lanternOnAttr);

    const colors = new Float32Array(n * 3).fill(1);
    this.lanternGlow!.geometry.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
    (this.lanternGlow!.material as THREE.PointsMaterial).vertexColors = true;
    (this.lanternGlow!.material as THREE.PointsMaterial).needsUpdate = true;

    if (this.lanternMaterial) {
      this.lanternMaterial.onBeforeCompile = (shader) => {
        shader.vertexShader =
          "attribute float lanternOn;\nvarying float vLanternOn;\n" + shader.vertexShader;
        shader.vertexShader = shader.vertexShader.replace(
          "#include <begin_vertex>",
          "#include <begin_vertex>\nvLanternOn = lanternOn;",
        );
        shader.fragmentShader = "varying float vLanternOn;\n" + shader.fragmentShader;
        shader.fragmentShader = shader.fragmentShader.replace(
          "#include <emissivemap_fragment>",
          "#include <emissivemap_fragment>\ntotalEmissiveRadiance *= vLanternOn;",
        );
      };
      this.lanternMaterial.customProgramCacheKey = () => "lantern-toggle";
      this.lanternMaterial.needsUpdate = true;
    }
  }

  /** Indeks lentera terdekat dari titik kena raycast, atau -1 jika terlalu jauh. */
  lanternIndexAt(point: THREE.Vector3, maxDist = 2.5): number {
    if (!this.lanternPositions.length) return -1;
    let best = -1;
    let bestD = maxDist * maxDist;
    for (let i = 0; i < this.lanternPositions.length; i++) {
      const d = this.lanternPositions[i].distanceToSquared(point);
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    }
    return best;
  }

  isLanternOff(index: number): boolean {
    return this.lanternOff[index] ?? false;
  }

  /**
   * Lentera terdekat bila titik kena ada di kolom tiang/bola (bukan cuma bola
   * kaca). Tiang lentera ikut tergabung di mesh environment_props, jadi tanpa
   * ini hover di tiang terbaca sebagai batu megalitik.
   */
  lanternColumnAt(point: THREE.Vector3, radius = 0.9): number {
    let best = -1;
    let bestD = radius * radius;
    for (let i = 0; i < this.lanternPositions.length; i++) {
      const c = this.lanternPositions[i];
      if (point.y > c.y + 0.4 || point.y < c.y - 3.6) continue;
      const dx = point.x - c.x;
      const dz = point.z - c.z;
      const d = dx * dx + dz * dz;
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    }
    return best;
  }

  /** Balik status lentera; mengembalikan status mati baru. */
  toggleLantern(index: number): boolean {
    if (index < 0 || index >= this.lanternOff.length) return false;
    const state = !this.lanternOff[index];
    const center = this.lanternPositions[index];
    // Sebagian bola kaca terbelah jadi dua titik glow oleh dedupe grid, jadi
    // matikan/nyalakan semua titik yang masih satu bola (jarak < 0.8 m).
    for (let i = 0; i < this.lanternOff.length; i++) {
      if (i === index || this.lanternPositions[i].distanceToSquared(center) < 0.64) {
        this.lanternOff[i] = state;
      }
    }
    this.applyLanternStates();
    return state;
  }

  /** Balik status lentera terdekat; mengembalikan status mati baru, atau null. */
  toggleLanternAt(point: THREE.Vector3): boolean | null {
    let idx = this.lanternIndexAt(point);
    if (idx < 0) idx = this.lanternColumnAt(point);
    if (idx < 0) return null;
    return this.toggleLantern(idx);
  }

  private applyLanternStates(): void {
    const attr = this.lanternOnAttr;
    const groups = this.lanternVertexGroup;
    if (attr && groups) {
      const arr = attr.array as Float32Array;
      for (let i = 0; i < groups.length; i++) arr[i] = this.lanternOff[groups[i]] ? 0 : 1;
      attr.needsUpdate = true;
    }
    const glow = this.lanternGlow;
    const colors = glow?.geometry.getAttribute("color") as THREE.BufferAttribute | undefined;
    if (colors) {
      const arr = colors.array as Float32Array;
      for (let i = 0; i < this.lanternOff.length; i++) {
        const v = this.lanternOff[i] ? 0 : 1;
        arr[i * 3] = v;
        arr[i * 3 + 1] = v;
        arr[i * 3 + 2] = v;
      }
      colors.needsUpdate = true;
    }
    this.invalidate();
  }

  /**
   * Tiang lentera prosedural: mesh lentera di GLB hanya berisi bola kaca,
   * tanpa tiang, jadi bola tampak melayang. Tiang + dudukan dibuat di sini,
   * tingginya mengikuti permukaan terrain di bawah tiap bola.
   */
  private buildLanternPosts(): void {
    if (!this.lanternPositions.length || !this.terrain) return;
    const ray = new THREE.Raycaster();
    const postMat = new THREE.MeshStandardMaterial({ color: 0x3a2a19, roughness: 0.94, metalness: 0 });
    const capMat = new THREE.MeshStandardMaterial({ color: 0x241a10, roughness: 0.85, metalness: 0 });
    const postGeo = new THREE.CylinderGeometry(0.05, 0.08, 1, 6, 1);
    const capGeo = new THREE.CylinderGeometry(0.14, 0.09, 0.08, 8);
    const n = this.lanternPositions.length;
    const posts = new THREE.InstancedMesh(postGeo, postMat, n);
    const caps = new THREE.InstancedMesh(capGeo, capMat, n);
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const s = new THREE.Vector3(1, 1, 1);
    const p = new THREE.Vector3();
    const down = new THREE.Vector3(0, -1, 0);
    this.lanternPositions.forEach((pt, i) => {
      ray.set(new THREE.Vector3(pt.x, pt.y + 6, pt.z), down);
      const hit = ray.intersectObject(this.terrain!, false)[0];
      const ground = hit ? hit.point.y : 0;
      const h = Math.max(0.8, pt.y - ground);
      p.set(pt.x, ground + h / 2 - 0.04, pt.z);
      s.set(1, h, 1);
      posts.setMatrixAt(i, m.compose(p, q, s));
      p.set(pt.x, pt.y - 0.07, pt.z);
      s.set(1, 1, 1);
      caps.setMatrixAt(i, m.compose(p, q, s));
    });
    posts.instanceMatrix.needsUpdate = true;
    caps.instanceMatrix.needsUpdate = true;
    posts.castShadow = true;
    posts.receiveShadow = true;
    posts.frustumCulled = false;
    caps.receiveShadow = true;
    caps.frustumCulled = false;
    this.group.add(posts, caps);
  }

  /** Batasi jumlah lampu jalan aktif sesuai preset kualitas. */
  setLampBudget(n: number): void {
    this.lampBudget = Math.max(0, Math.min(this.lanternSpots.length, n));
    for (let i = this.lampBudget; i < this.lanternSpots.length; i++) this.lanternSpots[i].intensity = 0;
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

  get activeHousePlacement(): HousePlacement | null {
    return this.activeHouse >= 0 ? this.houses[this.activeHouse] : null;
  }

  /** Panggil tiap frame; frustum/LOD hanya dihitung ulang saat kamera berubah. */
  get isInside(): boolean {
    if (!this.interior.visible || this.activeHouse < 0) return false;
    return this.houseDistanceToPoint(this.activeHouse, this.lastFocusPos) <= 10.5;
  }

  update(
    camera: THREE.PerspectiveCamera,
    dt: number,
    focusPos?: THREE.Vector3,
    playerInsideTolerance = 10.5,
  ): void {
    const refPos = focusPos ?? camera.position;
    this.lastFocusPos.copy(refPos);
    const moved = camera.position.distanceToSquared(this.lastCamPos) > 0.16;
    const rotated = this.lastCamQuat.angleTo(camera.quaternion) > 0.012;
    if (!moved && !rotated && !this.dirty) {
      this.updateInterior(refPos, playerInsideTolerance);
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

      const dist = Math.hypot(refPos.x - house.pos[0], refPos.z - house.pos[2]);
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

    this.updateInterior(refPos, playerInsideTolerance);
    this.updateLanternLight(camera);
    void dt;
  }

  /**
   * 4 SpotLight mengikuti 4 lentera terdekat ke kamera (bukan ke pemain),
   * jadi lentera yang sedang dilihat dari jauh tetap punya kolam cahaya.
   */
  private updateLanternLight(camera: THREE.PerspectiveCamera): void {
    if (!this.lanternPositions.length || !this.lanternSpots.length) return;
    const budget = Math.min(this.lampBudget, this.lanternSpots.length);
    const sorted = this.lanternPositions
      .map((p, i) => ({ p, i, d: p.distanceToSquared(camera.position) }))
      .filter((item) => !this.lanternOff[item.i])
      .sort((a, b) => a.d - b.d)
      .slice(0, budget);

    for (let i = 0; i < this.lanternSpots.length; i++) {
      const spot = this.lanternSpots[i];
      const item = sorted[i];
      if (!item || i >= budget) {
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

  private houseDistanceToPoint(i: number, pos: THREE.Vector3): number {
    const h = this.houses[i];
    return Math.hypot(pos.x - h.pos[0], pos.z - h.pos[2]);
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
  private updateInterior(focusPos: THREE.Vector3, insideTolerance: number): void {
    if (this.quality.settings.maxInteriors <= 0) {
      if (this.activeHouse >= 0) this.hideInterior();
      return;
    }

    let nearest = -1;
    let nearestDist = Infinity;
    for (let i = 0; i < this.houses.length; i++) {
      const d = this.houseDistanceToPoint(i, focusPos);
      if (d < nearestDist) {
        nearestDist = d;
        nearest = i;
      }
    }
    if (nearest < 0) return;

    if (this.activeHouse >= 0) {
      const activeDist = this.houseDistanceToPoint(this.activeHouse, focusPos);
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
    // Pagi tiba -> semua lentera kembali menyala secara default.
    if (factor < 0.02 && this.lanternOff.some(Boolean)) {
      this.lanternOff.fill(false);
      this.applyLanternStates();
    }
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
