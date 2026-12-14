import * as THREE from "three";
import type { QualityManager, QualityTier } from "../core/QualityManager";
import type { HousePlacement, TreePlacement } from "../types";
import type { PhysicsWorld } from "./PhysicsWorld";

export interface ExclusionCircle {
  x: number;
  z: number;
  r: number;
}

const MAX_GRASS = 6800;
const MAX_REEDS = 1150;
const MAX_SHRUBS = 240;
const MAX_ROCKS = 160;

const TIER_CAPS: Record<QualityTier, { grass: number; reeds: number; shrubs: number; rocks: number }> = {
  hd: { grass: MAX_GRASS, reeds: MAX_REEDS, shrubs: MAX_SHRUBS, rocks: MAX_ROCKS },
  balanced: { grass: 3100, reeds: 550, shrubs: 130, rocks: 95 },
  low: { grass: 1200, reeds: 220, shrubs: 55, rocks: 45 },
};

/** Deterministic PRNG (Mulberry32). */
function makeRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Layer 1 geometry: Wide, full 5-blade arching savanna grass tussock (15 triangles).
 * Blades flare organically outward across a ~0.58 m diameter so the ground reads lush & volumetric.
 */
function createLushGrassGeometry(): THREE.BufferGeometry {
  const positions: number[] = [];
  const normals: number[] = [];
  const colors: number[] = [];

  const rootCol = new THREE.Color(0.28, 0.35, 0.16);
  const midCol = new THREE.Color(0.62, 0.72, 0.32);
  const tipCol = new THREE.Color(0.98, 0.94, 0.58);

  const pushV = (x: number, y: number, z: number, nx: number, ny: number, nz: number, col: THREE.Color): void => {
    positions.push(x, y, z);
    normals.push(nx, ny, nz);
    colors.push(col.r, col.g, col.b);
  };

  const bladeDefs = [
    { a: 0.0, h: 0.72, w: 0.145, lean: 0.32, ox: 0.06, oz: 0.03 },
    { a: 1.26, h: 0.58, w: 0.135, lean: 0.28, ox: -0.05, oz: 0.08 },
    { a: 2.51, h: 0.66, w: 0.14, lean: 0.34, ox: -0.08, oz: -0.05 },
    { a: 3.77, h: 0.52, w: 0.13, lean: 0.25, ox: 0.04, oz: -0.09 },
    { a: 5.03, h: 0.62, w: 0.135, lean: 0.3, ox: 0.09, oz: -0.02 },
  ];

  for (const b of bladeDefs) {
    const cos = Math.cos(b.a);
    const sin = Math.sin(b.a);
    const w0 = b.w;
    const w1 = b.w * 0.58;
    const pt = (lx: number, ly: number, lz: number): [number, number, number] => [
      lx * cos - lz * sin + b.ox,
      ly,
      lx * sin + lz * cos + b.oz,
    ];

    const [blX, blY, blZ] = pt(-w0, 0, 0);
    const [brX, brY, brZ] = pt(w0, 0, 0);
    const [mlX, mlY, mlZ] = pt(-w1, b.h * 0.56, b.lean * 0.34);
    const [mrX, mrY, mrZ] = pt(w1, b.h * 0.56, b.lean * 0.34);
    const [tX, tY, tZ] = pt(0, b.h, b.lean);

    const nLen = Math.hypot(sin * 0.32, 0.94, cos * 0.32);
    const nx = (sin * 0.32) / nLen;
    const ny = 0.94 / nLen;
    const nz = (cos * 0.32) / nLen;

    pushV(blX, blY, blZ, nx, ny, nz, rootCol);
    pushV(brX, brY, brZ, nx, ny, nz, rootCol);
    pushV(mrX, mrY, mrZ, nx, ny, nz, midCol);

    pushV(blX, blY, blZ, nx, ny, nz, rootCol);
    pushV(mrX, mrY, mrZ, nx, ny, nz, midCol);
    pushV(mlX, mlY, mlZ, nx, ny, nz, midCol);

    pushV(mlX, mlY, mlZ, nx, ny, nz, midCol);
    pushV(mrX, mrY, mrZ, nx, ny, nz, midCol);
    pushV(tX, tY, tZ, nx, ny, nz, tipCol);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  geo.computeBoundingSphere();
  return geo;
}

/**
 * Layer 2 geometry: Tall Sumba golden alang-alang reed clump (4 arching stems + golden seed plumes = 20 tris).
 */
function createAlangAlangGeometry(): THREE.BufferGeometry {
  const positions: number[] = [];
  const normals: number[] = [];
  const colors: number[] = [];

  const rootCol = new THREE.Color(0.32, 0.38, 0.18);
  const stemCol = new THREE.Color(0.66, 0.72, 0.34);
  const plumeBase = new THREE.Color(0.95, 0.88, 0.56);
  const plumeTip = new THREE.Color(1.0, 0.97, 0.82);

  const pushV = (x: number, y: number, z: number, nx: number, ny: number, nz: number, col: THREE.Color): void => {
    positions.push(x, y, z);
    normals.push(nx, ny, nz);
    colors.push(col.r, col.g, col.b);
  };

  const stems = [
    { a: 0.2, h: 1.32, lean: 0.42, ox: 0.08, oz: 0.04 },
    { a: 1.75, h: 1.12, lean: 0.36, ox: -0.07, oz: 0.09 },
    { a: 3.35, h: 1.24, lean: 0.4, ox: -0.09, oz: -0.06 },
    { a: 4.9, h: 1.04, lean: 0.32, ox: 0.06, oz: -0.08 },
  ];

  for (const s of stems) {
    const cos = Math.cos(s.a);
    const sin = Math.sin(s.a);
    const pt = (lx: number, ly: number, lz: number): [number, number, number] => [
      lx * cos - lz * sin + s.ox,
      ly,
      lx * sin + lz * cos + s.oz,
    ];
    const nLen = Math.hypot(sin * 0.28, 0.95, cos * 0.28);
    const nx = (sin * 0.28) / nLen;
    const ny = 0.95 / nLen;
    const nz = (cos * 0.28) / nLen;

    // Lower stalk
    const [bL0, bL1, bL2] = pt(-0.06, 0, 0);
    const [bR0, bR1, bR2] = pt(0.06, 0, 0);
    const [mL0, mL1, mL2] = pt(-0.045, s.h * 0.64, s.lean * 0.36);
    const [mR0, mR1, mR2] = pt(0.045, s.h * 0.64, s.lean * 0.36);
    // Feathery golden seed plume (wider flare then tapered tip)
    const [pL0, pL1, pL2] = pt(-0.095, s.h * 0.82, s.lean * 0.68);
    const [pR0, pR1, pR2] = pt(0.095, s.h * 0.82, s.lean * 0.68);
    const [t0, t1, t2] = pt(0, s.h, s.lean);

    // Stalk quad
    pushV(bL0, bL1, bL2, nx, ny, nz, rootCol);
    pushV(bR0, bR1, bR2, nx, ny, nz, rootCol);
    pushV(mR0, mR1, mR2, nx, ny, nz, stemCol);
    pushV(bL0, bL1, bL2, nx, ny, nz, rootCol);
    pushV(mR0, mR1, mR2, nx, ny, nz, stemCol);
    pushV(mL0, mL1, mL2, nx, ny, nz, stemCol);

    // Plume base quad
    pushV(mL0, mL1, mL2, nx, ny, nz, stemCol);
    pushV(mR0, mR1, mR2, nx, ny, nz, stemCol);
    pushV(pR0, pR1, pR2, nx, ny, nz, plumeBase);
    pushV(mL0, mL1, mL2, nx, ny, nz, stemCol);
    pushV(pR0, pR1, pR2, nx, ny, nz, plumeBase);
    pushV(pL0, pL1, pL2, nx, ny, nz, plumeBase);

    // Plume tip triangle
    pushV(pL0, pL1, pL2, nx, ny, nz, plumeBase);
    pushV(pR0, pR1, pR2, nx, ny, nz, plumeBase);
    pushV(t0, t1, t2, nx, ny, nz, plumeTip);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  geo.computeBoundingSphere();
  return geo;
}

/**
 * Layer 3 geometry: Volumetric low-poly tropical savanna shrub (4 organic foliage lobes merged, ~64 tris).
 */
function createShrubGeometry(): THREE.BufferGeometry {
  const lobes = [
    { pos: [0, 0.36, 0], scale: [0.68, 0.48, 0.64] },
    { pos: [0.36, 0.28, 0.2], scale: [0.48, 0.36, 0.46] },
    { pos: [-0.34, 0.26, 0.16], scale: [0.46, 0.34, 0.44] },
    { pos: [0.02, 0.25, -0.34], scale: [0.45, 0.33, 0.45] },
  ];

  const positions: number[] = [];
  const normals: number[] = [];
  const colors: number[] = [];
  const baseCol = new THREE.Color(0.24, 0.34, 0.15);
  const topCol = new THREE.Color(0.76, 0.86, 0.44);
  const tmpCol = new THREE.Color();
  const v = new THREE.Vector3();

  for (const l of lobes) {
    const src = new THREE.IcosahedronGeometry(1, 0).toNonIndexed();
    src.scale(l.scale[0], l.scale[1], l.scale[2]);
    src.translate(l.pos[0], l.pos[1], l.pos[2]);
    src.computeVertexNormals();
    const pos = src.attributes.position as THREE.BufferAttribute;
    const norm = src.attributes.normal as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i);
      // Slight deterministic organic crinkle
      const crinkle = 1 + Math.sin(v.x * 9.1 + v.z * 7.3) * 0.08;
      const px = v.x * crinkle;
      const py = Math.max(0, v.y * crinkle);
      const pz = v.z * crinkle;
      positions.push(px, py, pz);
      normals.push(norm.getX(i), norm.getY(i), norm.getZ(i));
      const h = THREE.MathUtils.clamp(py / 0.85, 0, 1);
      tmpCol.copy(baseCol).lerp(topCol, h);
      colors.push(tmpCol.r, tmpCol.g, tmpCol.b);
    }
    src.dispose();
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  geo.computeBoundingSphere();
  return geo;
}

/**
 * Layer 4 geometry: Sculpted weathered Sumba karst limestone boulder (~36 tris).
 */
function createLimestoneRockGeometry(): THREE.BufferGeometry {
  const src = new THREE.DodecahedronGeometry(0.65, 0).toNonIndexed();
  const pos = src.attributes.position as THREE.BufferAttribute;
  const v = new THREE.Vector3();
  const colors = new Float32Array(pos.count * 3);
  const lowCol = new THREE.Color(0.55, 0.52, 0.45);
  const highCol = new THREE.Color(0.95, 0.91, 0.82);
  const tmp = new THREE.Color();

  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    // Flatten underside & add natural karst facets
    const n = 1 + Math.sin(v.x * 5.2 + v.y * 4.1) * 0.14 + Math.cos(v.z * 6.3) * 0.1;
    v.x *= 1.15 * n;
    v.y = (v.y < 0 ? v.y * 0.42 : v.y * 0.72) * n + 0.18;
    v.z *= 0.96 * n;
    pos.setXYZ(i, v.x, v.y, v.z);
    const h = THREE.MathUtils.clamp(v.y / 0.68, 0, 1);
    tmp.copy(lowCol).lerp(highCol, h);
    colors[i * 3] = tmp.r;
    colors[i * 3 + 1] = tmp.g;
    colors[i * 3 + 2] = tmp.b;
  }
  src.computeVertexNormals();
  src.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  src.computeBoundingSphere();
  return src;
}

