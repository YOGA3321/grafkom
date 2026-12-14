import * as THREE from "three";
import type { VillageBuilder } from "./VillageBuilder";
import type { DayNightSystem } from "../core/DayNightSystem";
import type { NPCManager, NpcAgent } from "../characters/NPCManager";
import type { CameraMode } from "../player/PlayerController";
import type { SeatSlot, VillageSeats } from "./VillageSeats";

export interface DiscoveryItem {
  id: string;
  title: string;
  hint: string;
  summary: string;
}

export const CULTURAL_DISCOVERIES: DiscoveryItem[] = [
  {
    id: "kampung",
    title: "Tata Kampung & Penyambutan",
    hint: "Sapa Rambu Lika dekat gerbang masuk atau Umbu Kadu di sisi timur.",
    summary: "15 rumah adat Uma Mbatangu berdiri melingkar mengitari pelataran dan kubur batu leluhur.",
  },
  {
    id: "marapu",
    title: "Filosofi Marapu & Busana Pria",
    hint: "Berbicara dengan Tetua Adat Rato Umbu Pati di pelataran depan Rumah #01.",
    summary: "Marapu menuntun keseimbangan alam, manusia, dan leluhur; pria adat memakai Hinggi, Tera, dan Katopo.",
  },
  {
    id: "tenun",
    title: "Tenun Ikat Hinggi & Lau",
    hint: "Temui penenun Ina Rambu Kahi (Rumah #02) atau Rambu Ata (sisi barat).",
    summary: "Kain tenun diwarnai akar mengkudu (kombu) dan nila; perempuan memakai Lau, Tiduhai, dan Mamuli.",
  },
  {
    id: "arsitektur",
    title: "Arsitektur 3 Tingkat Uma Mbatangu",
    hint: "Bicara dengan pengrajin Umbu Ndapa (Rumah #04) atau panjat menara loteng rumah adat.",
    summary: "Kolong untuk ternak, lantai tengah untuk keluarga, dan menara atap alang-alang bagi roh leluhur.",
  },
  {
    id: "reti",
    title: "Kubur Batu Megalitik (Reti)",
    hint: "Amati batu megalitik di pelataran (tekan E) atau temui Umbu Tara di utara.",
    summary: "Reti ditarik bergotong-royong dari bukit kapur sebagai wujud penghormatan tertinggi bagi leluhur.",
  },
  {
    id: "lentera",
    title: "Lentera Kampung & Tungku Rapu",
    hint: "Periksa lentera jalan, tungku api di dalam rumah adat, atau sapa penjaga lentera.",
    summary: "Lentera bambu menerangi jalan melingkar malam hari, sementara tungku Rapu menjaga hangatnya rumah.",
  },
];

export type InteractionTarget =
  | { kind: "npc"; npc: NpcAgent; hint: string }
  | { kind: "seat"; seat: SeatSlot; hint: string }
  | { kind: "lantern"; index: number; isNight: boolean; hint: string }
  | { kind: "stone"; hint: string }
  | { kind: "hearth"; houseId: number; hint: string };

export interface DialoguePayload {
  speaker: string;
  role: string;
  badge: string;
  npcId?: string;
  pages: Array<{ heading: string; body: string; culturalNote: string }>;
}

/**
 * Unified interaction detector across FPS, TPS, and Bird's-Eye modes
 * plus the 6-item Sumba Cultural Discovery Tracker ("Jejak Budaya").
 */
export class InteractionSystem {
  readonly discovered = new Set<string>();
  currentTarget: InteractionTarget | null = null;

  private readonly raycaster = new THREE.Raycaster();
  private readonly center = new THREE.Vector2(0, 0);
  private readonly hearthWorld = new THREE.Vector3();
  private readonly tmpQuat = new THREE.Quaternion();
  private readonly upAxis = new THREE.Vector3(0, 1, 0);
  private probeAccum = 0;

  constructor(
    private readonly village: VillageBuilder,
    private readonly npcs: NPCManager,
    private readonly seats: VillageSeats,
    private readonly dayNight: DayNightSystem,
  ) {}

  unlock(discoveryId: string): DiscoveryItem | null {
    if (this.discovered.has(discoveryId)) return null;
    const item = CULTURAL_DISCOVERIES.find((d) => d.id === discoveryId);
    if (!item) return null;
    this.discovered.add(discoveryId);
    return item;
  }

