import * as THREE from "three";
import type { PhysicsWorld } from "./PhysicsWorld";
import type { ExclusionCircle } from "./GrassSystem";
import { getSharedSumbaMaterial, NPC_VARIANTS, PLAYER_VARIANTS, type CharacterPose } from "../characters/SumbaAttire";

export interface SeatSlot {
  id: string;
  label: string;
  pos: THREE.Vector3;
  yaw: number;
  pose: Extract<CharacterPose, "sit-bench" | "sit-ground">;
  occupiedByNpc?: string;
}

interface BenchDef {
  id: string;
  label: string;
  x: number;
  z: number;
  /** Facing yaw (0 = -Z, PI = +Z). */
  yaw: number;
  leftNpc?: string;
  rightNpc?: string;
}

const BENCH_DEFS: BenchDef[] = [
  {
    id: "bench-welcome",
    label: "bangku bambu gerbang kampung",
    x: 6.4,
    z: 26.2,
    yaw: Math.PI * 1.12,
  },
  {
    id: "bench-plaza",
    label: "bangku bambu pelataran Rumah #01",
    x: -7.4,
    z: 13.8,
    yaw: Math.PI * 0.92,
  },
  {
    id: "bench-craft",
    label: "bangku bambu Rumah #04",
    x: 26.8,
    z: 11.4,
    yaw: Math.PI * 1.08,
    leftNpc: "umbu-ndapa",
  },
  {
    id: "bench-west",
    label: "bangku bambu sisi barat",
    x: -48.5,
    z: 22.0,
    yaw: -Math.PI * 0.45,
    leftNpc: "rambu-ata",
  },
];

const WEAVING_SPOT = {
  x: -26.5,
  z: 13.0,
  yaw: Math.PI * 0.88,
};

function mergeStaticGeometries(parts: Array<{ geo: THREE.BufferGeometry; col: THREE.Color }>): THREE.BufferGeometry {
  const nonIndexed: Array<{ g: THREE.BufferGeometry; col: THREE.Color }> = [];
  let total = 0;
  for (const p of parts) {
    const g = p.geo.index ? p.geo.toNonIndexed() : p.geo.clone();
    if (!g.attributes.normal) g.computeVertexNormals();
    total += g.attributes.position.count;
    nonIndexed.push({ g, col: p.col });
    p.geo.dispose();
  }

  const posArr = new Float32Array(total * 3);
  const normArr = new Float32Array(total * 3);
  const colArr = new Float32Array(total * 3);
  let off = 0;
  for (const { g, col } of nonIndexed) {
    const pos = g.attributes.position as THREE.BufferAttribute;
    const norm = g.attributes.normal as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      const k = off + i;
      posArr[k * 3] = pos.getX(i);
      posArr[k * 3 + 1] = pos.getY(i);
      posArr[k * 3 + 2] = pos.getZ(i);
      normArr[k * 3] = norm.getX(i);
      normArr[k * 3 + 1] = norm.getY(i);
      normArr[k * 3 + 2] = norm.getZ(i);
      colArr[k * 3] = col.r;
      colArr[k * 3 + 1] = col.g;
      colArr[k * 3 + 2] = col.b;
    }
    off += pos.count;
    g.dispose();
  }

  const merged = new THREE.BufferGeometry();
  merged.setAttribute("position", new THREE.BufferAttribute(posArr, 3));
  merged.setAttribute("normal", new THREE.BufferAttribute(normArr, 3));
  merged.setAttribute("color", new THREE.BufferAttribute(colArr, 3));
  merged.computeBoundingSphere();
  return merged;
}