function createSwayMaterial(
  uniforms: { uTime: { value: number }; uPlayerPos: { value: THREE.Vector3 } },
  maxHeight: number,
  windStrength: number,
  pushStrength: number,
  cacheKey: string,
  doubleSided: boolean,
): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    roughness: 0.88,
    metalness: 0.0,
    side: doubleSided ? THREE.DoubleSide : THREE.FrontSide,
  });

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = uniforms.uTime;
    shader.uniforms.uPlayerPos = uniforms.uPlayerPos;
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        `#include <common>
        uniform float uTime;
        uniform vec3 uPlayerPos;`,
      )
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
        #ifdef USE_INSTANCING
          vec3 rootWorld = (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
          float gBend = clamp(transformed.y / ${maxHeight.toFixed(2)}, 0.0, 1.0);
          gBend *= gBend;
          float gGust = sin(rootWorld.x * 0.13 + rootWorld.z * 0.08 + uTime * 1.8) * 0.65
                      + cos(rootWorld.x * 0.27 - rootWorld.z * 0.22 + uTime * 2.65) * 0.35;
          vec2 gDisp = vec2(gGust * ${windStrength.toFixed(3)}, gGust * ${(windStrength * 0.58).toFixed(3)}) * gBend;
          vec2 gTo = rootWorld.xz - uPlayerPos.xz;
          float gDist = length(gTo);
          float gPush = smoothstep(1.45, 0.18, gDist) * smoothstep(2.0, 0.2, abs(rootWorld.y - uPlayerPos.y));
          gDisp += (gTo / max(gDist, 0.001)) * (gPush * ${pushStrength.toFixed(3)} * gBend);
          vec2 gLx = instanceMatrix[0].xz;
          vec2 gLz = instanceMatrix[2].xz;
          transformed.x += dot(gDisp, gLx) / max(dot(gLx, gLx), 0.0001);
          transformed.z += dot(gDisp, gLz) / max(dot(gLz, gLz), 0.0001);
          transformed.y -= min(length(gDisp) * 0.26, 0.22) * gBend;
        #endif`,
      );
  };
  mat.customProgramCacheKey = () => cacheKey;
  return mat;
}