  /** Detect best interactable using camera raycast (FPS) + player-feet proximity (TPS / Bird's-Eye). */
  update(
    dt: number,
    camera: THREE.PerspectiveCamera,
    playerFeet: THREE.Vector3,
    cameraMode: CameraMode,
    dialogueOpen: boolean,
    isSitting = false,
  ): { hintChanged: boolean; hint: string | null; loftDiscovered: DiscoveryItem | null } {
    let loftDiscovered: DiscoveryItem | null = null;
    // Automatic discovery when climbing up into the sacred loft tower (y > 5.4 m)
    if (playerFeet.y > 5.4 && this.village.activeHouseId > 0) {
      loftDiscovered = this.unlock("arsitektur");
    }

    if (dialogueOpen) {
      this.npcs.setFocusedNpc(null);
      return { hintChanged: false, hint: null, loftDiscovered };
    }

    this.probeAccum += dt;
    if (this.probeAccum < 0.14) {
      return { hintChanged: false, hint: this.currentTarget?.hint ?? null, loftDiscovered };
    }
    this.probeAccum = 0;

    const prevHint = this.currentTarget?.hint ?? null;
    let next: InteractionTarget | null = null;

    // 1. In FPS mode, prioritize precise center-screen raycast (NPCs + village props/lanterns)
    if (cameraMode === "fps") {
      this.raycaster.setFromCamera(this.center, camera);
      this.raycaster.far = 3.8;
      const npcHits = this.raycaster.intersectObjects(this.npcs.hitMeshes, false);
      if (npcHits.length > 0) {
        const npcId = npcHits[0].object.userData.npcId as string | undefined;
        const agent = npcId ? this.npcs.getById(npcId) : undefined;
        if (agent) {
          next = {
            kind: "npc",
            npc: agent,
            hint: `E — Bicara dengan ${agent.profile.name} (${agent.profile.role})`,
          };
        }
      }

      if (!next) {
        this.raycaster.far = 3.4;
        const propHits = this.raycaster.intersectObjects(this.village.interactables, true);
        if (propHits.length > 0) {
          next = this.classifyVillageHit(propHits[0]);
        }
      }
    }

    // 2. Proximity check from player's feet (essential for TPS & Bird's-Eye, and helpful fallback in FPS)
    if (!next) {
      const nearNpc = this.npcs.findNearest(playerFeet, cameraMode === "fps" ? 2.8 : 4.2);
      if (nearNpc) {
        next = {
          kind: "npc",
          npc: nearNpc,
          hint: `E — Bicara dengan ${nearNpc.profile.name} (${nearNpc.profile.role})`,
        };
      }
    }

    // 2b. Nearby open bamboo bench / pandan weaving mat to sit on
    if (!next && !isSitting) {
      const seat = this.seats.findNearestAvailableSeat(playerFeet, 2.4);
      if (seat) {
        next = {
          kind: "seat",
          seat,
          hint: `E — Duduk di ${seat.label}`,
        };
      }
    }

    // 3. Check indoor sacred hearth (Tungku / Rapu) when inside a house
    if (!next && this.village.isInside && this.village.activeHousePlacement) {
      const house = this.village.activeHousePlacement;
      this.tmpQuat.setFromAxisAngle(this.upAxis, house.rotY);
      this.hearthWorld
        .set(-4.1, 1.0, 0.9)
        .applyQuaternion(this.tmpQuat)
        .add(new THREE.Vector3(house.pos[0], house.pos[1], house.pos[2]));
      const distHearth = Math.hypot(
        playerFeet.x - this.hearthWorld.x,
        playerFeet.z - this.hearthWorld.z,
      );
      if (distHearth < 3.0 && Math.abs(playerFeet.y - this.hearthWorld.y) < 1.5) {
        next = {
          kind: "hearth",
          houseId: house.id,
          hint: "E — Amati Tungku Api Adat (Rapu)",
        };
      }
    }

    // 4. Proximity lantern check in TPS / Bird's-Eye modes
    if (!next && cameraMode !== "fps") {
      const lanternIdx = this.village.lanternColumnAt(playerFeet, 2.8);
      if (lanternIdx >= 0) {
        const isNight = this.dayNight.night > 0.3;
        next = {
          kind: "lantern",
          index: lanternIdx,
          isNight,
          hint: isNight
            ? this.village.isLanternOff(lanternIdx)
              ? "E — Nyalakan lentera bambu"
              : "E — Matikan lentera bambu"
            : "E — Lihat lentera bambu kampung",
        };
      }
    }

    // 5. Proximity megalithic stone check in TPS / Bird's-Eye (raycast forward from chest height)
    if (!next && cameraMode !== "fps") {
      const chest = new THREE.Vector3(playerFeet.x, playerFeet.y + 1.1, playerFeet.z);
      const dir = new THREE.Vector3();
      camera.getWorldDirection(dir);
      dir.y = 0;
      if (dir.lengthSq() > 0.001) dir.normalize();
      this.raycaster.set(chest, dir);
      this.raycaster.far = 3.2;
      const hits = this.raycaster.intersectObjects(this.village.interactables, true);
      if (hits.length > 0) {
        next = this.classifyVillageHit(hits[0]);
      }
    }

    this.currentTarget = next;
    this.npcs.setFocusedNpc(next?.kind === "npc" ? next.npc.profile.id : null);
    const nextHint = next?.hint ?? null;
    return { hintChanged: nextHint !== prevHint, hint: nextHint, loftDiscovered };
  }

