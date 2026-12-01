# Rencana Implementasi: Kampung Adat Sumba 3D Web Interaktif (Three.js — Ringan & HD)

## 1. Overview
Membangun aplikasi/game eksplorasi 3D berbasis web (**Three.js + TypeScript + Vite**) dari aset Blender [rumah_adat_sumba_utuh.blend](./rumah_adat_sumba/rumah_adat_sumba_utuh.blend) yang menampilkan **Perkampungan Adat Sumba (15 Rumah *Uma Mbatangu*)**, jaringan jalan tanah-batu lurus & berkelok, kubur batu megalitik, pepohonan sabana, serta interior rumah lengkap (4 pilar ukir *leli*, meja bambu huruf U, tungku bara api, bilik tidur, ruangan belakang + dek atas, dan 2 tangga bambu).

Fokus utama arsitektur ini adalah mencapai **visual tajam (HD)** sekaligus **performa ringan (stabil 60 FPS di Desktop & 30–60 FPS tanpa crash memori di browser HP Android/iOS)** dengan mengikuti standar `.agents` (`threejs-game-director`, `threejs-aaa-graphics-builder`, `threejs-asset-pipeline`, `threejs-performance`, `threejs-gameplay-systems`).

---

## 2. Project Type
- **Tipe Proyek:** **WEB (3D WebGL2 Interactive Game — Desktop & Mobile Browser)**
- **Primary Agents:** `project-planner` → `game-developer` + `frontend-specialist` + `performance-optimizer`
- **Git Convention (`.agents/memory/project-conventions.md`):** Wajib membuat branch khusus `feature/kampung-sumba-threejs` sebelum menulis kode implementasi.

---

## 3. Success Criteria & Anggaran Performa (Render Budgets)
Mengacu pada standar `.agents/skills/threejs-aaa-graphics-builder/references/technical-art.md`:

| Metrik (Worst Active-Play View) | Target Desktop (Mode HD) | Target Mobile / HP (Mode Ringan-HD) |
| :--- | :--- | :--- |
| **Target FPS** | `60 FPS` (`<= 16.67 ms`) | `30–60 FPS` (`<= 16.67–33.3 ms`) |
| **Draw Calls (`renderer.info.render.calls`)** | `<= 250` | `<= 120` |
| **Triangles (`renderer.info.render.triangles`)** | `<= 500.000` | `<= 250.000` |
| **VRAM Tekstur (Estimasi)** | `<= 200 MB` | `<= 96 MB` |
| **Shadow-Casting Lights** | `1` Directional (`2048×2048`) | `1` Directional (`1024×1024`, *static/cached*) |
| **Device Pixel Ratio (`DPR` Cap)** | `Math.min(devicePixelRatio, 2.0)` | `Math.min(devicePixelRatio, 1.5)` |
| **Post-Processing Passes** | Maks `1` (opsional Bloom/SMAA) | `0` (murni Tone Mapping + IBL tanpa post-pass berat) |

**Kriteria Selesai Utama:**
- [ ] Ke-15 rumah, jalan tanah-batu lurus & melingkar, kubur batu, dan bukit sabana tampil dengan tekstur serat bambu/ukiran/batu yang tajam (tidak polos).
- [ ] Pemain (placeholder kapsul First-Person / Third-Person sebelum model orang 3D ditambahkan) dapat berjalan di jalan, naik tangga beranda, masuk ke dalam rumah, dan menaiki kedua tangga (dek belakang & loteng) tanpa menembus dinding/lantai.
- [ ] Berjalan lancar dengan kontrol `WASD + Mouse` di Laptop/PC dan `Virtual Joystick + Touch Look` di layar HP.

---

## 4. Strategi Arsitektur: Bagaimana Tetap **HD** Sekaligus **Ringan di HP**

1. **Pemisahan Eksterior & *Proximity Interior Streaming* (Pangkas >70% Poligon)**
   - Satu rumah penuh memiliki `~77.228` poligon (`15 rumah = ~1,16 juta` poligon jika dimuat mentah).
   - **Solusi:** Pecah ekspor rumah dari Blender menjadi 2 file:
     - `rumah_eksterior.glb` (~12k–16k tris: atap jerami, dinding luar, lantai panggung, tangga depan, tiang kolong) → dirender untuk **ke-15 rumah sekaligus** memakai GPU Instancing / *merged material groups*.
     - `rumah_interior_hd.glb` (pilar ukir 3D, meja huruf U, perabot, tungku, bilik, ruangan belakang + 2 tangga) → **hanya diaktifkan (mount/visible) pada 1–2 rumah terdekat saat jarak pemain `< 22 meter`**. Saat pemain mendekat ke rumah mana pun, interior HD langsung muncul mulus.

