import "./style.css";
import * as THREE from "three";
import { Engine } from "./core/Engine";
import { QualityManager } from "./core/QualityManager";
import { AssetManager } from "./core/AssetManager";
import { DayNightSystem } from "./core/DayNightSystem";
import { VillageBuilder } from "./world/VillageBuilder";
import { PhysicsWorld } from "./world/PhysicsWorld";
import { VillageSeats } from "./world/VillageSeats";
import { GrassSystem } from "./world/GrassSystem";
import { InteractionSystem } from "./world/InteractionSystem";
import { NPCManager } from "./characters/NPCManager";
import { InputSystem } from "./player/InputSystem";
import { PlayerController, type CameraMode } from "./player/PlayerController";
import type { Gender } from "./characters/SumbaAttire";
import { HUD } from "./ui/HUD";

const quality = new QualityManager();
const app = document.getElementById("app");
if (!app) throw new Error("Elemen #app tidak ditemukan");

const engine = new Engine(app, quality);

if (import.meta.env.DEV) {
  engine.renderer.debug.onShaderError = (gl, program, vs, fs) => {
    (window as unknown as Record<string, unknown>).__shaderErr =
      (gl.getShaderInfoLog(vs) ?? "") + (gl.getShaderInfoLog(fs) ?? "") + (gl.getProgramInfoLog(program) ?? "");
  };
}

let dayNight: DayNightSystem | null = null;
let village: VillageBuilder | null = null;
let seats: VillageSeats | null = null;
let grass: GrassSystem | null = null;
let npcs: NPCManager | null = null;
let player: PlayerController | null = null;
let input: InputSystem | null = null;

const CAMERA_LABEL: Record<CameraMode, string> = {
  fps: "Mode Kamera: Orang Pertama (FPS)",
  tps: "Mode Kamera: Orang Ketiga (TPS) — karakter adat Sumba tampil",
  bird: "Mode Kamera: Perspektif Burung — tampak atas kampung & karakter",
};

const GENDER_LABEL: Record<Gender, string> = {
  male: "Busana Adat Pria Sumba: Hinggi Kombu, Tera & Katopo",
  female: "Busana Adat Wanita Sumba: Lau Pahudu, Kebaya, Tiduhai & Mamuli",
};

function handleSitToggle(): void {
  if (!player || !seats) return;
  const nearSeat = seats.findNearestAvailableSeat(player.feet, 2.5);
  const res = player.toggleSit(nearSeat);
  hud.setSitting(player.isSitting);
  if (res.pose === "stand") {
    hud.toast("Berdiri kembali.", 1600);
  } else if (res.seatLabel) {
    hud.toast(
      player.cameraMode === "fps"
        ? `Duduk di ${res.seatLabel} · Tekan V untuk lihat karaktermu.`
        : `Duduk santai di ${res.seatLabel}.`,
      2600,
    );
  } else {
    hud.toast(
      player.cameraMode === "fps"
        ? "Duduk bersila · Tekan V untuk lihat karaktermu, WASD/1 untuk berdiri."
        : "Duduk bersila di sabana. Tekan WASD atau 1 untuk berdiri.",
      2600,
    );
  }
}

function handleGreet(): void {
  if (!player || !npcs) return;
  player.triggerGreet();
  hud.flashGreet();
  const replied = npcs.triggerNearbyGreeting(player.feet, 7.0);
  if (replied) {
    hud.toast(`${replied.profile.name}: "${replied.profile.greetReply}"`, 3400);
  } else {
    hud.toast(
      player.cameraMode === "fps"
        ? "Sapaan Tabea! (Tekan V untuk melihat gerakan sapa karaktermu)"
        : "Tabea! Menyapa suasana Kampung Adat Sumba.",
      2400,
    );
  }
}

const hud = new HUD("Uma Mbatangu", quality, {
  onTime: (h) => {
    if (dayNight) {
      dayNight.auto = false;
      hud.setAuto(false);
      dayNight.setTime(h);
    }
  },
  onAuto: (on) => {
    if (dayNight) dayNight.auto = on;
  },
  onQuality: (tier) => {
    quality.setTier(tier);
    village?.setLampBudget(quality.settings.lampBudget);
    village?.invalidate();
    grass?.applyQuality();
    engine.applyQuality();
  },
  onCameraMode: (mode) => {
    if (!player) return;
    player.setCameraMode(mode);
    village?.invalidate();
    hud.toast(CAMERA_LABEL[mode], 2400);
  },
  onGender: (gender) => {
    if (!player) return;
    player.setGender(gender);
    if (player.cameraMode === "fps") {
      hud.toast(`${GENDER_LABEL[gender]} · Tekan V untuk melihat karakter.`, 3200);
    } else {
      hud.toast(GENDER_LABEL[gender], 2600);
    }
  },
  onSit: () => handleSitToggle(),
  onGreet: () => handleGreet(),
  onDialogueClose: () => {
    npcs?.setTalking(null);
    input?.setUiBlocked(hud.isJournalOpen);
  },
  onJournalToggle: (open) => {
    input?.setUiBlocked(open || hud.isDialogueOpen);
  },
});

