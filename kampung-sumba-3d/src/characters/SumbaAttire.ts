import * as THREE from "three";

export type Gender = "male" | "female";
export type CharacterPose = "stand" | "sit-ground" | "sit-bench" | "sit-weave";

export interface SumbaVariant {
  id: string;
  gender: Gender;
  /** Primary cloth color (indigo / kombu crimson / earth dark). */
  clothBg: string;
  /** Primary motif accent (ochre / rust / cream). */
  motifPrimary: string;
  /** Secondary motif accent (cream / gold / terracotta). */
  motifSecondary: string;
  /** Upper tunic / kebaya fabric color. */
  tunicColor: string;
  /** Skin tone hex (warm Eastern Indonesian range). */
  skinColor: string;
  /** Headcloth / selendang base color. */
  sashBg: string;
}

export const PLAYER_VARIANTS: Record<Gender, SumbaVariant> = {
  male: {
    id: "player-male",
    gender: "male",
    clothBg: "#7d2219", // Kombu crimson-terracotta (classic Sumba Hinggi Kombu)
    motifPrimary: "#e2b254",
    motifSecondary: "#efe4cc",
    tunicColor: "#e8dec8",
    skinColor: "#a8724c",
    sashBg: "#1b2842", // Deep natural indigo
  },
  female: {
    id: "player-female",
    gender: "female",
    clothBg: "#18243b", // Deep indigo Lau Pahudu / Lau Hada
    motifPrimary: "#e8b84e",
    motifSecondary: "#f2e7d0",
    tunicColor: "#7c2320", // Maroon kebaya Sumba
    skinColor: "#b27c55",
    sashBg: "#8a291e",
  },
};

export const NPC_VARIANTS: SumbaVariant[] = [
  {
    id: "npc-m-elder",
    gender: "male",
    clothBg: "#19243a",
    motifPrimary: "#d99d3b",
    motifSecondary: "#ece0c6",
    tunicColor: "#242c3b",
    skinColor: "#9c6744",
    sashBg: "#7b241a",
  },
  {
    id: "npc-m-kombu",
    gender: "male",
    clothBg: "#7a241b",
    motifPrimary: "#e0ab4a",
    motifSecondary: "#f0e5ce",
    tunicColor: "#dfd3bb",
    skinColor: "#a9734c",
    sashBg: "#1e2c44",
  },
  {
    id: "npc-m-ochre",
    gender: "male",
    clothBg: "#33241a",
    motifPrimary: "#d89036",
    motifSecondary: "#eadbc0",
    tunicColor: "#c8b596",
    skinColor: "#9e6945",
    sashBg: "#7c2c1c",
  },
  {
    id: "npc-f-indigo",
    gender: "female",
    clothBg: "#1a253d",
    motifPrimary: "#e5b650",
    motifSecondary: "#f5ebd6",
    tunicColor: "#e6dac2",
    skinColor: "#b07953",
    sashBg: "#80241c",
  },
  {
    id: "npc-f-maroon",
    gender: "female",
    clothBg: "#5d1d1c",
    motifPrimary: "#e6b956",
    motifSecondary: "#f0e4cd",
    tunicColor: "#1d283f",
    skinColor: "#a6704c",
    sashBg: "#22304a",
  },
  {
    id: "npc-f-earth",
    gender: "female",
    clothBg: "#261d17",
    motifPrimary: "#cf8e38",
    motifSecondary: "#f2e6cf",
    tunicColor: "#7a2c24",
    skinColor: "#b58059",
    sashBg: "#1a2840",
  },
];

// 12-bone skeleton indices (0 = root)
const BONE_PELVIS = 1;
const BONE_TORSO = 2;
const BONE_HEAD = 3;
const BONE_L_UPPER_ARM = 4;
const BONE_L_FOREARM = 5;
const BONE_R_UPPER_ARM = 6;
const BONE_R_FOREARM = 7;
const BONE_L_THIGH = 8;
const BONE_L_SHIN = 9;
const BONE_R_THIGH = 10;
const BONE_R_SHIN = 11;

interface UVRect {
  u0: number;
  v0: number;
  u1: number;
  v1: number;
}

function rect(x: number, y: number, w: number, h: number, pad = 4): UVRect {
  const S = 512;
  const x0 = (x + pad) / S;
  const x1 = (x + w - pad) / S;
  const y0 = 1 - (y + h - pad) / S;
  const y1 = 1 - (y + pad) / S;
  return { u0: x0, v0: y0, u1: x1, v1: y1 };
}

const ATLAS = {
  ikat: rect(0, 0, 256, 256, 2),
  sash: rect(256, 0, 256, 256, 2),
  skin: rect(0, 256, 128, 128, 8),
  hair: rect(128, 256, 128, 128, 8),
  tunic: rect(256, 256, 128, 128, 6),
  gold: rect(384, 256, 128, 128, 8),
  wood: rect(0, 384, 128, 128, 8),
  fringe: rect(128, 384, 128, 128, 6),
  dark: rect(256, 384, 128, 128, 8),
  whiteBead: rect(384, 384, 128, 128, 8),
};

const materialCache = new Map<string, THREE.MeshStandardMaterial>();
const geometryCache = new Map<Gender, THREE.BufferGeometry>();