2. **Bake Tekstur Prosedural Blender → Kompresi GPU KTX2 + Meshopt**
   - Node prosedural Blender (`Wave`, `Noise`, `Random Per Island`, `Bump`) di-*bake* lewat skrip Python Blender menjadi tekstur PBR (`BaseColor`, `Normal`, `ORM: Occlusion-Roughness-Metallic`).
   - Kompresi via `@gltf-transform/cli`:
     - **Geometri:** `--compress meshopt` (waktu dekompresi di CPU HP jauh lebih instan dibanding Draco).
     - **Tekstur:** `--texture-compress ktx2` (**UASTC** untuk Normal Map ukiran kayu & serat bambu agar detail tetap tajam HD; **ETC1S** untuk warna dasar agar hemat VRAM 4x–8x di GPU HP sehingga tab browser HP tidak *force-reload*).
     - Aktifkan **Anisotropic Filtering** (`4x` di HP, `8x` di Desktop) agar tekstur jalan tanah-batu dan lantai bambu tidak buram saat dilihat menyudut.

3. **Lighting HD Hemat GPU (AgX Tone Mapping + PMREM IBL + Smart Shadow)**
   - Gunakan `THREE.AgXToneMapping` + `RoomEnvironment` / Sky IBL ter-prefilter (`PMREMGenerator`) sehingga kilap alami kayu pilar berpelitur dan bambu tampil realistis tanpa perlu banyak lampu.
   - Hanya **1 `DirectionalLight` (Matahari)** yang melempar bayangan (`castShadow = true`). Untuk bayangan lingkungan statis kampung, bekukan update shadow (`shadow.autoUpdate = false`) atau batasi frustum bayangan ketat di sekitar pemain (`±30 m`).
   - Di dalam rumah yang sedang dimasuki pemain, aktifkan maksimal **2 `PointLight` hangat tanpa shadow** (bara tungku & bohlam gantung) yang dipadukan dengan *Baked Ambient Occlusion* pada tekstur.

4. **Collision Proxy Ringan dengan Rapier WASM (Bukan Trimesh Visual)**
   - Sesuai aturan `threejs-gameplay-systems`: **dilarang** memasang collider langsung pada mesh visual 77k poligon.
   - Gunakan `@dimforge/rapier3d-compat` (*fixed timestep* `1/60s`) dengan:
     - `Heightfield` / Trimesh sangat sederhana khusus tanah & jalan.
     - **Compound Box/Cylinder/Ramp Proxy** (~30 collider kotak/miring per rumah dari JSON template) untuk lantai panggung, celah pintu, dinding, meja U, dek belakang (`Z=2.68m`), loteng (`Z=6.20m`), dan kedua tangga miring. Beban CPU physics tetap `< 1 ms` di HP.

5. **Adaptive Quality Preset (Otomatis & Manual Toggle di UI)**
   - Deteksi otomatis perangkat saat awal muat + tombol pengaturan cepat di layar:
     - **Mode HD (Desktop / HP Flagship):** DPR `2.0`, Shadow `2048`, Anisotropy `8x`, jarak aktif interior `28 m`.
     - **Mode Seimbang (Default HP):** DPR `1.5`, Shadow `1024`, Anisotropy `4x`, jarak aktif interior `20 m`.
     - **Mode Hemat (HP Low-End):** DPR `1.0`, Shadow statis `512`, jarak aktif interior `15 m`.

---

## 5. Tech Stack

| Komponen | Teknologi | Alasan Pemilihan |
| :--- | :--- | :--- |
| **Bundler & Bahasa** | **Vite + TypeScript** | Build cepat, *tree-shaking* optimal, tipe data aman sesuai standar `.agents`. |
| **3D Engine** | **Three.js (`^0.184` / `r186`)** | WebGL2 matang di semua browser Android/iOS & PC, mendukung `BatchedMesh`, `KTX2Loader`, `MeshoptDecoder`, dan `AgXToneMapping`. |
| **Physics & Karakter** | **`@dimforge/rapier3d-compat`** | Engine Rust/WASM sangat cepat dengan `KinematicCharacterController` bawaan (mendukung *auto-step* tangga & *slope limit*). |
| **Optimasi Aset CLI** | **`@gltf-transform/cli`** | Validasi glTF, kompresi `meshopt`, dan transkoding tekstur `KTX2` / `WebP`. |
| **UI & Diagnostik** | **HTML/CSS Overlay + `stats-gl`** | UI HUD & Virtual Joystick bebas *overdraw* WebGL; pantau FPS, draw calls, dan jumlah triangle secara langsung. |

---

## 6. File Structure
Aplikasi web ditempatkan terpisah dan rapi di subfolder `kampung-sumba-web/` agar aset sumber Blender di `rumah_adat_sumba/` tetap bersih:

