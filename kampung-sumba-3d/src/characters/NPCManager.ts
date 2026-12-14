import * as THREE from "three";
import {
  NPC_VARIANTS,
  SumbaCharacterRig,
  type CharacterPose,
  type Gender,
  type SumbaVariant,
} from "./SumbaAttire";
import type { PhysicsWorld } from "../world/PhysicsWorld";
import type { VillageSeats } from "../world/VillageSeats";

export interface DialoguePage {
  heading: string;
  body: string;
  culturalNote: string;
}

export interface NpcProfile {
  id: string;
  name: string;
  role: string;
  gender: Gender;
  attireSummary: string;
  discoveryId: string;
  variantIndex: number;
  startPos: [number, number];
  /** Default facing yaw when standing still (0 = -Z, PI = +Z). */
  facingYaw: number;
  /** Seated/weaving activity pose (defaults to stand). */
  defaultPose?: CharacterPose;
  /** Warm response when player waves with Tabea (key 2). */
  greetReply: string;
  /** Optional XZ patrol waypoints. */
  waypoints?: Array<[number, number]>;
  walkSpeed?: number;
  pages: DialoguePage[];
}

export const SUMBA_NPCS: NpcProfile[] = [
  {
    id: "rambu-lika",
    name: "Rambu Lika",
    role: "Warga Penyambut Kampung",
    gender: "female",
    attireSummary: "Lau Indigo · Kebaya Krim · Mahkota Tiduhai",
    discoveryId: "kampung",
    variantIndex: 3,
    startPos: [3.4, 26.8],
    facingYaw: Math.PI * 0.92,
    greetReply: "Tabea! Selamat datang di Kampung Adat Uma Mbatangu.",
    pages: [
      {
        heading: "Selamat Datang di Kampung Adat Sumba",
        body: "Tabea! Selamat datang di perkampungan adat Uma Mbatangu. Di hadapanmu berdiri 15 rumah menara beratap alang-alang yang mengelilingi pelataran kampung dan kubur batu leluhur.",
        culturalNote: "Tips: Tekan V untuk ganti kamera (FPS/TPS/Burung), G untuk ganti busana Pria/Wanita, 1 untuk Duduk (atau dekati bangku bambu), dan 2 untuk Sapa Tabea.",
      },
      {
        heading: "Menjelajah & Menyapa Warga",
        body: "Silakan berjalan menyusuri jalan melingkar, duduk santai di bangku bambu kampung, masuk ke dalam rumah lewat tangga beranda, atau memanjat tangga bambu menuju menara loteng.",
        culturalNote: "Pakaian yang kukenakan adalah kain sarung Lau, kebaya adat, sisir tanduk Tiduhai di sanggul, serta anting emas Mamuli.",
      },
    ],
  },
  {
    id: "rato-umbu-pati",
    name: "Rato Umbu Pati",
    role: "Tetua Adat (Pemangku Marapu)",
    gender: "male",
    attireSummary: "Hinggi Indigo · Tera Berjambul · Katopo",
    discoveryId: "marapu",
    variantIndex: 0,
    startPos: [-4.6, 13.8],
    facingYaw: Math.PI * 0.96,
    greetReply: "Tabea, anak muda. Semoga damai dan restu leluhur menyertaimu.",
    pages: [
      {
        heading: "Filosofi Marapu & Keseimbangan Alam",
        body: "Dalam tradisi masyarakat Sumba, Marapu adalah kepercayaan leluhur yang menghubungkan manusia, alam sabana, dan roh nenek moyang. Setiap tiang dan tata ruang kampung dibangun mengikuti arah mata angin dan restu leluhur.",
        culturalNote: "Gelar 'Rato' adalah pemimpin spiritual adat yang menjaga upacara, doa panen, dan keselarasan hidup warga kampung.",
      },
      {
        heading: "Makna Busana Adat Laki-laki Sumba",
        body: "Kami para pria mengenakan dua lembar kain tenun Hinggi — satu dililit sebagai sarung dan satu diselempangkan di bahu — bersama ikat kepala Tera (Kapouta) yang menjulang serta parang adat Katopo di pinggang kiri.",
        culturalNote: "Tera yang menjulang melambangkan kehormatan, keberanian, dan keteguhan menjaga keluarga serta kampung.",
      },
    ],
  },
  {
    id: "ina-rambu-kahi",
    name: "Ina Rambu Kahi",
    role: "Penenun Tenun Ikat Sumba",
    gender: "female",
    attireSummary: "Lau Pahudu Marun · Selendang Tenun · Marangga",
    discoveryId: "tenun",
    variantIndex: 4,
    startPos: [-26.5, 13.0],
    facingYaw: Math.PI * 0.88,
    defaultPose: "sit-weave",
    greetReply: "Tabea! Mari duduk di tikar pandan, lihat kain tenun yang sedang kutenun.",
    pages: [
      {
        heading: "Tenun Ikat Hinggi & Lau",
        body: "Sehelai kain tenun ikat Sumba bisa memakan waktu berbulan-bulan. Benang kapas diikat satu per satu sebelum dicelup pewarna alami: akar mengkudu (Kombu) untuk merah marun dan daun nila untuk biru indigo gelap.",
        culturalNote: "Motif kuda Sandelwood (Njara), tanduk kerbau, dan andugu bukan sekadar hiasan, melainkan doa dan penanda status sosial.",
      },
      {
        heading: "Perbedaan Kain Pria & Wanita",
        body: "Laki-laki mengenakan Hinggi yang berbentuk lembaran persegi panjang berumbai Kabakil, sedangkan perempuan mengenakan Lau yang dijahit melingkar sebagai sarung panjang hingga mata kaki, kadang dihiasi manik-manik Lau Hada.",
        culturalNote: "Di samping tikar ini terbentang jemuran kain Hinggi dan Lau yang baru selesai dicelup pewarna alami.",
      },
    ],
  },
  {
    id: "umbu-ndapa",
    name: "Umbu Ndapa",
    role: "Pengrajin Uma Mbatangu",
    gender: "male",
    attireSummary: "Hinggi Kombu · Kemeja Tenun · Katopo",
    discoveryId: "arsitektur",
    variantIndex: 1,
    startPos: [26.8, 11.4],
    facingYaw: Math.PI * 1.08,
    defaultPose: "sit-bench",
    greetReply: "Tabea! Duduklah di bangku bambu sebelahku jika ingin rehat sebentar.",
    pages: [
      {
        heading: "Tiga Tingkat Kosmologi Uma Mbatangu",
        body: "Perhatikan atap menjulang rumah adat kami — disebut Uma Mbatangu atau rumah bermenara. Strukturnya mencerminkan tiga lapisan dunia: kolong bawah (Kali Kabunga) untuk ternak, lantai tengah tempat keluarga tinggal, dan menara atas bagi roh Marapu.",
        culturalNote: "Di dalam ruang tengah terdapat 4 pilar kayu utama berukir (Kambaniru) yang menopang menara atap alang-alang.",
      },
      {
        heading: "Coba Naik ke Loteng & Dek Belakang",
        body: "Kamu bisa masuk lewat tangga depan menuju beranda, mengelilingi meja bambu berbentuk huruf U, lalu naik lewat tangga belakang menuju dek atau memanjat tangga bambu curam menuju menara loteng di ketinggian 6 meter!",
        culturalNote: "Atap alang-alang setinggi belasan meter berfungsi mendinginkan ruangan secara alami di tengah terik sabana Sumba.",
      },
    ],
  },
  {
    id: "umbu-meha",
    name: "Umbu Meha",
    role: "Penjaga Lentera & Jalan Kampung",
    gender: "male",
    attireSummary: "Hinggi Cokelat Sabana · Tera · Katopo",
    discoveryId: "lentera",
    variantIndex: 2,
    startPos: [12.0, 21.5],
    facingYaw: -Math.PI * 0.5,
    greetReply: "Tabea! Jangan lupa lihat lentera bambu menyala saat malam tiba nanti.",
    waypoints: [
      [12.0, 21.5],
      [23.5, 20.5],
      [17.5, 13.5],
      [7.5, 17.5],
    ],
    walkSpeed: 1.35,
    pages: [
      {
        heading: "Lentera Bambu di Malam Sabana",
        body: "Setiap senja turun, aku menyusuri jalan melingkar kampung untuk memastikan lentera-lentera bambu menyala hangat. Di malam hari, kamu bisa mendekati lentera dan menekan E untuk menyalakan atau memadamkannya.",
        culturalNote: "Coba geser slider waktu ke Malam (21:00) di panel bawah untuk melihat bintang Sumba dan pendar cahaya lentera kampung.",
      },
    ],
  },
  {
    id: "ina-rambu-ngana",
    name: "Ina Rambu Ngana",
    role: "Penjaga Tungku & Keramahan Kampung",
    gender: "female",
    attireSummary: "Lau Gelap · Kebaya Merah Bata · Tiduhai",
    discoveryId: "lentera",
    variantIndex: 5,
    startPos: [-12.5, 33.5],
    facingYaw: 0,
    greetReply: "Tabea! Sudah mampir melihat tungku hangat di dalam rumah adat?",
    waypoints: [
      [-12.5, 33.5],
      [-2.0, 34.5],
      [11.5, 33.5],
      [14.0, 28.0],
    ],
    walkSpeed: 1.15,
    pages: [
      {
        heading: "Tungku Api (Rapu) & Tradisi Sirih Pinang",
        body: "Di tengah rumah adat terdapat tungku api bernama Rapu. Api tungku bukan hanya untuk memasak, tetapi juga menghangatkan malam dan mengawetkan bambu serta atap alang-alang dengan asapnya.",
        culturalNote: "Tamu yang bertandang ke beranda rumah Sumba biasa disambut dengan sirih pinang (Pahapa) sebagai lambang persaudaraan.",
      },
    ],
  },
  {
    id: "rambu-ata",
    name: "Rambu Ata",
    role: "Pewaris Ornamen Adat Sumba",
    gender: "female",
    attireSummary: "Lau Indigo · Kebaya Krim · Mamuli & Tiduhai",
    discoveryId: "tenun",
    variantIndex: 3,
    startPos: [-48.5, 22.0],
    facingYaw: -Math.PI * 0.45,
    defaultPose: "sit-bench",
    greetReply: "Tabea! Angin sabana sore terasa sejuk dari bangku bambu ini.",
    pages: [
      {
        heading: "Mahkota Tiduhai & Perhiasan Mamuli",
        body: "Sisir bertanduk yang tersemat di sanggulku disebut Tiduhai atau Hai Kara, biasanya diukir dari kulit penyu atau kuningan. Di telinga dan dada, kami mengenakan Mamuli — simbol kesuburan, kehidupan, dan kehormatan perempuan Sumba.",
        culturalNote: "Dalam adat perkawinan Sumba, Mamuli menjadi salah satu benda pusaka terpenting yang diwariskan lintas generasi.",
      },
    ],
  },
  {
    id: "umbu-kadu",
    name: "Umbu Kadu",
    role: "Pemuda Penjaga Sabana Timur",
    gender: "male",
    attireSummary: "Hinggi Kombu · Tera Indigo · Katopo",
    discoveryId: "kampung",
    variantIndex: 1,
    startPos: [58.0, 14.0],
    facingYaw: Math.PI * 0.5,
    greetReply: "Tabea! Sabana hari ini rimbun dan anginnya terasa segar.",
    waypoints: [
      [58.0, 14.0],
      [63.0, -4.0],
      [55.0, -14.0],
      [48.0, 6.0],
    ],
    walkSpeed: 1.5,
    pages: [
      {
        heading: "Sabana Sumba & Semangat Pasola",
        body: "Padang rumput sabana dan alang-alang keemasan yang terbentang di sekeliling kampung ini menjadi sumber pangan bagi kuda Sandelwood dan kerbau kami. Setiap musim tertentu, para kesatria Sumba merayakan Pasola — upacara ketangkasan berkuda demi panen yang subur.",
        culturalNote: "Dari perspektif burung (tombol V), kamu dapat melihat bagaimana kampung adat melindungi dirinya di tengah hamparan sabana.",
      },
    ],
  },
  {
    id: "umbu-tara",
    name: "Umbu Tara",
    role: "Penjaga Kubur Batu Megalitik",
    gender: "male",
    attireSummary: "Hinggi Indigo · Tera Merah · Katopo",
    discoveryId: "reti",
    variantIndex: 0,
    startPos: [-7.5, -36.0],
    facingYaw: Math.PI,
    greetReply: "Tabea! Batu-batu Reti ini adalah tanda bakti kami kepada leluhur.",
    waypoints: [
      [-7.5, -36.0],
      [5.5, -35.0],
    ],
    walkSpeed: 1.05,
    pages: [
      {
        heading: "Kubur Batu Megalitik (Reti)",
        body: "Batu-batu besar yang tersusun di pelataran kampung disebut Reti. Pembuatannya dilakukan dengan gotong royong ratusan warga yang menarik batu utuh dari bukit kapur menggunakan kayu dan tali rotan.",
        culturalNote: "Tradisi megalitik di Sumba masih hidup hingga masa kini sebagai wujud penghormatan tertinggi kepada leluhur keluarga.",
      },
    ],
  },
];