/** Draw authentic geometric Tenun Ikat Sumba motifs onto a 512x512 atlas. */
export function createSumbaAtlasTexture(v: SumbaVariant): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext("2d")!;

  // ---- Region A (0..256, 0..256): Hinggi / Lau Woven Ikat Cloth
  ctx.fillStyle = v.clothBg;
  ctx.fillRect(0, 0, 256, 256);

  for (let y = 0; y < 256; y += 2) {
    ctx.fillStyle = y % 4 === 0 ? "rgba(255,245,220,0.045)" : "rgba(0,0,0,0.07)";
    ctx.fillRect(0, y, 256, 1);
  }
  for (let x = 0; x < 256; x += 3) {
    ctx.fillStyle = "rgba(0,0,0,0.04)";
    ctx.fillRect(x, 0, 1, 256);
  }

  const drawStripe = (y: number, h: number, color: string): void => {
    ctx.fillStyle = color;
    ctx.fillRect(0, y, 256, h);
  };
  drawStripe(10, 6, v.motifPrimary);
  drawStripe(20, 4, v.motifSecondary);
  drawStripe(28, 8, v.sashBg);
  drawStripe(40, 3, v.motifPrimary);

  const drawDiamondBand = (cy: number, step: number, r: number, color: string, centerCol: string): void => {
    for (let x = step / 2; x < 256; x += step) {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.moveTo(x, cy - r);
      ctx.lineTo(x + r * 0.9, cy);
      ctx.lineTo(x, cy + r);
      ctx.lineTo(x - r * 0.9, cy);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = centerCol;
      ctx.beginPath();
      ctx.moveTo(x, cy - r * 0.42);
      ctx.lineTo(x + r * 0.38, cy);
      ctx.lineTo(x, cy + r * 0.42);
      ctx.lineTo(x - r * 0.38, cy);
      ctx.closePath();
      ctx.fill();
    }
  };

  drawDiamondBand(64, 32, 13, v.motifSecondary, v.motifPrimary);
  drawStripe(84, 5, v.motifPrimary);
  drawStripe(92, 4, v.motifSecondary);

  // Central figurative Sumba band: Sandelwood horse (Njara) & Mamuli motifs
  ctx.fillStyle = v.sashBg;
  ctx.fillRect(0, 100, 256, 60);
  for (let x = 16; x < 256; x += 64) {
    ctx.fillStyle = v.motifSecondary;
    ctx.fillRect(x + 6, 122, 24, 10);
    ctx.fillRect(x + 24, 110, 7, 14);
    ctx.fillRect(x + 28, 108, 10, 6);
    ctx.fillRect(x + 6, 132, 4, 14);
    ctx.fillRect(x + 12, 132, 4, 14);
    ctx.fillRect(x + 23, 132, 4, 14);
    ctx.fillRect(x + 29, 132, 4, 14);
    ctx.fillRect(x + 1, 118, 6, 4);

    ctx.fillStyle = v.motifPrimary;
    ctx.beginPath();
    ctx.moveTo(x + 50, 116);
    ctx.lineTo(x + 57, 129);
    ctx.lineTo(x + 50, 142);
    ctx.lineTo(x + 43, 129);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = v.sashBg;
    ctx.fillRect(x + 48, 125, 4, 8);
  }

  drawStripe(164, 4, v.motifSecondary);
  drawStripe(172, 6, v.motifPrimary);
  drawDiamondBand(198, 24, 10, v.motifPrimary, v.motifSecondary);

  if (v.gender === "female") {
    drawStripe(216, 4, v.motifSecondary);
    for (let x = 6; x < 256; x += 12) {
      ctx.fillStyle = "#f5ecd8";
      ctx.beginPath();
      ctx.arc(x, 228, 3.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#e6b446";
      ctx.beginPath();
      ctx.arc(x + 6, 238, 2.8, 0, Math.PI * 2);
      ctx.fill();
    }
    drawStripe(246, 10, v.motifPrimary);
  } else {
    drawStripe(220, 8, v.sashBg);
    drawStripe(232, 5, v.motifSecondary);
    drawStripe(242, 14, v.motifPrimary);
  }

  // ---- Region B (256..512, 0..256): Tera Headcloth & Selendang Sash
  ctx.fillStyle = v.sashBg;
  ctx.fillRect(256, 0, 256, 256);
  for (let y = 0; y < 256; y += 24) {
    ctx.fillStyle = v.motifPrimary;
    ctx.fillRect(256, y, 256, 5);
    ctx.fillStyle = v.motifSecondary;
    ctx.fillRect(256, y + 8, 256, 3);
    for (let x = 264; x < 512; x += 24) {
      ctx.fillStyle = v.motifSecondary;
      ctx.beginPath();
      ctx.moveTo(x + 6, y + 13);
      ctx.lineTo(x + 12, y + 18);
      ctx.lineTo(x + 6, y + 23);
      ctx.lineTo(x, y + 18);
      ctx.closePath();
      ctx.fill();
    }
  }

  // ---- Region C: Skin
  const skinGrad = ctx.createLinearGradient(0, 256, 0, 384);
  skinGrad.addColorStop(0, v.skinColor);
  skinGrad.addColorStop(1, "#875738");
  ctx.fillStyle = skinGrad;
  ctx.fillRect(0, 256, 128, 128);

  // ---- Region D: Dark Hair
  ctx.fillStyle = "#1b1411";
  ctx.fillRect(128, 256, 128, 128);
  ctx.fillStyle = "rgba(95,70,55,0.18)";
  for (let x = 132; x < 252; x += 6) ctx.fillRect(x, 256, 2, 128);

  // ---- Region E: Tunic / Kebaya
  ctx.fillStyle = v.tunicColor;
  ctx.fillRect(256, 256, 128, 128);
  for (let y = 256; y < 384; y += 4) {
    ctx.fillStyle = "rgba(255,255,255,0.035)";
    ctx.fillRect(256, y, 128, 1);
  }
  ctx.fillStyle = v.motifPrimary;
  ctx.fillRect(256, 368, 128, 10);

  // ---- Region F: Gold / Brass Ornaments
  const goldGrad = ctx.createLinearGradient(384, 256, 512, 384);
  goldGrad.addColorStop(0, "#f5cc62");
  goldGrad.addColorStop(0.5, "#d89f34");
  goldGrad.addColorStop(1, "#a6711d");
  ctx.fillStyle = goldGrad;
  ctx.fillRect(384, 256, 128, 128);

  // ---- Region G: Wood / Leather
  ctx.fillStyle = "#4c2c18";
  ctx.fillRect(0, 384, 128, 128);
  ctx.fillStyle = "#6e4226";
  for (let y = 390; y < 512; y += 12) ctx.fillRect(0, y, 128, 3);

  // ---- Region H: Woven Fringe (Kabakil tassels)
  ctx.fillStyle = v.clothBg;
  ctx.fillRect(128, 384, 128, 128);
  for (let x = 128; x < 256; x += 8) {
    ctx.fillStyle = x % 16 === 0 ? v.motifSecondary : v.motifPrimary;
    ctx.fillRect(x, 384, 4, 128);
  }

  // ---- Region I: Dark Eyes / Detail
  ctx.fillStyle = "#16110e";
  ctx.fillRect(256, 384, 128, 128);

  // ---- Region J: Ivory / Shell Beadwork
  ctx.fillStyle = "#f2e7d2";
  ctx.fillRect(384, 384, 128, 128);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

export function getSharedSumbaMaterial(v: SumbaVariant): THREE.MeshStandardMaterial {
  let mat = materialCache.get(v.id);
  if (!mat) {
    mat = new THREE.MeshStandardMaterial({
      map: createSumbaAtlasTexture(v),
      roughness: 0.78,
      metalness: 0.08,
    });
    materialCache.set(v.id, mat);
  }
  return mat;
}

interface SkinnedPart {
  geo: THREE.BufferGeometry;
  bone: number;
  uv: UVRect;
  skinFn?: (x: number, y: number, z: number) => [number, number, number, number, number, number, number, number];
}

function place(
  geo: THREE.BufferGeometry,
  pos: [number, number, number],
  rot?: [number, number, number],
  scale?: [number, number, number],
): THREE.BufferGeometry {
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  if (rot) q.setFromEuler(new THREE.Euler(rot[0], rot[1], rot[2], "YXZ"));
  const s = scale ? new THREE.Vector3(scale[0], scale[1], scale[2]) : new THREE.Vector3(1, 1, 1);
  m.compose(new THREE.Vector3(pos[0], pos[1], pos[2]), q, s);
  geo.applyMatrix4(m);
  return geo;
}

function mergeSkinnedParts(parts: SkinnedPart[]): THREE.BufferGeometry {
  const nonIndexed: Array<{ g: THREE.BufferGeometry; p: SkinnedPart }> = [];
  let totalVerts = 0;

  for (const p of parts) {
    const g = p.geo.index ? p.geo.toNonIndexed() : p.geo.clone();
    if (!g.attributes.normal) g.computeVertexNormals();
    totalVerts += g.attributes.position.count;
    nonIndexed.push({ g, p });
    p.geo.dispose();
  }

  const positions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);
  const uvs = new Float32Array(totalVerts * 2);
  const skinIndices = new Uint16Array(totalVerts * 4);
  const skinWeights = new Float32Array(totalVerts * 4);

  let offset = 0;
  for (const { g, p } of nonIndexed) {
    const pos = g.attributes.position as THREE.BufferAttribute;
    const norm = g.attributes.normal as THREE.BufferAttribute;
    const uvAttr = g.attributes.uv as THREE.BufferAttribute | undefined;
    const { u0, v0, u1, v1 } = p.uv;

    for (let i = 0; i < pos.count; i++) {
      const idx = offset + i;
      const x = pos.getX(i);
      const y = pos.getY(i);
      const z = pos.getZ(i);
      positions[idx * 3] = x;
      positions[idx * 3 + 1] = y;
      positions[idx * 3 + 2] = z;

      normals[idx * 3] = norm.getX(i);
      normals[idx * 3 + 1] = norm.getY(i);
      normals[idx * 3 + 2] = norm.getZ(i);

      const su = uvAttr ? uvAttr.getX(i) : 0.5;
      const sv = uvAttr ? uvAttr.getY(i) : 0.5;
      uvs[idx * 2] = u0 + su * (u1 - u0);
      uvs[idx * 2 + 1] = v0 + sv * (v1 - v0);

      if (p.skinFn) {
        const [i0, i1, i2, i3, w0, w1, w2, w3] = p.skinFn(x, y, z);
        skinIndices[idx * 4] = i0;
        skinIndices[idx * 4 + 1] = i1;
        skinIndices[idx * 4 + 2] = i2;
        skinIndices[idx * 4 + 3] = i3;
        skinWeights[idx * 4] = w0;
        skinWeights[idx * 4 + 1] = w1;
        skinWeights[idx * 4 + 2] = w2;
        skinWeights[idx * 4 + 3] = w3;
      } else {
        skinIndices[idx * 4] = p.bone;
        skinWeights[idx * 4] = 1;
      }
    }
    offset += pos.count;
    g.dispose();
  }

  const merged = new THREE.BufferGeometry();
  merged.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  merged.setAttribute("normal", new THREE.BufferAttribute(normals, 3));
  merged.setAttribute("uv", new THREE.BufferAttribute(uvs, 2));
  merged.setAttribute("skinIndex", new THREE.Uint16BufferAttribute(skinIndices, 4));
  merged.setAttribute("skinWeight", new THREE.Float32BufferAttribute(skinWeights, 4));
  merged.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 1.0, 0), 2.1);
  return merged;
}