async function boot(): Promise<void> {
  hud.setProgress(0.02, "menyiapkan renderer");

  const assets = new AssetManager(engine.renderer);
  const bundle = await assets.loadAll((ratio, label) => hud.setProgress(ratio * 0.62, `memuat ${label}`));

  hud.setProgress(0.65, "membangun kampung");
  village = new VillageBuilder(engine.scene, bundle, quality);
  village.setLampBudget(quality.settings.lampBudget);

  hud.setProgress(0.72, "menyiapkan fisika Rapier");
  const physics = await PhysicsWorld.create(village.terrain, village.roads, bundle.layout.houses, bundle.colliders);

  hud.setProgress(0.76, "menyiapkan bangku bambu & alat tenun");
  seats = new VillageSeats(engine.scene, physics);

  hud.setProgress(0.81, "menumbuhkan rumput, alang-alang & batuan sabana");
  grass = new GrassSystem(
    engine.scene,
    physics,
    bundle.layout.houses,
    bundle.layout.trees,
    bundle.layout.spawn.pos,
    village.props,
    quality,
    seats.exclusionCircles,
  );

  hud.setProgress(0.86, "menyiapkan warga adat Sumba");
  npcs = new NPCManager(engine.scene, physics, seats);

  hud.setProgress(0.9, "menyiapkan pencahayaan");
  dayNight = new DayNightSystem(engine.scene, engine.renderer, quality, bundle.layout.houses);

  input = new InputSystem(engine.renderer.domElement, quality.isMobile);
  player = new PlayerController(engine.scene, engine.camera, input, physics, bundle.layout);
  const interactions = new InteractionSystem(village, npcs, seats, dayNight);

  // Precompile semua shader termasuk avatar pemain agar nol stutter saat pindah kamera/busana
  const prevAvatarVis = player.avatarGroup.visible;
  player.avatarGroup.visible = true;
  hud.setProgress(0.95, "kompilasi shader");
  await engine.renderer.compileAsync(engine.scene, engine.camera);
  player.avatarGroup.visible = prevAvatarVis;
  engine.renderer.shadowMap.needsUpdate = true;

  hud.setProgress(1, "siap");
  hud.hideLoading();
  hud.setPointerLocked(quality.isMobile);

  let lastSitting = false;

  engine.onStats = (fps, calls, tris) => {
    const id = village?.activeHouseId ?? -1;
    hud.setStats(fps, calls, tris, id > 0 ? `#${String(id).padStart(2, "0")}` : "–");
  };

  engine.onFrame = (dt) => {
    if (!dayNight || !village || !player || !input || !npcs || !grass || !seats) return;

    if (input.takeCancel()) {
      if (hud.isDialogueOpen) hud.closeDialogue();
      else if (hud.isJournalOpen) hud.setJournalOpen(false);
    }

    if (input.takeJournalToggle()) {
      hud.toggleJournal();
    }

    if (input.takeCameraCycle()) {
      const next = player.cycleCameraMode();
      hud.setCameraMode(next);
      village.invalidate();
      hud.toast(CAMERA_LABEL[next], 2400);
    }

    if (input.takeGenderToggle()) {
      const next = player.toggleGender();
      hud.setGender(next);
      if (player.cameraMode === "fps") {
        hud.toast(`${GENDER_LABEL[next]} · Tekan V untuk melihat karakter.`, 3200);
      } else {
        hud.toast(GENDER_LABEL[next], 2600);
      }
    }

    if (input.takeSitToggle()) {
      handleSitToggle();
    }

    if (input.takeGreet()) {
      handleGreet();
    }

    if (input.takeRespawn()) {
      player.respawn();
      village.invalidate();
      hud.toast("Kembali ke titik awal kampung.", 1800);
    }

    player.update(dt);
    if (player.isSitting !== lastSitting) {
      lastSitting = player.isSitting;
      hud.setSitting(lastSitting);
    }

    physics.step(dt);
    seats.update(dt);
    grass.update(dt, player.feet);
    npcs.update(dt, player.feet);
    village.update(engine.camera, dt, player.feet);
    dayNight.setIndoor(village.isInside ? 1 : 0, dt);
    dayNight.update(dt, player.feet);
    village.setNightFactor(dayNight.night);

    hud.setClock(dayNight.clockLabel(), dayNight.phaseLabel());
    hud.setTime(dayNight.time);

    const probe = interactions.update(
      dt,
      engine.camera,
      player.feet,
      player.cameraMode,
      hud.isDialogueOpen,
      player.isSitting,
    );
    if (probe.loftDiscovered) {
      hud.renderDiscoveries(interactions.discovered, true);
      hud.toast(`Jejak Budaya Terbuka: ${probe.loftDiscovered.title}!`, 3800);
    }
    if (probe.hintChanged) {
      hud.showHint(probe.hint);
    }
    hud.setReticle(Boolean(probe.hint));

    if (input.takeInteract()) {
      if (hud.isDialogueOpen) {
        hud.advanceDialogue();
      } else if (!hud.isJournalOpen) {
        const res = interactions.trigger();
        if (res.seat) {
          player.sitOnSeat(res.seat);
          hud.setSitting(true);
          lastSitting = true;
        }
        if (res.unlocked) {
          hud.renderDiscoveries(interactions.discovered, true);
          hud.toast(`Jejak Budaya Terbuka: ${res.unlocked.title}!`, 3600);
        } else if (res.toast) {
          hud.toast(res.toast);
        }
        if (res.dialogue) {
          input.setUiBlocked(true);
          hud.openDialogue(res.dialogue);
        }
      }
    }
  };

  if (import.meta.env.DEV) {
    (window as unknown as Record<string, unknown>).__app = {
      engine,
      quality,
      hud,
      player,
      physics,
      village,
      seats,
      grass,
      npcs,
      interactions,
      dayNight,
      input,
      THREE,
    };
  }

  document.addEventListener("pointerlockchange", () => {
    const locked = document.pointerLockElement === engine.renderer.domElement;
    hud.setPointerLocked(locked || quality.isMobile);
  });

  engine.start();
}

boot().catch((err: unknown) => {
  console.error(err);
  const msg = err instanceof Error ? err.message : String(err);
  hud.toast(`Gagal memuat: ${msg}`, 12000);
  const status = document.querySelector(".loading__status .js-status");
  if (status) status.textContent = `gagal: ${msg}`;
});