/** Build a traditional Sumba bamboo bench (seat height 0.46 m, width 2.1 m, depth 0.56 m). */
function createBambooBenchGeometry(): THREE.BufferGeometry {
  const parts: Array<{ geo: THREE.BufferGeometry; col: THREE.Color }> = [];
  const bambooLight = new THREE.Color("#b8955c");
  const bambooDark = new THREE.Color("#7c5d32");
  const rattan = new THREE.Color("#4e351c");

  // 4 top bamboo slats along X
  for (let i = 0; i < 4; i++) {
    const z = -0.21 + i * 0.14;
    const g = new THREE.CylinderGeometry(0.052, 0.052, 2.12, 7);
    g.rotateZ(Math.PI / 2);
    g.translate(0, 0.44, z);
    parts.push({ geo: g, col: i % 2 === 0 ? bambooLight : bambooDark });
  }

  // 2 cross support beams beneath slats
  for (const x of [-0.74, 0.74]) {
    const beam = new THREE.BoxGeometry(0.11, 0.08, 0.54);
    beam.translate(x, 0.37, 0);
    parts.push({ geo: beam, col: rattan });
  }

  // 4 sturdy bamboo legs + lower horizontal stretcher
  for (const x of [-0.76, 0.76]) {
    for (const z of [-0.2, 0.2]) {
      const leg = new THREE.CylinderGeometry(0.048, 0.054, 0.44, 6);
      leg.translate(x, 0.21, z);
      parts.push({ geo: leg, col: bambooDark });
    }
    const sideTie = new THREE.CylinderGeometry(0.028, 0.028, 0.44, 5);
    sideTie.rotateX(Math.PI / 2);
    sideTie.translate(x, 0.16, 0);
    parts.push({ geo: sideTie, col: rattan });
  }

  const longTie = new THREE.CylinderGeometry(0.032, 0.032, 1.56, 6);
  longTie.rotateZ(Math.PI / 2);
  longTie.translate(0, 0.16, 0);
  parts.push({ geo: longTie, col: bambooDark });

  return mergeStaticGeometries(parts);
}

/**
 * Interactive Sumba bamboo benches + traditional pandan weaving mat, backstrap loom,
 * and gentle swaying hanging Hinggi/Lau drying rack (~3 draw calls total).
 */
export class VillageSeats {
  readonly group = new THREE.Group();
  readonly seats: SeatSlot[] = [];
  readonly exclusionCircles: ExclusionCircle[] = [];

  private readonly clothPanels: Array<{ mesh: THREE.Mesh; phase: number; baseRotX: number }> = [];
  private elapsed = 0;