/** Build a fast 2D occupancy set of static props (megalithic tombs/walls) so foliage avoids them. */
function buildPropsMask(propsMesh: THREE.Object3D | null): Set<string> {
  const occupied = new Set<string>();
  if (!propsMesh) return occupied;
  propsMesh.updateWorldMatrix(true, true);
  const v = new THREE.Vector3();
  propsMesh.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh || !mesh.geometry) return;
    const pos = mesh.geometry.attributes.position as THREE.BufferAttribute | undefined;
    if (!pos) return;
    for (let i = 0; i < pos.count; i += 2) {
      v.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld);
      if (v.y < 0.12 || v.y > 4.2) continue;
      occupied.add(`${Math.floor(v.x / 1.4)}:${Math.floor(v.z / 1.4)}`);
    }
  });
  return occupied;
}

function isInsideAnyHouse(x: number, z: number, houses: HousePlacement[], pad = 0): boolean {
  for (const h of houses) {
    const dx = x - h.pos[0];
    const dz = z - h.pos[2];
    const r = 13.5 + pad;
    if (dx * dx + dz * dz > r * r) continue;
    const c = Math.cos(-h.rotY);
    const s = Math.sin(-h.rotY);
    const lx = dx * c - dz * s;
    const lz = dx * s + dz * c;
    if (lx > -8.1 - pad && lx < 8.1 + pad && lz > -7.7 - pad && lz < 9.1 + pad) return true;
  }
  return false;
}

