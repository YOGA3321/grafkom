# Kampung Adat Sumba 3D — Uma Mbatangu

Eksplorasi WebGL 3D interaktif perkampungan adat Sumba di atas **Three.js r186 + TypeScript + Vite + Rapier3D**, dibangun dari master Blender `rumah_adat_sumba_utuh.blend` (15 rumah, medan sabana, jalan melingkar, kubur batu, lentera).

## Fitur

| Fitur | Implementasi |
|---|---|
| 15 rumah | `InstancedMesh` dua pool (LOD0 46.9k tris / LOD1 10.6k tris) + frustum culling per-instance, update hanya saat kamera bergerak |
| Interior HD | Satu mesh 54k tris di-precompile saat loading, dipindah ke rumah terdekat; zona 2 + histeresis (aktif <16 m, tetap aktif <10.5 m, lepas >19 m) |
| Siklus 24 jam | `DayNightSystem` (Neutral tone mapping): kubah langit shader, bintang, 10 keyframe warna, IBL PMREM sekali saat loading, bayangan "texel-snapped" yang hanya update tiap 1.5 m / 1° |
| Lentera malam | Emissive + sprite glow aditif di tiap titik lentera + 1 PointLight hangat yang mengikuti lentera terdekat |
| Fisika | Rapier trimesh terrain + jalan + **props batu/tiang/tembok** (termasuk tiang lentera) + collider silinder batang pohon; dekorasi memakai grup terpisah agar diabaikan raycast tanah + proxy collider per rumah (lantai, 4 dinding dengan pintu, ramp beranda, ramp tangga belakang, dek, loteng dengan hatch) |
| Player | Kinematic character controller: jalan/lari/lompat, autostep, slope 58°, panjat loteng (ladder zone 1.0 → 6.2 m) |
| Interaksi | Raycast 3.4 m ke lentera/kubur batu, tombol `E`, toast edukasi (hook untuk misi lanjutan) |
| Mobile | Joystick kiri, touch-look kanan, tombol LARI/LONCAT/E ≥ 48 px, HUD naik otomatis di atas dock |
| Kualitas | Preset HD / Seimbang / Hemat + adaptive DPR (0.7–1.0 × cap) berdasarkan frame time |

## Menjalankan

**Cara cepat (Windows):** klik dua kali `start.bat` — dependency diinstall otomatis, server jalan, browser terbuka.

Manual:

```bash
cd kampung-sumba-3d
npm install
npm run dev        # http://127.0.0.1:5188
npm run build      # tsc --noEmit + vite build
npm run preview
```

## Kontrol

| Aksi | Desktop | Mobile |
|---|---|---|
| Jalan | `WASD` / panah | joystick kiri |
| Lari | `Shift` | tombol LARI |
| Lompat | `Space` | tombol LONCAT |
| Menoleh | pointer lock (klik kanvas) | geser sisi kanan layar |
| Interaksi | `E` | tombol E |

## Struktur

```
kampung-sumba-3d/
├── public/assets/models/*.glb     # meshopt, vertex-color baked (termasuk jalan_kampung.glb)
├── public/assets/data/*.json      # layout 15 rumah + 25 pohon, bbox collider
├── public/libs/basis/             # basis transcoder (siap untuk aset KTX2)
├── scripts/blender/bake_and_export_glb.py
├── scripts/optimize_assets.mjs
└── src/
    ├── core/    Engine.ts · AssetManager.ts · QualityManager.ts · DayNightSystem.ts
    ├── world/   VillageBuilder.ts · PhysicsWorld.ts
    ├── player/  InputSystem.ts · PlayerController.ts
    └── ui/      HUD.ts
```

## Pipeline aset

```bash
# 1) Blender: bake vertex color + ekspor GLB + JSON layout/collider
blender -b ../rumah_adat_sumba/rumah_adat_sumba_utuh.blend \
  --python scripts/blender/bake_and_export_glb.py

# 2) Kompresi meshopt + validasi
npm run optimize:assets
```

Hasil: 24 MB GLB mentah → **2.4 MB** total (-80…-88% per file). Tidak ada tekstur
(KTX2) karena warna di-bake ke `COLOR_0` — lihat `docs/asset-pipeline.md`.

## Status & batasan

- Diuji di Chrome headless 762×428: **60 FPS**, **7–9 draw calls**, 421k tris saat spawn, 731k saat di dalam rumah. Target plan: ≤120 draw call, ≤450k tris (desktop) — draw call jauh di bawah, tris sedikit di atas saat interior aktif.
- Visual memakai vertex color + AO, bukan atlas PBR/KTX2. Detail ukiran dibaca dari geometri, bukan tekstur.
- Musik/SFX belum ada (di luar scope plan ini).
- Ladder loteng memakai zona panjat; belum ada animasi tangan/kamera naik tangga.
- Belum ada bloom; lentera malam mengandalkan emissive murni.

Lihat `docs/verification.md` untuk hasil uji dan metrik lengkap.