```plaintext
c:\laragon\www\grafkom\
├── implementasi_plan.md                 # Dokumen rencana ini
├── rumah_adat_sumba/
│   ├── rumah_adat_sumba_utuh.blend      # Sumber utama 15 rumah & kampung
│   └── scripts_export/
│       └── bake_and_export_glb.py       # Skrip Blender: bake PBR + ekspor GLB modular & layout JSON
└── kampung-sumba-web/                   # Proyek Three.js (Vite + TypeScript)
    ├── index.html
    ├── package.json
    ├── tsconfig.json
    ├── vite.config.ts
    ├── public/
    │   └── assets/
    │       ├── models/
    │       │   ├── rumah_eksterior.opt.glb
    │       │   ├── rumah_interior_hd.opt.glb
    │       │   ├── kampung_lingkungan.opt.glb
    │       │   └── pohon_dan_megalitik.opt.glb
    │       └── data/
    │           ├── village_layout.json  # Koordinat & rotasi 15 rumah, pohon, kubur batu
    │           └── house_colliders.json # Box/ramp collision proxy 1 rumah (di-instance 15x)
    └── src/
        ├── main.ts                      # Entrypoint & inisialisasi aplikasi
        ├── core/
        │   ├── Engine.ts                # WebGLRenderer, DPR, AgX, Shadow, Loop Fixed-Timestep
        │   ├── AssetManager.ts          # LoadingManager, GLTFLoader + Meshopt + KTX2Loader
        │   └── QualityManager.ts        # Preset HD / Seimbang / Hemat & profil perangkat
        ├── systems/
        │   ├── PhysicsSystem.ts         # Rapier World, terrain & 15x house proxy colliders
        │   ├── InputSystem.ts           # Abstraksi aksi: Keyboard+Mouse (PC) & Touch Joystick (HP)
        │   └── InteriorStreamSystem.ts  # Aktivasi dinamis interior HD berdasarkan jarak pemain
        ├── entities/
        │   ├── PlayerController.ts      # Kinematic capsule, gravitasi, naik tangga, kamera FP/TP
        │   └── VillageWorld.ts          # Perakitan tanah, jalan, 15 rumah instanced, lampu dalam
        └── ui/
            ├── LoadingScreen.ts         # Progress bar pemuatan aset
            ├── TouchControls.ts         # Virtual joystick kiri & area sentuh kamera kanan (HP)
            └── HudOverlay.ts            # Toggle kualitas (HD/Ringan), tombol kamera, & info FPS
```

---

## 7. Task Breakdown & Dependency Graph

```mermaid
flowchart TD
    T0["T0: Buat Git Branch"] --> T1["T1: Skrip Bake PBR & Ekspor Modular Blender"]
    T1 --> T2["T2: Kompresi KTX2 & Meshopt (gltf-transform)"]
    T0 --> T3["T3: Scaffold Proyek Vite + TS + Three.js"]
    T2 --> T4["T4: Asset Loader, Instancing 15 Rumah & Lighting HD"]
    T3 --> T4
    T4 --> T5["T5: Proximity Interior Streaming & Quality Scaler"]
    T4 --> T6["T6: Rapier Physics, Proxy Colliders & Naik Tangga"]
    T6 --> T7["T7: Kontrol PC (WASD+Mouse) & HP (Virtual Joystick) + HUD"]
    T5 --> T8["Phase X: Verifikasi Performa, Build & Audit"]
    T7 --> T8
```

### Daftar Tugas Terstruktur