function isExcluded(x: number, z: number, zones: ExclusionCircle[]): boolean {
  for (const zone of zones) {
    const dx = x - zone.x;
    const dz = z - zone.z;
    if (dx * dx + dz * dz < zone.r * zone.r) return true;
  }
  return false;
}

/**
 * 4-layer lush Sumba savanna vegetation & karst rocks (+4 draw calls total):
 * 1) Dense layered savanna grass tussocks
 * 2) Tall golden alang-alang reeds
 * 3) Volumetric tropical shrubs
 * 4) Weathered Sumba limestone boulders
 */
export class GrassSystem {
  readonly group = new THREE.Group();
  readonly mesh: THREE.InstancedMesh;
  readonly reedsMesh: THREE.InstancedMesh;
  readonly shrubsMesh: THREE.InstancedMesh;
  readonly rocksMesh: THREE.InstancedMesh;

  private readonly quality: QualityManager;
  private readonly uniforms = {
    uTime: { value: 0 },
    uPlayerPos: { value: new THREE.Vector3(0, -100, 0) },
  };
  private readonly placed = { grass: 0, reeds: 0, shrubs: 0, rocks: 0 };
  private readonly onQualityChange: () => void;

  constructor(
    scene: THREE.Scene,
    physics: PhysicsWorld,
    houses: HousePlacement[],
    trees: TreePlacement[],
    spawnPos: [number, number, number],
    propsObj: THREE.Object3D | null,
    quality: QualityManager,
    extraExclusions: ExclusionCircle[] = [],
  ) {
    this.quality = quality;
    this.group.name = "savanna-foliage";
    scene.add(this.group);

    const exclusions: ExclusionCircle[] = [
      { x: spawnPos[0], z: spawnPos[2], r: 2.3 },
      ...extraExclusions,
    ];
    const propsMask = buildPropsMask(propsObj);
    const rng = makeRng(20260519);

    const isFreeTerrain = (x: number, z: number, housePad = 0, checkRoadMargin = true): number | null => {
      if (isExcluded(x, z, exclusions)) return null;
      if (isInsideAnyHouse(x, z, houses, housePad)) return null;
      if (propsMask.has(`${Math.floor(x / 1.4)}:${Math.floor(z / 1.4)}`)) return null;
      const sample = physics.sampleSurface(x, z);
      if (sample.kind !== "terrain" || sample.y < -3 || sample.y > 14) return null;
      if (checkRoadMargin) {
        if (physics.sampleSurface(x + 0.65, z + 0.65).kind === "road") return null;
        if (physics.sampleSurface(x - 0.65, z - 0.65).kind === "road") return null;
      }
      return sample.y;
    };

    const dummy = new THREE.Object3D();
    const tint = new THREE.Color();

    // ==================== 1. DENSE SAVANNA GRASS TUSSOCKS ====================
    const grassMat = createSwayMaterial(this.uniforms, 0.72, 0.16, 0.44, "sumba-grass-v2", true);
    this.mesh = new THREE.InstancedMesh(createLushGrassGeometry(), grassMat, MAX_GRASS);
    this.mesh.name = "savanna_grass";
    this.mesh.castShadow = false;
    this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false;

    const grassPalette = [
      new THREE.Color("#6b852e"),
      new THREE.Color("#7f9438"),
      new THREE.Color("#96a143"),
      new THREE.Color("#5a7627"),
      new THREE.Color("#b0a44c"),
    ];

    let gCount = 0;
    let attempts = 0;
    while (gCount < MAX_GRASS && attempts < MAX_GRASS * 6) {
      attempts++;
      let x: number;
      let z: number;
      const ratio = gCount / MAX_GRASS;
      if (ratio < 0.48) {
        // Dense playable village core & around houses #01-#07 + spawn meadows
        x = -72 + rng() * 144;
        z = -46 + rng() * 102;
      } else if (ratio < 0.84) {
        // Full circular village perimeter
        x = -108 + rng() * 216;
        z = -76 + rng() * 146;
      } else {
        // Outer savanna backdrop
        x = -132 + rng() * 264;
        z = -96 + rng() * 184;
      }

      const baseY = isFreeTerrain(x, z, 0, true);
      if (baseY === null) continue;

      // Natural lush patches of 3-5 tightly overlapping clumps
      const cluster = 3 + Math.floor(rng() * 3);
      for (let c = 0; c < cluster && gCount < MAX_GRASS; c++) {
        const cx = c === 0 ? x : x + (rng() - 0.5) * 2.4;
        const cz = c === 0 ? z : z + (rng() - 0.5) * 2.4;
        const cy = c === 0 ? baseY : isFreeTerrain(cx, cz, 0, false);
        if (cy === null) continue;

        const scaleXZ = 0.92 + rng() * 0.78;
        const scaleY = 0.82 + rng() * 0.85;
        dummy.position.set(cx, cy - 0.04, cz);
        dummy.rotation.set(0, rng() * Math.PI * 2, 0);
        dummy.scale.set(scaleXZ, scaleY, scaleXZ);
        dummy.updateMatrix();
        this.mesh.setMatrixAt(gCount, dummy.matrix);

        tint.copy(grassPalette[Math.floor(rng() * grassPalette.length)]);
        tint.offsetHSL((rng() - 0.5) * 0.025, (rng() - 0.5) * 0.06, (rng() - 0.5) * 0.06);
        this.mesh.setColorAt(gCount, tint);
        gCount++;
      }
    }
    this.placed.grass = gCount;
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
    this.group.add(this.mesh);

    // ==================== 2. TALL GOLDEN ALANG-ALANG REEDS ====================
    const reedMat = createSwayMaterial(this.uniforms, 1.32, 0.25, 0.5, "sumba-reeds-v2", true);
    this.reedsMesh = new THREE.InstancedMesh(createAlangAlangGeometry(), reedMat, MAX_REEDS);
    this.reedsMesh.name = "savanna_alang_alang";
    this.reedsMesh.castShadow = false;
    this.reedsMesh.receiveShadow = true;
    this.reedsMesh.frustumCulled = false;

    const reedPalette = [
      new THREE.Color("#a8a64c"),
      new THREE.Color("#bfb25c"),
      new THREE.Color("#8e983e"),
      new THREE.Color("#c9b96b"),
    ];

    let rCount = 0;
    // Anchor tall alang-alang near trees & house edges first, then across savanna
    for (const t of trees) {
      for (let k = 0; k < 5 && rCount < MAX_REEDS; k++) {
        const ang = rng() * Math.PI * 2;
        const dist = 2.0 + rng() * 4.5;
        const rx = t.pos[0] + Math.cos(ang) * dist;
        const rz = t.pos[2] + Math.sin(ang) * dist;
        const ry = isFreeTerrain(rx, rz, 0.4, true);
        if (ry === null) continue;
        const sc = 0.85 + rng() * 0.55;
        dummy.position.set(rx, ry - 0.05, rz);
        dummy.rotation.set(0, rng() * Math.PI * 2, 0);
        dummy.scale.set(sc, sc * (0.85 + rng() * 0.35), sc);
        dummy.updateMatrix();
        this.reedsMesh.setMatrixAt(rCount, dummy.matrix);
        tint.copy(reedPalette[Math.floor(rng() * reedPalette.length)]);
        this.reedsMesh.setColorAt(rCount, tint);
        rCount++;
      }
    }

    let rAttempts = 0;
    while (rCount < MAX_REEDS && rAttempts < MAX_REEDS * 8) {
      rAttempts++;
      const rx = -112 + rng() * 224;
      const rz = -84 + rng() * 160;
      const ry = isFreeTerrain(rx, rz, 0.6, true);
      if (ry === null) continue;
      const cluster = 2 + Math.floor(rng() * 3);
      for (let c = 0; c < cluster && rCount < MAX_REEDS; c++) {
        const cx = c === 0 ? rx : rx + (rng() - 0.5) * 2.2;
        const cz = c === 0 ? rz : rz + (rng() - 0.5) * 2.2;
        const cy = c === 0 ? ry : isFreeTerrain(cx, cz, 0.5, false);
        if (cy === null) continue;
        const sc = 0.82 + rng() * 0.58;
        dummy.position.set(cx, cy - 0.05, cz);
        dummy.rotation.set(0, rng() * Math.PI * 2, 0);
        dummy.scale.set(sc, sc * (0.85 + rng() * 0.38), sc);
        dummy.updateMatrix();
        this.reedsMesh.setMatrixAt(rCount, dummy.matrix);
        tint.copy(reedPalette[Math.floor(rng() * reedPalette.length)]);
        tint.offsetHSL((rng() - 0.5) * 0.02, 0, (rng() - 0.5) * 0.05);
        this.reedsMesh.setColorAt(rCount, tint);
        rCount++;
      }
    }
    this.placed.reeds = rCount;
    this.reedsMesh.instanceMatrix.needsUpdate = true;
    if (this.reedsMesh.instanceColor) this.reedsMesh.instanceColor.needsUpdate = true;
    this.group.add(this.reedsMesh);

    // ==================== 3. VOLUMETRIC TROPICAL SAVANNA SHRUBS ====================
    const shrubMat = createSwayMaterial(this.uniforms, 0.9, 0.05, 0.06, "sumba-shrubs-v1", false);
    this.shrubsMesh = new THREE.InstancedMesh(createShrubGeometry(), shrubMat, MAX_SHRUBS);
    this.shrubsMesh.name = "savanna_shrubs";
    this.shrubsMesh.castShadow = false;
    this.shrubsMesh.receiveShadow = true;
    this.shrubsMesh.frustumCulled = false;

    const shrubPalette = [
      new THREE.Color("#4f6e26"),
      new THREE.Color("#5f7c2f"),
      new THREE.Color("#3f5e21"),
      new THREE.Color("#708434"),
    ];

    let sCount = 0;
    // Frame around trees & house back/side edges
    for (const t of trees) {
      for (let k = 0; k < 2 && sCount < MAX_SHRUBS; k++) {
        const ang = rng() * Math.PI * 2;
        const dist = 2.4 + rng() * 3.2;
        const sx = t.pos[0] + Math.cos(ang) * dist;
        const sz = t.pos[2] + Math.sin(ang) * dist;
        const sy = isFreeTerrain(sx, sz, 1.2, true);
        if (sy === null) continue;
        const sc = 0.78 + rng() * 0.72;
        dummy.position.set(sx, sy - 0.05, sz);
        dummy.rotation.set(0, rng() * Math.PI * 2, 0);
        dummy.scale.set(sc * (0.9 + rng() * 0.35), sc * (0.8 + rng() * 0.35), sc * (0.9 + rng() * 0.35));
        dummy.updateMatrix();
        this.shrubsMesh.setMatrixAt(sCount, dummy.matrix);
        tint.copy(shrubPalette[Math.floor(rng() * shrubPalette.length)]);
        this.shrubsMesh.setColorAt(sCount, tint);
        sCount++;
      }
    }

    let sAttempts = 0;
    while (sCount < MAX_SHRUBS && sAttempts < MAX_SHRUBS * 12) {
      sAttempts++;
      const sx = -108 + rng() * 216;
      const sz = -82 + rng() * 156;
      const sy = isFreeTerrain(sx, sz, 1.4, true);
      if (sy === null) continue;
      const sc = 0.72 + rng() * 0.82;
      dummy.position.set(sx, sy - 0.05, sz);
      dummy.rotation.set(0, rng() * Math.PI * 2, 0);
      dummy.scale.set(sc * (0.9 + rng() * 0.3), sc * (0.75 + rng() * 0.35), sc * (0.9 + rng() * 0.3));
      dummy.updateMatrix();
      this.shrubsMesh.setMatrixAt(sCount, dummy.matrix);
      tint.copy(shrubPalette[Math.floor(rng() * shrubPalette.length)]);
      tint.offsetHSL((rng() - 0.5) * 0.03, (rng() - 0.5) * 0.05, (rng() - 0.5) * 0.05);
      this.shrubsMesh.setColorAt(sCount, tint);
      sCount++;
    }
    this.placed.shrubs = sCount;
    this.shrubsMesh.instanceMatrix.needsUpdate = true;
    if (this.shrubsMesh.instanceColor) this.shrubsMesh.instanceColor.needsUpdate = true;
    this.group.add(this.shrubsMesh);

    // ==================== 4. SUMBA KARST LIMESTONE BOULDERS ====================
    const rockMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      vertexColors: true,
      roughness: 0.94,
      metalness: 0.02,
    });
    this.rocksMesh = new THREE.InstancedMesh(createLimestoneRockGeometry(), rockMat, MAX_ROCKS);
    this.rocksMesh.name = "savanna_limestone_rocks";
    this.rocksMesh.castShadow = true;
    this.rocksMesh.receiveShadow = true;
    this.rocksMesh.frustumCulled = false;

    const rockPalette = [
      new THREE.Color("#b4a68e"),
      new THREE.Color("#9e9380"),
      new THREE.Color("#c2b59c"),
      new THREE.Color("#8b8272"),
    ];

    let kCount = 0;
    let kAttempts = 0;
    while (kCount < MAX_ROCKS && kAttempts < MAX_ROCKS * 14) {
      kAttempts++;
      const rx = -105 + rng() * 210;
      const rz = -80 + rng() * 150;
      const ry = isFreeTerrain(rx, rz, 1.5, true);
      if (ry === null) continue;

      // Natural limestone outcrop cluster of 1-3 boulders
      const cluster = 1 + Math.floor(rng() * 3);
      for (let c = 0; c < cluster && kCount < MAX_ROCKS; c++) {
        const cx = c === 0 ? rx : rx + (rng() - 0.5) * 1.9;
        const cz = c === 0 ? rz : rz + (rng() - 0.5) * 1.9;
        const cy = c === 0 ? ry : isFreeTerrain(cx, cz, 1.2, false);
        if (cy === null) continue;
        const sc = c === 0 ? 0.65 + rng() * 0.95 : 0.38 + rng() * 0.58;
        dummy.position.set(cx, cy - 0.06, cz);
        dummy.rotation.set((rng() - 0.5) * 0.25, rng() * Math.PI * 2, (rng() - 0.5) * 0.25);
        dummy.scale.set(sc * (0.9 + rng() * 0.4), sc * (0.6 + rng() * 0.45), sc * (0.85 + rng() * 0.4));
        dummy.updateMatrix();
        this.rocksMesh.setMatrixAt(kCount, dummy.matrix);
        tint.copy(rockPalette[Math.floor(rng() * rockPalette.length)]);
        this.rocksMesh.setColorAt(kCount, tint);
        kCount++;
      }
    }
    this.placed.rocks = kCount;
    this.rocksMesh.instanceMatrix.needsUpdate = true;
    if (this.rocksMesh.instanceColor) this.rocksMesh.instanceColor.needsUpdate = true;
    this.group.add(this.rocksMesh);

    this.applyQuality();

    this.onQualityChange = () => this.applyQuality();
    quality.addEventListener("change", this.onQualityChange);
  }

  applyQuality(): void {
    const caps = TIER_CAPS[this.quality.tier];
    this.mesh.count = Math.min(this.placed.grass, caps.grass);
    this.reedsMesh.count = Math.min(this.placed.reeds, caps.reeds);
    this.shrubsMesh.count = Math.min(this.placed.shrubs, caps.shrubs);
    this.rocksMesh.count = Math.min(this.placed.rocks, caps.rocks);
  }

  update(dt: number, playerFeet: THREE.Vector3): void {
    this.uniforms.uTime.value += dt;
    this.uniforms.uPlayerPos.value.copy(playerFeet);
  }

  dispose(): void {
    this.quality.removeEventListener("change", this.onQualityChange);
    for (const m of [this.mesh, this.reedsMesh, this.shrubsMesh, this.rocksMesh]) {
      m.geometry.dispose();
      (m.material as THREE.Material).dispose();
      m.dispose();
    }
  }
}