/** Smoothly weight sarong/skirt across pelvis, thighs, and lower shins so sitting & walking drape naturally. */
function makeSkirtSkinFn(yTop: number, yKnee: number, yBot: number) {
  return (x: number, y: number): [number, number, number, number, number, number, number, number] => {
    const rightShare = THREE.MathUtils.smoothstep(x, -0.11, 0.11);
    const leftShare = 1 - rightShare;

    if (y >= yKnee) {
      // Upper half (waist -> knee): blend pelvis into thighs
      const t = THREE.MathUtils.clamp((yTop - y) / Math.max(0.01, yTop - yKnee), 0, 1);
      const thighW = t * 0.72;
      const pelvisW = 1 - thighW;
      return [BONE_PELVIS, BONE_L_THIGH, BONE_R_THIGH, 0, pelvisW, thighW * leftShare, thighW * rightShare, 0];
    }

    // Lower half (knee -> ankle hem): blend thighs into shins so seated cloth bends over knees cleanly
    const t = THREE.MathUtils.clamp((yKnee - y) / Math.max(0.01, yKnee - yBot), 0, 1);
    const shinW = t * 0.65;
    const thighW = (1 - shinW) * 0.85;
    const pelvisW = 1 - shinW - thighW;
    if (leftShare >= 0.5) {
      return [BONE_PELVIS, BONE_L_THIGH, BONE_L_SHIN, BONE_R_THIGH, pelvisW, thighW * leftShare, shinW, thighW * rightShare];
    }
    return [BONE_PELVIS, BONE_R_THIGH, BONE_R_SHIN, BONE_L_THIGH, pelvisW, thighW * rightShare, shinW, thighW * leftShare];
  };
}