  private classifyVillageHit(hit: THREE.Intersection): InteractionTarget {
    const name = hit.object.name.toLowerCase();
    let isLantern = name.includes("lantern") || name.includes("lentera");
    const idx = isLantern
      ? this.village.lanternIndexAt(hit.point)
      : this.village.lanternColumnAt(hit.point);
    if (idx >= 0) isLantern = true;

    if (isLantern) {
      const isNight = this.dayNight.night > 0.3;
      const hint =
        idx >= 0 && isNight
          ? this.village.isLanternOff(idx)
            ? "E — Nyalakan lentera bambu"
            : "E — Matikan lentera bambu"
          : "E — Lihat lentera bambu kampung";
      return { kind: "lantern", index: idx, isNight, hint };
    }
    return { kind: "stone", hint: "E — Amati kubur batu megalitik (Reti)" };
  }

  /** Execute the current interaction; returns toast, dialogue card, or a seat to sit on. */
  trigger(): {
    toast?: string;
    dialogue?: DialoguePayload;
    seat?: SeatSlot;
    unlocked?: DiscoveryItem | null;
  } {
    const t = this.currentTarget;
    if (!t) {
      return {
        toast: "Dekati warga adat, bangku bambu, lentera, kubur batu Reti, atau tungku rumah lalu tekan E.",
      };
    }

    if (t.kind === "seat") {
      return {
        seat: t.seat,
        toast: `Duduk di ${t.seat.label}. Tekan WASD atau 1 untuk berdiri.`,
      };
    }

    if (t.kind === "npc") {
      const p = t.npc.profile;
      this.npcs.setTalking(p.id);
      const unlocked = this.unlock(p.discoveryId);
      return {
        unlocked,
        dialogue: {
          speaker: p.name,
          role: p.role,
          badge: `${p.gender === "male" ? "Adat Pria" : "Adat Wanita"} · ${p.attireSummary}`,
          npcId: p.id,
          pages: p.pages,
        },
      };
    }

    if (t.kind === "lantern") {
      const unlocked = this.unlock("lentera");
      if (t.index >= 0 && t.isNight) {
        const nowOff = this.village.toggleLantern(t.index);
        return {
          unlocked,
          toast: nowOff
            ? "Lentera bambu dipadamkan. Pagi nanti akan kembali menyala otomatis."
            : "Lentera bambu dinyalakan kembali, menerangi jalan melingkar kampung.",
        };
      }
      return {
        unlocked,
        toast: "Lentera bambu kampung akan menyala hangat otomatis saat senja & malam tiba.",
      };
    }

    if (t.kind === "hearth") {
      const unlocked = this.unlock("lentera");
      return {
        unlocked,
        dialogue: {
          speaker: `Tungku Api Adat (Rapu) — Rumah #${String(t.houseId).padStart(2, "0")}`,
          role: "Pusat Kehidupan Ruang Tengah Uma Mbatangu",
          badge: "Interior Adat Sumba",
          pages: [
            {
              heading: "Jantung Kehangatan Keluarga",
              body: "Rapu adalah tungku kayu tradisional yang menyala di ruang tengah rumah adat. Selain untuk memasak dan berkumpul bersama keluarga, asap tungku secara alami mengawetkan struktur bambu dan atap alang-alang dari rayap.",
              culturalNote: "Di atas tungku dan empat pilar utama (Kambaniru), tersimpan ruang menara loteng yang dipercaya sebagai tempat bersemayamnya roh leluhur Marapu.",
            },
          ],
        },
      };
    }

    // Megalithic stone (Reti)
    const unlocked = this.unlock("reti");
    return {
      unlocked,
      dialogue: {
        speaker: "Kubur Batu Megalitik (Reti)",
        role: "Warisan Megalitik Pelataran Kampung",
        badge: "Situs Budaya Sumba",
        pages: [
          {
            heading: "Penghormatan Abadi kepada Leluhur",
            body: "Batu besar berukir yang berdiri di pelataran kampung ini disebut Reti. Dalam tradisi Sumba, batu megalitik ditarik beramai-ramai dari bukit kapur oleh ratusan warga sebagai penghormatan tertinggi bagi leluhur.",
            culturalNote: "Keberadaan Reti di tengah perkampungan mengingatkan bahwa leluhur selalu hadir menjaga kehidupan generasi penerus.",
          },
        ],
      },
    };
  }
}
