import "./style.css";
import * as THREE from "three";
import { Engine } from "./core/Engine";
import { QualityManager } from "./core/QualityManager";
import { AssetManager } from "./core/AssetManager";
import { DayNightSystem } from "./core/DayNightSystem";
import { VillageBuilder } from "./world/VillageBuilder";
import { PhysicsWorld } from "./world/PhysicsWorld";
import { InputSystem } from "./player/InputSystem";
import { PlayerController } from "./player/PlayerController";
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
    engine.applyQuality();
  },
});

async function boot(): Promise<void> {
  hud.setProgress(0.02, "menyiapkan renderer");

  const assets = new AssetManager(engine.renderer);
  const bundle = await assets.loadAll((ratio, label) => hud.setProgress(ratio, `memuat ${label}`));

  hud.setProgress(0.7, "membangun kampung");
  village = new VillageBuilder(engine.scene, bundle, quality);
  village.setLampBudget(quality.settings.lampBudget);

  hud.setProgress(0.78, "menyiapkan fisika Rapier");
  const physics = await PhysicsWorld.create(village.terrain, village.roads, bundle.layout.houses, bundle.colliders);

  hud.setProgress(0.86, "menyiapkan pencahayaan");
  dayNight = new DayNightSystem(engine.scene, engine.renderer, quality, bundle.layout.houses);

  const input = new InputSystem(engine.renderer.domElement, quality.isMobile);
  const player = new PlayerController(engine.camera, input, physics, bundle.layout);

  hud.setProgress(0.94, "kompilasi shader");
  await engine.renderer.compileAsync(engine.scene, engine.camera);
  engine.renderer.shadowMap.needsUpdate = true;

  hud.setProgress(1, "siap");
  hud.hideLoading();
  hud.setPointerLocked(quality.isMobile);

  const raycaster = new THREE.Raycaster();
  const center = new THREE.Vector2(0, 0);
  let currentLantern = -1;
  let currentIsLantern = false;
  let probe = 0;
  let currentHint: string | null = null;

  engine.onStats = (fps, calls, tris) => {
    const id = village?.activeHouseId ?? -1;
    hud.setStats(fps, calls, tris, id > 0 ? `#${String(id).padStart(2, "0")}` : "–");
  };

  engine.onFrame = (dt) => {
    if (!dayNight || !village) return;

    player.update(dt);
    physics.step(dt);
    village.update(engine.camera, dt);
    dayNight.setIndoor(village.isInside ? 1 : 0, dt);
    dayNight.update(dt, player.feet);
    village.setNightFactor(dayNight.night);

    hud.setClock(dayNight.clockLabel(), dayNight.phaseLabel());
    hud.setTime(dayNight.time);

    probe += dt;
    if (probe > 0.2) {
      probe = 0;
      raycaster.setFromCamera(center, engine.camera);
      raycaster.far = 3.4;
      const hits = raycaster.intersectObjects(village.interactables, true);
      const hit = hits[0];
      let hint: string | null = null;
      currentLantern = -1;
      currentIsLantern = false;
      if (hit) {
        const name = hit.object.name.toLowerCase();
        currentIsLantern = name.includes("lantern") || name.includes("lentera");
        currentLantern = currentIsLantern
          ? village.lanternIndexAt(hit.point)
          : village.lanternColumnAt(hit.point);
        if (currentLantern >= 0) currentIsLantern = true;
        if (currentIsLantern) {
          if (currentLantern >= 0 && dayNight.night > 0.3) {
            hint = village.isLanternOff(currentLantern) ? "E — Nyalakan lentera" : "E — Matikan lentera";
          } else {
            hint = "E — Lihat lentera bambu";
          }
        } else {
          hint = "E — Amati batu megalitik";
        }
      }
      if (hint !== currentHint) {
        currentHint = hint;
        hud.showHint(hint);
      }
      hud.setReticle(Boolean(hint));
    }

    if (input.takeInteract()) {
      if (currentIsLantern && currentLantern >= 0 && dayNight.night > 0.3) {
        const nowOff = village.toggleLantern(currentLantern);
        if (nowOff) hud.toast("Lentera dipadamkan. Pagi nanti menyala lagi.");
        else hud.toast("Lentera dinyalakan kembali.");
      } else if (currentIsLantern) {
        hud.toast("Lentera bambu menyala tiap malam di jalan melingkar kampung.");
      } else if (currentHint) {
        hud.toast("Batu megalitik ini menjadi penanda leluhur kampung.");
      } else {
        hud.toast("Tidak ada objek di dekatmu. Dekati lentera atau kubur batu.");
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