/** Build shared 12-bone skinned geometry for Male (Hinggi + Tera + Katopo) or Female (Lau + Kebaya + Tiduhai). */
function getCharacterGeometry(gender: Gender): THREE.BufferGeometry {
  const cached = geometryCache.get(gender);
  if (cached) return cached;

  const isMale = gender === "male";
  const parts: SkinnedPart[] = [];
  const add = (
    geo: THREE.BufferGeometry,
    bone: number,
    uv: UVRect,
    skinFn?: SkinnedPart["skinFn"],
  ): void => {
    parts.push({ geo, bone, uv, skinFn });
  };

  // -------------------- HEAD & FACE (facing -Z) --------------------
  add(place(new THREE.CylinderGeometry(0.055, 0.068, 0.11, 7), [0, 1.49, 0]), BONE_HEAD, ATLAS.skin);
  add(place(new THREE.SphereGeometry(0.125, 10, 8), [0, 1.63, 0], undefined, [0.92, 1.05, 0.96]), BONE_HEAD, ATLAS.skin);
  add(place(new THREE.BoxGeometry(0.026, 0.042, 0.028), [0, 1.62, -0.12]), BONE_HEAD, ATLAS.skin);
  add(place(new THREE.BoxGeometry(0.026, 0.016, 0.014), [-0.042, 1.645, -0.114]), BONE_HEAD, ATLAS.dark);
  add(place(new THREE.BoxGeometry(0.026, 0.016, 0.014), [0.042, 1.645, -0.114]), BONE_HEAD, ATLAS.dark);
  add(place(new THREE.BoxGeometry(0.036, 0.01, 0.014), [-0.042, 1.668, -0.114]), BONE_HEAD, ATLAS.hair);
  add(place(new THREE.BoxGeometry(0.036, 0.01, 0.014), [0.042, 1.668, -0.114]), BONE_HEAD, ATLAS.hair);
  add(place(new THREE.SphereGeometry(0.13, 10, 6, 0, Math.PI * 2, 0, Math.PI * 0.56), [0, 1.645, 0.012], [0.16, 0, 0]), BONE_HEAD, ATLAS.hair);

  if (isMale) {
    // ==================== MALE: TERA / KAPOUTA HEADDRESS ====================
    add(place(new THREE.CylinderGeometry(0.136, 0.132, 0.095, 10), [0, 1.71, 0], [0.06, 0, 0]), BONE_HEAD, ATLAS.sash);
    add(place(new THREE.CylinderGeometry(0.118, 0.136, 0.055, 10), [0, 1.775, 0.005]), BONE_HEAD, ATLAS.ikat);
    add(place(new THREE.ConeGeometry(0.068, 0.21, 5), [0.055, 1.86, -0.045], [-0.28, 0.2, -0.28], [1.15, 1, 0.55]), BONE_HEAD, ATLAS.sash);
    add(place(new THREE.ConeGeometry(0.048, 0.14, 5), [0.095, 1.81, -0.025], [-0.15, 0.4, -0.58], [0.9, 1, 0.5]), BONE_HEAD, ATLAS.ikat);

    // ==================== MALE: TORSO, HINGGI SELENDANG & MAMULI ====================
    add(place(new THREE.CylinderGeometry(0.175, 0.155, 0.46, 8), [0, 1.24, 0], undefined, [1.16, 1, 0.72]), BONE_TORSO, ATLAS.tunic);
    add(place(new THREE.BoxGeometry(0.125, 0.52, 0.25), [-0.12, 1.24, 0], [0, 0, -0.34]), BONE_TORSO, ATLAS.sash);
    add(place(new THREE.BoxGeometry(0.115, 0.44, 0.24), [0.13, 1.25, 0.01], [0, 0, 0.26]), BONE_TORSO, ATLAS.ikat);
    add(place(new THREE.CylinderGeometry(0.172, 0.178, 0.11, 10), [0, 0.99, 0], undefined, [1.14, 1, 0.78]), BONE_PELVIS, ATLAS.sash);
    add(place(new THREE.TorusGeometry(0.088, 0.011, 5, 10), [0, 1.41, -0.018], [Math.PI * 0.44, 0, 0]), BONE_TORSO, ATLAS.gold);
    add(place(new THREE.OctahedronGeometry(0.028, 0), [0, 1.34, -0.128], undefined, [1.1, 1.25, 0.45]), BONE_TORSO, ATLAS.gold);

    // ==================== MALE: HINGGI SARONG ====================
    const hinggiSkin = makeSkirtSkinFn(0.98, 0.48, 0.34);
    add(
      place(new THREE.CylinderGeometry(0.168, 0.205, 0.60, 10, 6), [0, 0.66, 0], undefined, [1.12, 1, 0.84]),
      BONE_PELVIS,
      ATLAS.ikat,
      hinggiSkin,
    );
    add(
      place(new THREE.BoxGeometry(0.16, 0.56, 0.045), [0.03, 0.66, -0.155], [0.04, 0, 0]),
      BONE_PELVIS,
      ATLAS.ikat,
      hinggiSkin,
    );
    add(
      place(new THREE.CylinderGeometry(0.206, 0.214, 0.055, 10, 1), [0, 0.35, 0], undefined, [1.12, 1, 0.84]),
      BONE_PELVIS,
      ATLAS.fringe,
      hinggiSkin,
    );

    // ==================== MALE: KATOPO (SUMBA PARANG) ====================
    add(place(new THREE.BoxGeometry(0.042, 0.42, 0.072), [-0.215, 0.88, -0.04], [0.46, 0.12, 0.22]), BONE_PELVIS, ATLAS.wood);
    add(place(new THREE.CylinderGeometry(0.024, 0.028, 0.13, 6), [-0.235, 1.07, -0.155], [0.62, 0.1, 0.24]), BONE_PELVIS, ATLAS.gold);
  } else {
    // ==================== FEMALE: SANGGUL, TIDUHAI & TABELO ====================
    add(place(new THREE.SphereGeometry(0.09, 8, 7), [0, 1.65, 0.115], undefined, [1.05, 0.92, 0.9]), BONE_HEAD, ATLAS.hair);
    add(place(new THREE.TorusGeometry(0.126, 0.012, 5, 12), [0, 1.70, 0.004], [Math.PI * 0.48, 0, 0]), BONE_HEAD, ATLAS.gold);
    add(place(new THREE.BoxGeometry(0.24, 0.09, 0.022), [0, 1.79, 0.085], [-0.24, 0, 0]), BONE_HEAD, ATLAS.gold);
    add(place(new THREE.ConeGeometry(0.042, 0.16, 4), [-0.12, 1.87, 0.105], [-0.24, 0, 0.42], [0.8, 1, 0.45]), BONE_HEAD, ATLAS.gold);
    add(place(new THREE.ConeGeometry(0.042, 0.16, 4), [0.12, 1.87, 0.105], [-0.24, 0, -0.42], [0.8, 1, 0.45]), BONE_HEAD, ATLAS.gold);
    add(place(new THREE.OctahedronGeometry(0.032, 0), [0, 1.805, 0.072], undefined, [1.2, 1.0, 0.4]), BONE_HEAD, ATLAS.whiteBead);
    add(place(new THREE.OctahedronGeometry(0.022, 0), [-0.126, 1.59, -0.01], undefined, [0.55, 1.25, 0.9]), BONE_HEAD, ATLAS.gold);
    add(place(new THREE.OctahedronGeometry(0.022, 0), [0.126, 1.59, -0.01], undefined, [0.55, 1.25, 0.9]), BONE_HEAD, ATLAS.gold);

    // ==================== FEMALE: KABAKIL / KEBAYA, SELENDANG & MARANGGA ====================
    add(place(new THREE.CylinderGeometry(0.145, 0.132, 0.44, 8), [0, 1.23, 0], undefined, [1.12, 1, 0.72]), BONE_TORSO, ATLAS.tunic);
    add(place(new THREE.BoxGeometry(0.095, 0.56, 0.22), [-0.105, 1.22, 0.005], [0, 0, -0.22]), BONE_TORSO, ATLAS.sash);
    add(place(new THREE.TorusGeometry(0.085, 0.011, 5, 10), [0, 1.40, -0.014], [Math.PI * 0.46, 0, 0]), BONE_TORSO, ATLAS.gold);
    add(place(new THREE.BoxGeometry(0.115, 0.05, 0.018), [0, 1.33, -0.114], [0.1, 0, 0]), BONE_TORSO, ATLAS.gold);
    add(place(new THREE.CylinderGeometry(0.148, 0.156, 0.09, 10), [0, 1.00, 0], undefined, [1.1, 1, 0.78]), BONE_PELVIS, ATLAS.sash);

    // ==================== FEMALE: LAU PAHUDU / LAU HADA ====================
    const lauSkin = makeSkirtSkinFn(0.99, 0.46, 0.12);
    add(
      place(new THREE.CylinderGeometry(0.154, 0.215, 0.84, 10, 7), [0, 0.55, 0], undefined, [1.1, 1, 0.85]),
      BONE_PELVIS,
      ATLAS.ikat,
      lauSkin,
    );
    add(
      place(new THREE.CylinderGeometry(0.214, 0.222, 0.05, 10, 1), [0, 0.125, 0], undefined, [1.1, 1, 0.85]),
      BONE_PELVIS,
      ATLAS.fringe,
      lauSkin,
    );
  }

  // -------------------- ARMS (shoulder at y=1.43, elbow at y=1.17) --------------------
  const armX = isMale ? 0.23 : 0.195;
  for (const side of [-1, 1] as const) {
    const upperBone = side < 0 ? BONE_L_UPPER_ARM : BONE_R_UPPER_ARM;
    const foreBone = side < 0 ? BONE_L_FOREARM : BONE_R_FOREARM;
    const x = side * armX;
    // Upper arm
    add(place(new THREE.CylinderGeometry(0.054, 0.048, 0.27, 7), [x, 1.30, 0]), upperBone, ATLAS.tunic);
    // Elbow cap
    add(place(new THREE.SphereGeometry(0.046, 6, 5), [x, 1.17, 0]), upperBone, isMale ? ATLAS.skin : ATLAS.tunic);
    // Forearm
    add(
      place(new THREE.CylinderGeometry(0.044, 0.036, 0.25, 7), [x, 1.045, -0.006]),
      foreBone,
      isMale ? ATLAS.skin : ATLAS.tunic,
    );
    if (!isMale) {
      add(place(new THREE.CylinderGeometry(0.042, 0.042, 0.028, 7), [x, 0.945, -0.008]), foreBone, ATLAS.gold);
    }
    // Hand
    add(place(new THREE.SphereGeometry(0.042, 6, 5), [x, 0.905, -0.012], undefined, [0.85, 1.15, 0.75]), foreBone, ATLAS.skin);
  }

  // -------------------- LEGS (hip at y=0.86, knee at y=0.44) --------------------
  for (const side of [-1, 1] as const) {
    const thighBone = side < 0 ? BONE_L_THIGH : BONE_R_THIGH;
    const shinBone = side < 0 ? BONE_L_SHIN : BONE_R_SHIN;
    const x = side * 0.095;
    // Thigh (upper leg)
    add(place(new THREE.CylinderGeometry(0.068, 0.056, 0.42, 7), [x, 0.65, 0]), thighBone, ATLAS.skin);
    // Knee + Shin (lower calf)
    add(place(new THREE.SphereGeometry(0.052, 6, 5), [x, 0.44, 0]), shinBone, ATLAS.skin);
    add(place(new THREE.CylinderGeometry(0.052, 0.042, 0.40, 7), [x, 0.24, 0]), shinBone, ATLAS.skin);
    // Foot + woven Sumba sandal
    add(place(new THREE.BoxGeometry(0.095, 0.062, 0.21), [x, 0.038, -0.042]), shinBone, ATLAS.wood);
    add(place(new THREE.BoxGeometry(0.10, 0.022, 0.22), [x, 0.011, -0.042]), shinBone, ATLAS.dark);
  }

  const geo = mergeSkinnedParts(parts);
  geometryCache.set(gender, geo);
  return geo;
}