  constructor(scene: THREE.Scene, physics: PhysicsWorld) {
    this.group.name = "village-seats";
    scene.add(this.group);

    // ==================== 1. BAMBOO BENCHES (1 InstancedMesh = 1 draw call) ====================
    const benchGeo = createBambooBenchGeometry();
    const benchMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      vertexColors: true,
      roughness: 0.86,
      metalness: 0.02,
    });
    const benchInst = new THREE.InstancedMesh(benchGeo, benchMat, BENCH_DEFS.length);
    benchInst.name = "bamboo_benches";
    benchInst.castShadow = true;
    benchInst.receiveShadow = true;

    const dummy = new THREE.Object3D();
    const rightAxis = new THREE.Vector3();

    BENCH_DEFS.forEach((def, idx) => {
      const y = physics.groundHeight(def.x, def.z);
      dummy.position.set(def.x, y, def.z);
      dummy.rotation.set(0, def.yaw, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      benchInst.setMatrixAt(idx, dummy.matrix);

      this.exclusionCircles.push({ x: def.x, z: def.z, r: 2.3 });

      // Local +X axis in world space (facing -Z rotated by yaw)
      rightAxis.set(Math.cos(def.yaw), 0, -Math.sin(def.yaw));

      const leftPos = new THREE.Vector3(def.x, y, def.z).addScaledVector(rightAxis, -0.52);
      leftPos.y = physics.groundHeight(leftPos.x, leftPos.z);
      this.seats.push({
        id: `${def.id}-left`,
        label: def.label,
        pos: leftPos,
        yaw: def.yaw,
        pose: "sit-bench",
        occupiedByNpc: def.leftNpc,
      });

      const rightPos = new THREE.Vector3(def.x, y, def.z).addScaledVector(rightAxis, 0.52);
      rightPos.y = physics.groundHeight(rightPos.x, rightPos.z);
      this.seats.push({
        id: `${def.id}-right`,
        label: def.label,
        pos: rightPos,
        yaw: def.yaw,
        pose: "sit-bench",
        occupiedByNpc: def.rightNpc,
      });
    });

    benchInst.instanceMatrix.needsUpdate = true;
    this.group.add(benchInst);

    // ==================== 2. WEAVING MAT, LOOM & HANGING IKAT RACK (Rumah #02) ====================
    this.buildWeavingStation(physics);
  }

  private buildWeavingStation(physics: PhysicsWorld): void {
    const { x, z, yaw } = WEAVING_SPOT;
    const y = physics.groundHeight(x, z);
    const station = new THREE.Group();
    station.name = "sumba-weaving-station";
    station.position.set(x, y, z);
    station.rotation.y = yaw;

    this.exclusionCircles.push({ x, z, r: 3.1 });

    // Woven pandan mat + wooden loom frame + drying rack poles merged into 1 draw call
    const woodParts: Array<{ geo: THREE.BufferGeometry; col: THREE.Color }> = [];
    const matCol = new THREE.Color("#c8ad76");
    const matEdge = new THREE.Color("#9e7d47");
    const woodCol = new THREE.Color("#5a3b20");
    const bambooCol = new THREE.Color("#a8864f");

    // Woven pandan mat
    const matBase = new THREE.BoxGeometry(2.35, 0.035, 1.85);
    matBase.translate(0.15, 0.018, -0.15);
    woodParts.push({ geo: matBase, col: matCol });

    const matBorder = new THREE.BoxGeometry(2.44, 0.022, 1.94);
    matBorder.translate(0.15, 0.011, -0.15);
    woodParts.push({ geo: matBorder, col: matEdge });

    // Traditional backstrap loom anchor posts in front of weaver (-Z)
    for (const lx of [-0.55, 0.55]) {
      const post = new THREE.CylinderGeometry(0.032, 0.036, 0.72, 6);
      post.translate(lx, 0.36, -0.92);
      woodParts.push({ geo: post, col: woodCol });
    }
    // Loom warp beam & beater bar
    const farBar = new THREE.CylinderGeometry(0.028, 0.028, 1.22, 6);
    farBar.rotateZ(Math.PI / 2);
    farBar.translate(0, 0.56, -0.92);
    woodParts.push({ geo: farBar, col: bambooCol });

    const nearBar = new THREE.CylinderGeometry(0.024, 0.024, 1.02, 6);
    nearBar.rotateZ(Math.PI / 2);
    nearBar.translate(0, 0.34, -0.34);
    woodParts.push({ geo: nearBar, col: bambooCol });

    // Bamboo cloth-drying rack to the right (+X)
    for (const rz of [-0.85, 0.65]) {
      const pole = new THREE.CylinderGeometry(0.042, 0.05, 1.82, 6);
      pole.translate(1.85, 0.91, rz);
      woodParts.push({ geo: pole, col: bambooCol });
    }
    const rackTop = new THREE.CylinderGeometry(0.038, 0.038, 1.72, 6);
    rackTop.rotateX(Math.PI / 2);
    rackTop.translate(1.85, 1.74, -0.1);
    woodParts.push({ geo: rackTop, col: woodCol });

    const staticMesh = new THREE.Mesh(
      mergeStaticGeometries(woodParts),
      new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.9 }),
    );
    staticMesh.castShadow = true;
    staticMesh.receiveShadow = true;
    station.add(staticMesh);

    // Helper: Plane geometry mapped cleanly to the woven ikat region of our shared Sumba atlas!
    const makeIkatPlane = (w: number, h: number): THREE.PlaneGeometry => {
      const g = new THREE.PlaneGeometry(w, h, 1, 2);
      const uv = g.attributes.uv as THREE.BufferAttribute;
      for (let i = 0; i < uv.count; i++) {
        // Region A of atlas: u in [0.01..0.49], v in [0.51..0.99]
        uv.setXY(i, 0.01 + uv.getX(i) * 0.48, 0.51 + uv.getY(i) * 0.48);
      }
      return g;
    };

    const clothMatA = getSharedSumbaMaterial(NPC_VARIANTS[4]).clone();
    clothMatA.side = THREE.DoubleSide;
    const clothMatB = getSharedSumbaMaterial(PLAYER_VARIANTS.male).clone();
    clothMatB.side = THREE.DoubleSide;

    // Cloth currently being woven on the loom
    const loomCloth = new THREE.Mesh(makeIkatPlane(0.82, 0.68), clothMatA);
    loomCloth.position.set(0, 0.45, -0.63);
    loomCloth.rotation.x = -Math.PI / 2 + 0.36;
    loomCloth.castShadow = true;
    station.add(loomCloth);

    // Two colorful Hinggi & Lau cloths hanging from the bamboo drying rack (gently swaying!)
    const hangGeoA = makeIkatPlane(0.62, 1.18);
    hangGeoA.translate(0, -0.59, 0); // pivot from top bar
    const hangA = new THREE.Mesh(hangGeoA, clothMatB);
    hangA.position.set(1.85, 1.72, -0.42);
    hangA.rotation.y = Math.PI / 2;
    hangA.castShadow = true;
    station.add(hangA);
    this.clothPanels.push({ mesh: hangA, phase: 0, baseRotX: 0 });

    const hangGeoB = makeIkatPlane(0.58, 1.12);
    hangGeoB.translate(0, -0.56, 0);
    const hangB = new THREE.Mesh(hangGeoB, clothMatA);
    hangB.position.set(1.85, 1.72, 0.24);
    hangB.rotation.y = Math.PI / 2;
    hangB.castShadow = true;
    station.add(hangB);
    this.clothPanels.push({ mesh: hangB, phase: 1.7, baseRotX: 0 });

    this.group.add(station);

    // Weaver's seat (occupied by Ina Rambu Kahi)
    this.seats.push({
      id: "weaving-mat-npc",
      label: "tikar tenun Rumah #02",
      pos: new THREE.Vector3(x, y + 0.03, z),
      yaw,
      pose: "sit-ground",
      occupiedByNpc: "ina-rambu-kahi",
    });

    // Visitor sitting spot on the side of the woven pandan mat
    const sideAxis = new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw));
    const guestPos = new THREE.Vector3(x, y + 0.03, z).addScaledVector(sideAxis, 0.92);
    guestPos.y = physics.groundHeight(guestPos.x, guestPos.z) + 0.03;
    this.seats.push({
      id: "weaving-mat-guest",
      label: "tikar pandan penenun",
      pos: guestPos,
      yaw: yaw + 0.55,
      pose: "sit-ground",
    });
  }

  getSeatByNpc(npcId: string): SeatSlot | undefined {
    return this.seats.find((s) => s.occupiedByNpc === npcId);
  }

  findNearestAvailableSeat(playerFeet: THREE.Vector3, maxDist = 2.6): SeatSlot | null {
    let best: SeatSlot | null = null;
    let bestD2 = maxDist * maxDist;
    for (const s of this.seats) {
      if (s.occupiedByNpc) continue;
      const dx = s.pos.x - playerFeet.x;
      const dy = s.pos.y - playerFeet.y;
      const dz = s.pos.z - playerFeet.z;
      if (Math.abs(dy) > 1.8) continue;
      const d2 = dx * dx + dz * dz;
      if (d2 < bestD2) {
        bestD2 = d2;
        best = s;
      }
    }
    return best;
  }

  update(dt: number): void {
    this.elapsed += dt;
    for (const p of this.clothPanels) {
      p.mesh.rotation.x = Math.sin(this.elapsed * 1.9 + p.phase) * 0.09 + Math.sin(this.elapsed * 3.1 + p.phase) * 0.03;
    }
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