| ID | Tugas | Agent & Skills | Dependensi | INPUT → OUTPUT → VERIFY |
| :--- | :--- | :--- | :--- | :--- |
| **T0** | **Inisialisasi Git Branch** (`feature/kampung-sumba-threejs`) | `devops-engineer` (`clean-code`) | - | **IN:** Repo `main` bersih<br>**OUT:** Branch `feature/kampung-sumba-threejs`<br>**VERIFY:** `git branch --show-current` menampilkan branch baru. |
| **T1** | **Bake Tekstur Prosedural & Ekspor Modular dari Blender** | `game-developer` (`threejs-aaa-graphics-builder`) | T0 | **IN:** `rumah_adat_sumba_utuh.blend`<br>**OUT:** Raw `.glb` (`rumah_eksterior`, `rumah_interior_hd`, `kampung_lingkungan`, `pohon_dan_megalitik`) + `village_layout.json` & `house_colliders.json`<br>**VERIFY:** File `.glb` & `.json` terbentuk tanpa error di Blender 5.2; tekstur ter-*bake* tidak hitam/polos. |
| **T2** | **Optimasi & Kompresi Aset Web/Mobile (`gltf-transform`)** | `performance-optimizer` (`threejs-asset-pipeline`) | T1 | **IN:** Raw `.glb` dari T1<br>**OUT:** File `*.opt.glb` terkompresi (`meshopt` + `ktx2`/`webp` maks `1024–2048px`)<br>**VERIFY:** `npx @gltf-transform/cli validate` lulus (0 error) & `inspect` menunjukkan ukuran aset turun signifikan. |
| **T3** | **Scaffold Proyek `kampung-sumba-web` (Vite + TS + Three.js + Rapier)** | `frontend-specialist` (`threejs-gameplay-systems`, `clean-code`) | T0 | **IN:** Konfigurasi stack<br>**OUT:** Struktur folder `kampung-sumba-web/`, `Engine.ts`, `QualityManager.ts`, `LoadingScreen.ts`<br>**VERIFY:** `npm install && npx tsc --noEmit` sukses tanpa error tipe. |
| **T4** | **Pemuatan Dunia Kampung, Instancing 15 Rumah & Pencahayaan HD** | `game-developer` (`threejs-loaders`, `threejs-performance`) | T2, T3 | **IN:** `*.opt.glb` + `village_layout.json`<br>**OUT:** `AssetManager.ts` & `VillageWorld.ts` dengan AgX tone mapping, Sky/IBL, shadow matahari, & 15 rumah terpasang<br>**VERIFY:** Buka `npm run dev`, ke-15 rumah & jalan tanah-batu tampil HD dengan `draw calls <= 150` di sudut pandang kampung. |
| **T5** | **Sistem *Proximity Interior Streaming* & Preset Kualitas (HD/Ringan)** | `performance-optimizer` (`threejs-performance`) | T4 | **IN:** `rumah_interior_hd.opt.glb` & posisi kamera/pemain<br>**OUT:** `InteriorStreamSystem.ts` + switch kualitas `HD / Seimbang / Hemat`<br>**VERIFY:** Interior HD otomatis aktif saat jarak `< 22 m` ke rumah mana pun & nonaktif saat menjauh; triangle aktif di HP `< 250k`. |
| **T6** | **Physics Rapier, Collision Proxy 15 Rumah & Mekanika Naik Tangga** | `game-developer` (`threejs-gameplay-systems`, `game-development`) | T4 | **IN:** `house_colliders.json` + tinggi kontur tanah<br>**OUT:** `PhysicsSystem.ts` & `PlayerController.ts` (kapsul kinematik, gravitasi, *step-offset* beranda, ramp tangga dek belakang & loteng)<br>**VERIFY:** Pemain bisa berjalan di jalan berkelok, masuk pintu, tidak tembus dinding/meja U, dan bisa menaiki kedua tangga sampai ke loteng. |
| **T7** | **Abstraksi Input Dual-Device (PC & Layar Sentuh HP) + HUD** | `frontend-specialist` (`threejs-game-ui-designer`, `mobile-design`) | T6 | **IN:** Aksi gerakan (`move`, `look`, `jump`, `sprint`)<br>**OUT:** `InputSystem.ts`, `TouchControls.ts` (Virtual Joystick & area geser kamera ukuran sentuh `>= 48px`), `HudOverlay.ts`<br>**VERIFY:** Uji di mode Desktop (`WASD` + PointerLock) & mode emulasi Mobile Touch Chrome DevTools (joystick & rotasi layar responsif). |

---

## 8. Phase X: Final Verification Checklist (Wajib Sebelum Selesai)
- [ ] **Type & Lint Check:** `npx tsc --noEmit` di `kampung-sumba-web` lulus 0 error.
- [ ] **Production Build:** `npm run build` menghasilkan bundle bersih tanpa error.
- [ ] **glTF Validation:** Semua `.opt.glb` lulus `npx @gltf-transform/cli validate`.
- [ ] **Render Budget Audit (`renderer.info`):**
  - Desktop HD: Draw calls `<= 250`, Triangles `<= 500k`, 60 FPS stabil.
  - Mobile Emulation: Draw calls `<= 120`, Triangles `<= 250k`, DPR terbatasi `<= 1.5`.
- [ ] **Audit Skrip `.agents`:**
  - `python .agents/skills/vulnerability-scanner/scripts/security_scan.py kampung-sumba-web`
  - `python .agents/skills/frontend-design/scripts/ux_audit.py kampung-sumba-web`
- [ ] **Uji Fungsional Browser (Desktop & Mobile Viewport):** Jalan di jalan lurus & belok, masuk ke `Rumah_01` maupun rumah duplikat lain, cek meja huruf U, naik ke dek ruang belakang (`Z=2.68m`) dan loteng utama (`Z=6.20m`).