export interface CharacterAnimState {
  speed: number;
  sprint: boolean;
  grounded: boolean;
  climbing: boolean;
  talking: boolean;
  pose?: CharacterPose;
  /** True while performing the polite Sumba Tabea greeting wave. */
  greeting?: boolean;
  /** Target local head yaw in radians (to glance toward player). */
  headYaw?: number;
}

function approach(bone: THREE.Bone, rx: number, ry: number, rz: number, blend: number): void {
  bone.rotation.x += (rx - bone.rotation.x) * blend;
  bone.rotation.y += (ry - bone.rotation.y) * blend;
  bone.rotation.z += (rz - bone.rotation.z) * blend;
}

/** Articulated 1-draw-call 12-bone Sumba character (Player or NPC) supporting walk, climb, sit, weave, and greet. */
export class SumbaCharacterRig {
  readonly root = new THREE.Group();
  readonly mesh: THREE.SkinnedMesh;
  readonly gender: Gender;
  readonly variant: SumbaVariant;

  private readonly bones: THREE.Bone[];
  private walkPhase = 0;
  private idlePhase = Math.random() * Math.PI * 2;
  private actionPhase = 0;

  constructor(variant: SumbaVariant, name = "sumba-character") {
    this.gender = variant.gender;
    this.variant = variant;
    this.root.name = name;

    const rootBone = new THREE.Bone();
    rootBone.name = "root";

    const pelvis = new THREE.Bone();
    pelvis.name = "pelvis";
    pelvis.position.set(0, 0.86, 0);
    rootBone.add(pelvis);

    const torso = new THREE.Bone();
    torso.name = "torso";
    torso.position.set(0, 0.14, 0);
    pelvis.add(torso);

    const head = new THREE.Bone();
    head.name = "head";
    head.position.set(0, 0.52, 0);
    torso.add(head);

    const armX = variant.gender === "male" ? 0.23 : 0.195;
    const leftUpperArm = new THREE.Bone();
    leftUpperArm.name = "leftUpperArm";
    leftUpperArm.position.set(-armX, 0.43, 0);
    torso.add(leftUpperArm);

    const leftForearm = new THREE.Bone();
    leftForearm.name = "leftForearm";
    leftForearm.position.set(0, -0.26, 0);
    leftUpperArm.add(leftForearm);

    const rightUpperArm = new THREE.Bone();
    rightUpperArm.name = "rightUpperArm";
    rightUpperArm.position.set(armX, 0.43, 0);
    torso.add(rightUpperArm);

    const rightForearm = new THREE.Bone();
    rightForearm.name = "rightForearm";
    rightForearm.position.set(0, -0.26, 0);
    rightUpperArm.add(rightForearm);

    const leftThigh = new THREE.Bone();
    leftThigh.name = "leftThigh";
    leftThigh.position.set(-0.095, 0, 0);
    pelvis.add(leftThigh);

    const leftShin = new THREE.Bone();
    leftShin.name = "leftShin";
    leftShin.position.set(0, -0.42, 0);
    leftThigh.add(leftShin);

    const rightThigh = new THREE.Bone();
    rightThigh.name = "rightThigh";
    rightThigh.position.set(0.095, 0, 0);
    pelvis.add(rightThigh);

    const rightShin = new THREE.Bone();
    rightShin.name = "rightShin";
    rightShin.position.set(0, -0.42, 0);
    rightThigh.add(rightShin);

    this.bones = [
      rootBone,
      pelvis,
      torso,
      head,
      leftUpperArm,
      leftForearm,
      rightUpperArm,
      rightForearm,
      leftThigh,
      leftShin,
      rightThigh,
      rightShin,
    ];

    const geo = getCharacterGeometry(variant.gender);
    const mat = getSharedSumbaMaterial(variant);
    this.mesh = new THREE.SkinnedMesh(geo, mat);
    this.mesh.name = `${name}-mesh`;
    this.mesh.castShadow = true;
    this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = true;
    this.mesh.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 1.0, 0), 2.1);

    this.root.add(rootBone);
    this.root.add(this.mesh);
    this.root.updateMatrixWorld(true);
    const skeleton = new THREE.Skeleton(this.bones);
    this.mesh.bind(skeleton);
  }

  updateAnimation(dt: number, state: CharacterAnimState): void {
    const [
      ,
      pelvis,
      torso,
      head,
      lArm,
      lFore,
      rArm,
      rFore,
      lThigh,
      lShin,
      rThigh,
      rShin,
    ] = this.bones;

    this.idlePhase += dt * 1.9;
    const blend = Math.min(1, dt * 11);
    const headYaw = state.headYaw ?? 0;
    const pose: CharacterPose = state.pose ?? "stand";
    const breathe = Math.sin(this.idlePhase);

    // -------------------- 1. CLIMBING LADDER --------------------
    if (state.climbing) {
      this.walkPhase += dt * 8.5;
      const s = Math.sin(this.walkPhase);
      pelvis.position.y += (0.86 - pelvis.position.y) * blend;
      pelvis.position.z += (0 - pelvis.position.z) * blend;
      approach(torso, -0.1, 0, 0, blend);
      approach(lArm, 1.55 + s * 0.45, 0, -0.14, blend);
      approach(lFore, 0.55 - s * 0.25, 0, 0, blend);
      approach(rArm, 1.55 - s * 0.45, 0, 0.14, blend);
      approach(rFore, 0.55 + s * 0.25, 0, 0, blend);
      approach(lThigh, 0.45 + s * 0.45, 0, 0, blend);
      approach(lShin, -0.55 - Math.max(0, s) * 0.4, 0, 0, blend);
      approach(rThigh, 0.45 - s * 0.45, 0, 0, blend);
      approach(rShin, -0.55 - Math.max(0, -s) * 0.4, 0, 0, blend);
      approach(head, 0.24, 0, 0, blend);
      return;
    }

    // -------------------- 2. JUMPING / AIRBORNE --------------------
    if (!state.grounded) {
      pelvis.position.y += (0.9 - pelvis.position.y) * blend;
      pelvis.position.z += (0 - pelvis.position.z) * blend;
      approach(torso, -0.1, 0, 0, blend);
      approach(lArm, 0.65, 0, -0.35, blend);
      approach(lFore, 0.48, 0, 0, blend);
      approach(rArm, 0.65, 0, 0.35, blend);
      approach(rFore, 0.48, 0, 0, blend);
      approach(lThigh, 0.45, 0, 0, blend);
      approach(lShin, -0.55, 0, 0, blend);
      approach(rThigh, -0.22, 0, 0, blend);
      approach(rShin, -0.38, 0, 0, blend);
      approach(head, 0, headYaw, 0, blend);
      return;
    }

    // -------------------- 3. SITTING POSES (BENCH / GROUND / WEAVING) --------------------
    if (pose !== "stand" && state.speed < 0.2) {
      if (pose === "sit-bench") {
        pelvis.position.y += (0.48 + breathe * 0.005 - pelvis.position.y) * blend;
        pelvis.position.z += (0.04 - pelvis.position.z) * blend;
        approach(lThigh, 1.46, 0.08, -0.05, blend);
        approach(lShin, -1.42, 0, 0, blend);
        approach(rThigh, 1.46, -0.08, 0.05, blend);
        approach(rShin, -1.42, 0, 0, blend);
      } else {
        // Cross-legged sitting on woven mat or savanna grass (sit-ground / sit-weave)
        pelvis.position.y += (0.23 + breathe * 0.005 - pelvis.position.y) * blend;
        pelvis.position.z += (0.02 - pelvis.position.z) * blend;
        approach(lThigh, 1.38, 0.46, -0.32, blend);
        approach(lShin, -1.85, 0, 0.56, blend);
        approach(rThigh, 1.38, -0.46, 0.32, blend);
        approach(rShin, -1.85, 0, -0.56, blend);
      }

      if (state.greeting || state.talking) {
        this.actionPhase += dt * 4.8;
        const wave = Math.sin(this.actionPhase);
        approach(torso, -0.08, 0, 0, blend);
        approach(rArm, 0.92, 0, 0.25 + wave * 0.14, blend);
        approach(rFore, 0.85 + wave * 0.15, 0, -0.18, blend);
        approach(lArm, 0.36, 0, -0.1, blend);
        approach(lFore, 0.68, 0, 0.12, blend);
        approach(head, -0.05 + Math.sin(this.actionPhase * 0.5) * 0.05, headYaw, 0, blend);
      } else if (pose === "sit-weave") {
        // Rhythmic traditional Sumba backstrap weaving motion
        this.actionPhase += dt * 3.2;
        const w = Math.sin(this.actionPhase);
        approach(torso, -0.16 + w * 0.03, 0, 0, blend);
        approach(lArm, 0.58 + w * 0.14, 0, -0.16, blend);
        approach(lFore, 0.92 - w * 0.16, 0, 0.22, blend);
        approach(rArm, 0.58 - w * 0.14, 0, 0.16, blend);
        approach(rFore, 0.92 + w * 0.16, 0, -0.22, blend);
        approach(head, -0.24, headYaw, 0, blend);
      } else {
        this.actionPhase = 0;
        approach(torso, -0.04 - breathe * 0.015, 0, 0, blend);
        approach(lArm, 0.34, 0, -0.1, blend);
        approach(lFore, 0.72, 0, 0.14, blend);
        approach(rArm, 0.34, 0, 0.1, blend);
        approach(rFore, 0.72, 0, -0.14, blend);
        approach(head, -0.02, headYaw, 0, blend);
      }
      return;
    }

    // -------------------- 4. WALKING / RUNNING --------------------
    pelvis.position.z += (0 - pelvis.position.z) * blend;
    const moving = state.speed > 0.25;
    if (moving) {
      const rate = state.sprint ? 12.2 : 8.2;
      this.walkPhase += dt * rate;
      const amp = Math.min(1, state.speed / (state.sprint ? 6.2 : 3.8));
      const stride = (state.sprint ? 0.72 : 0.46) * amp;
      const armSwing = (state.sprint ? 0.68 : 0.42) * amp;
      const s = Math.sin(this.walkPhase);

      pelvis.position.y += (0.86 + Math.abs(Math.cos(this.walkPhase)) * 0.045 * amp - pelvis.position.y) * blend;
      approach(torso, -(state.sprint ? 0.14 : 0.06) * amp, -s * 0.07 * amp, 0, blend);

      // Legs with natural knee bend on lift/trailing stride
      const lKnee = -Math.max(0, -s) * (state.sprint ? 0.85 : 0.45) * amp - 0.08 * amp;
      const rKnee = -Math.max(0, s) * (state.sprint ? 0.85 : 0.45) * amp - 0.08 * amp;
      approach(lThigh, s * stride, 0, 0, blend);
      approach(lShin, lKnee, 0, 0, blend);
      approach(rThigh, -s * stride, 0, 0, blend);
      approach(rShin, rKnee, 0, 0, blend);

      // Arms with soft elbow bend
      const baseElbow = (state.sprint ? 0.95 : 0.34) * amp;
      approach(lArm, -s * armSwing, 0, -0.07, blend);
      approach(lFore, baseElbow + Math.max(0, -s) * 0.25 * amp, 0, 0, blend);
      approach(rArm, s * armSwing, 0, 0.07, blend);
      approach(rFore, baseElbow + Math.max(0, s) * 0.25 * amp, 0, 0, blend);
      approach(head, 0, headYaw, 0, blend);
      return;
    }

    // -------------------- 5. STANDING IDLE / GREETING / TALKING --------------------
    pelvis.position.y += (0.86 + breathe * 0.008 - pelvis.position.y) * blend;
    approach(lThigh, 0, 0, 0, blend);
    approach(lShin, 0, 0, 0, blend);
    approach(rThigh, 0, 0, 0, blend);
    approach(rShin, 0, 0, 0, blend);

    if (state.greeting) {
      // Polite Sumba "Tabea" greeting bow + warm right-hand wave
      this.actionPhase += dt * 6.5;
      const wave = Math.sin(this.actionPhase);
      approach(torso, -0.14, 0, 0, blend);
      approach(rArm, 1.05, 0, 0.34 + wave * 0.16, blend);
      approach(rFore, 0.92 + wave * 0.18, 0, -0.16, blend);
      approach(lArm, 0.32, 0, -0.08, blend);
      approach(lFore, 0.88, 0, 0.28, blend);
      approach(head, -0.12 + wave * 0.04, headYaw, 0, blend);
    } else if (state.talking) {
      this.actionPhase += dt * 4.4;
      const gesture = Math.sin(this.actionPhase);
      approach(torso, -0.04, 0, 0, blend);
      approach(rArm, 0.65 + gesture * 0.15, 0, 0.18, blend);
      approach(rFore, 0.72 + gesture * 0.18, 0, -0.1, blend);
      approach(lArm, 0.24 - gesture * 0.06, 0, -0.08, blend);
      approach(lFore, 0.48, 0, 0.08, blend);
      approach(head, Math.sin(this.actionPhase * 0.5) * 0.06, headYaw, 0, blend);
    } else {
      this.actionPhase = 0;
      approach(torso, -breathe * 0.015, 0, 0, blend);
      approach(lArm, breathe * 0.03, 0, -0.06, blend);
      approach(lFore, 0.12, 0, 0, blend);
      approach(rArm, -breathe * 0.03, 0, 0.06, blend);
      approach(rFore, 0.12, 0, 0, blend);
      approach(head, 0, headYaw, 0, blend);
    }
  }
}

export function disposeSumbaAttireResources(): void {
  for (const mat of materialCache.values()) {
    mat.map?.dispose();
    mat.dispose();
  }
  materialCache.clear();
  for (const geo of geometryCache.values()) {
    geo.dispose();
  }
  geometryCache.clear();
}