export interface NpcAgent {
  profile: NpcProfile;
  rig: SumbaCharacterRig;
  hitMesh: THREE.Mesh;
  pos: THREE.Vector3;
  yaw: number;
  baseYaw: number;
  pose: CharacterPose;
  waypointIndex: number;
  waitTimer: number;
  greetTimer: number;
  speed: number;
  talking: boolean;
}

function lerpAngle(current: number, target: number, factor: number): number {
  let diff = ((target - current + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return current + diff * factor;
}

/** Manages 9 animated Sumba NPCs (patrolling, standing, sitting on benches, weaving ikat, and waving back). */
export class NPCManager {
  readonly group = new THREE.Group();
  readonly agents: NpcAgent[] = [];
  readonly hitMeshes: THREE.Object3D[] = [];

  private readonly physics: PhysicsWorld;
  private readonly focusRing: THREE.Mesh;
  private readonly tmpVec = new THREE.Vector3();
  private talkingId: string | null = null;
  private pulseTime = 0;

  constructor(scene: THREE.Scene, physics: PhysicsWorld, seats: VillageSeats) {
    this.physics = physics;
    this.group.name = "sumba-npcs";
    scene.add(this.group);

    const hitGeo = new THREE.CylinderGeometry(0.48, 0.48, 1.85, 8);
    hitGeo.translate(0, 0.925, 0);
    const hitMat = new THREE.MeshBasicMaterial({ visible: false });

    for (const profile of SUMBA_NPCS) {
      const variant: SumbaVariant = NPC_VARIANTS[profile.variantIndex % NPC_VARIANTS.length];
      const rig = new SumbaCharacterRig(variant, `npc-${profile.id}`);
      const seat = seats.getSeatByNpc(profile.id);
      const pos = seat
        ? seat.pos.clone()
        : new THREE.Vector3(
            profile.startPos[0],
            physics.groundHeight(profile.startPos[0], profile.startPos[1]),
            profile.startPos[1],
          );
      const yaw = seat ? seat.yaw : profile.facingYaw;
      const pose: CharacterPose = profile.defaultPose ?? (seat ? seat.pose : "stand");

      rig.root.position.copy(pos);
      rig.root.rotation.y = yaw;
      this.group.add(rig.root);

      const hitMesh = new THREE.Mesh(hitGeo, hitMat);
      hitMesh.name = `npc_hit_${profile.id}`;
      hitMesh.userData.npcId = profile.id;
      hitMesh.position.copy(pos);
      this.group.add(hitMesh);
      this.hitMeshes.push(hitMesh);

      this.agents.push({
        profile,
        rig,
        hitMesh,
        pos,
        yaw,
        baseYaw: yaw,
        pose,
        waypointIndex: 0,
        waitTimer: 1.5 + Math.random() * 2.5,
        greetTimer: 0,
        speed: 0,
        talking: false,
      });
    }

    const ringGeo = new THREE.RingGeometry(0.48, 0.62, 24);
    ringGeo.rotateX(-Math.PI / 2);
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0xe8a33d,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.focusRing = new THREE.Mesh(ringGeo, ringMat);
    this.focusRing.visible = false;
    this.focusRing.renderOrder = 2;
    this.group.add(this.focusRing);
  }

  getById(id: string): NpcAgent | undefined {
    return this.agents.find((a) => a.profile.id === id);
  }

  setTalking(npcId: string | null): void {
    this.talkingId = npcId;
    for (const a of this.agents) {
      a.talking = a.profile.id === npcId;
    }
  }

  setFocusedNpc(npcId: string | null): void {
    const agent = npcId ? this.getById(npcId) : undefined;
    if (!agent) {
      this.focusRing.visible = false;
      return;
    }
    this.focusRing.visible = true;
    this.focusRing.position.set(agent.pos.x, agent.pos.y + 0.06, agent.pos.z);
  }

  /** Trigger a polite wave-back from the nearest villager when the player greets (key 2). */
  triggerNearbyGreeting(playerFeet: THREE.Vector3, maxDist = 6.5): NpcAgent | null {
    const nearest = this.findNearest(playerFeet, maxDist);
    if (!nearest) return null;
    nearest.greetTimer = 2.4;
    return nearest;
  }

  /** Nearest NPC within maxDist from player feet. */
  findNearest(playerFeet: THREE.Vector3, maxDist = 4.0): NpcAgent | null {
    let best: NpcAgent | null = null;
    let bestD2 = maxDist * maxDist;
    for (const a of this.agents) {
      const dx = a.pos.x - playerFeet.x;
      const dy = a.pos.y - playerFeet.y;
      const dz = a.pos.z - playerFeet.z;
      if (Math.abs(dy) > 2.2) continue;
      const d2 = dx * dx + dz * dz;
      if (d2 < bestD2) {
        bestD2 = d2;
        best = a;
      }
    }
    return best;
  }

  update(dt: number, playerFeet: THREE.Vector3): void {
    this.pulseTime += dt;
    if (this.focusRing.visible) {
      const s = 1 + Math.sin(this.pulseTime * 4.2) * 0.08;
      this.focusRing.scale.set(s, 1, s);
    }

    for (const a of this.agents) {
      const dxP = playerFeet.x - a.pos.x;
      const dzP = playerFeet.z - a.pos.z;
      const distPlayerSq = dxP * dxP + dzP * dzP;
      const isTalking = a.profile.id === this.talkingId;
      a.talking = isTalking;
      if (a.greetTimer > 0) a.greetTimer = Math.max(0, a.greetTimer - dt);
      const isGreeting = a.greetTimer > 0;
      const isSeated = a.pose !== "stand";

      let headYaw = 0;

      if (isSeated) {
        // Seated / weaving NPC stays anchored to bench or mat, turning head politely toward player
        a.speed = 0;
        a.yaw = lerpAngle(a.yaw, a.baseYaw, Math.min(1, dt * 4));
        if (isTalking || isGreeting || distPlayerSq < 25) {
          const facePlayerYaw = Math.atan2(-dxP, -dzP);
          let rel = ((facePlayerYaw - a.yaw + Math.PI) % (Math.PI * 2)) - Math.PI;
          if (rel < -Math.PI) rel += Math.PI * 2;
          headYaw = THREE.MathUtils.clamp(rel, -0.85, 0.85);
        }
      } else if (isTalking || isGreeting || distPlayerSq < 7.5) {
        a.speed = Math.max(0, a.speed - dt * 6);
        const facePlayerYaw = Math.atan2(-dxP, -dzP);
        if (isTalking || isGreeting) {
          a.yaw = lerpAngle(a.yaw, facePlayerYaw, Math.min(1, dt * 6.5));
        } else {
          let rel = ((facePlayerYaw - a.yaw + Math.PI) % (Math.PI * 2)) - Math.PI;
          if (rel < -Math.PI) rel += Math.PI * 2;
          headYaw = THREE.MathUtils.clamp(rel, -0.55, 0.55);
        }
      } else if (a.profile.waypoints && a.profile.waypoints.length >= 2) {
        if (a.waitTimer > 0) {
          a.waitTimer -= dt;
          a.speed = Math.max(0, a.speed - dt * 5);
        } else {
          const wp = a.profile.waypoints[a.waypointIndex];
          const dx = wp[0] - a.pos.x;
          const dz = wp[1] - a.pos.z;
          const dist = Math.hypot(dx, dz);
          if (dist < 0.45) {
            a.waypointIndex = (a.waypointIndex + 1) % a.profile.waypoints.length;
            a.waitTimer = 2.6 + (a.waypointIndex % 3) * 1.1;
            a.speed = 0;
          } else {
            const targetSpeed = a.profile.walkSpeed ?? 1.25;
            a.speed += (targetSpeed - a.speed) * Math.min(1, dt * 5);
            const targetYaw = Math.atan2(-dx, -dz);
            a.yaw = lerpAngle(a.yaw, targetYaw, Math.min(1, dt * 5.5));
            const step = Math.min(dist, a.speed * dt);
            a.pos.x += (dx / dist) * step;
            a.pos.z += (dz / dist) * step;
            const groundY = this.physics.groundHeight(a.pos.x, a.pos.z);
            a.pos.y += (groundY - a.pos.y) * Math.min(1, dt * 12);
          }
        }
      } else {
        a.speed = 0;
        a.yaw = lerpAngle(a.yaw, a.baseYaw, Math.min(1, dt * 2.5));
      }

      a.rig.root.position.copy(a.pos);
      a.rig.root.rotation.y = a.yaw;
      a.hitMesh.position.copy(a.pos);
      if (
        this.focusRing.visible &&
        this.focusRing.position.distanceToSquared(this.tmpVec.set(a.pos.x, a.pos.y + 0.06, a.pos.z)) < 1.2
      ) {
        this.focusRing.position.set(a.pos.x, a.pos.y + 0.06, a.pos.z);
      }

      a.rig.updateAnimation(dt, {
        speed: a.speed,
        sprint: false,
        grounded: true,
        climbing: false,
        talking: isTalking,
        greeting: isGreeting,
        pose: a.pose,
        headYaw,
      });
    }
  }

  dispose(): void {
    const disposed = new Set<THREE.BufferGeometry>();
    for (const a of this.agents) {
      if (!disposed.has(a.hitMesh.geometry)) {
        a.hitMesh.geometry.dispose();
        disposed.add(a.hitMesh.geometry);
      }
      (a.hitMesh.material as THREE.Material).dispose();
    }
    this.focusRing.geometry.dispose();
    (this.focusRing.material as THREE.Material).dispose();
  }
}
