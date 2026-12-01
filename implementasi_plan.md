# Rencana Implementasi Final: Eksplorasi WebGL 3D Kampung Adat Sumba (*Uma Mbatangu*)
**Versi:** 2.1 (Final — Konsolidasi Revisi v2: Optimasi Mobile, Render Parsial 4-Lapis, Siklus Siang–Malam, & Standar `.agents`)  
**Target Platform:** Web Browser (Desktop HD 60 FPS & Mobile Mid-Range 30–60 FPS)  
**Project Type:** **WEB (3D WebGL2 Interactive Exploration Game)**  
**Tech Stack:** Vite + TypeScript + Three.js (`^0.184` / `r186`) + `@dimforge/rapier3d-compat` (WASM) + KTX2 (Basis Universal) + Meshopt (`@gltf-transform/cli`)  
**Konvensi Git (`.agents/memory/project-conventions.md`):** Wajib membuat branch baru `feature/kampung-sumba-threejs` sebelum menulis kode implementasi.

---

## 1. Arsitektur Render Parsial ("Kamera Parsial" — Tanpa Stutter & Tanpa Pop-In)

Untuk menjaga *loading* awal cepat dan pergerakan kamera mulus di HP maupun Laptop, **dilarang** memuat geometri polos dulu lalu men-stream tekstur saat kamera menoleh (karena memicu *GPU texture upload stutter* dan *gray pop-in*). Sebagai gantinya, digunakan **4 Lapisan Render Parsial Standar Industri**:

1. **Pre-load Aset Ringan Terkompresi di Awal (Eksterior + Lingkungan):**
   - Berkat kompresi **Meshopt + KTX2**, seluruh eksterior, medan tanah, jalan, dan pohon hanya berukuran beberapa MB dan langsung siap di VRAM sejak *loading screen*, sehingga menoleh 360° bebas *lag*.
2. **Per-Instance Frustum Culling + Dynamic LOD Packing (`LOD0` & `LOD1`) untuk 15 Rumah:**
   - *Catatan Teknis Three.js:* `THREE.InstancedMesh` bawaan hanya mengecek 1 *bounding sphere* gabungan untuk seluruh 15 rumah dan tidak otomatis mengganti LOD per instance.
   - **Solusi:** `VillageBuilder.ts` menyediakan *pool* `InstancedMesh` untuk **LOD0 (`< 40 m`, `12k–16k` tris)** dan **LOD1 (`>= 40 m`, `2k–4k` tris siluet ringan)**. Setiap pemain berpindah `> 0,5 m` atau memutar kamera, skrip menguji tiap *bounding sphere* dari ke-15 rumah terhadap `THREE.Frustum`:
     - Rumah di belakang kamera → dilewati (tidak dimasukkan ke buffer matriks aktif).
     - Rumah di depan kamera & jarak `< 40 m` → masuk ke buffer `LOD0`.
     - Rumah di depan kamera & jarak `>= 40 m` → masuk ke buffer `LOD1`.
3. **Proximity + Frustum Streaming Ber-Histeresis untuk Interior HD (`rumah_interior_hd.glb`):**
   - File `rumah_interior_hd.glb` (~60k tris: 4 pilar ukir 3D, meja bambu huruf U, perabot, tungku, bilik, ruang kosong belakang + dek `Y = 2.68 m`, dan 2 tangga bambu) dimuat satu kali di memori dan di-*precompile* shadernya (`renderer.compileAsync`) agar tidak ada *lag* saat pertama kali aktif, namun disembunyikan (`visible = false`) di awal.
   - **Aturan 2 Zona + Histeresis (Mencegah Interior Hilang Saat Menoleh di Dalam Rumah):**
     - **Zona Dalam (`jarak ke pusat rumah < 10,5 m`):** Pemain sudah berada di beranda/dalam rumah → Interior HD **WAJIB tetap aktif penuh** ke arah mana pun kamera menoleh (360°).
     - **Zona Mendekat (`jarak 10,5 m – 16,0 m`):** Interior diaktifkan hanya jika *bounding box* rumah masuk ke sudut pandang kamera (*frustum*).
     - **Histeresis:** Aktif saat `< 16,0 m`, baru dinonaktifkan saat pemain menjauh `> 19,0 m` (mencegah kedip di batas jarak).
   - **Batas Maksimal:** Maksimal **1 interior aktif** di Mobile (maksimal **2** di Desktop).
4. **Tileable Detail untuk Medan Luas vs UV Atlas untuk Bangunan:**
   - `terrain_kampung.glb` (rumput sabana) dan `jalan_tanah_batu` sepanjang kampung menggunakan **Tileable PBR KTX2 (`RepeatWrapping` + Anisotropy `4x–8x`)** agar kerikil jalan dan rumput tetap **tajam HD** di dekat kaki pemain tanpa membutuhkan tekstur raksasa (cukup `< 2 MB` VRAM).
   - Bangunan rumah & properti menggunakan **Baked UV Atlas** non-overlapping.

---

## 2. Anggaran Performa & Kriteria Keberhasilan (Render Budgets)

| Metrik (Worst Active-Play View) | Target Desktop (Mode HD) | Target Mobile (Mid-Range) | Strategi Pencapaian |
| :--- | :--- | :--- | :--- |
| **FPS** | `60 FPS` (`<= 16.67 ms`) | `30–60 FPS` (`<= 33.3 ms`) | Adaptive DPR (`max 1.5` di HP, `max 2.0` di PC) + Toggle Kualitas |
| **Triangles / Frame** | `<= 450.000` | `<= 220.000` | Dynamic Per-House Frustum/LOD0/LOD1 + Maks 1 Interior di HP |
| **Draw Calls** | `<= 120` | `<= 70` | Merge by Material + `InstancedMesh` untuk 15 rumah & vegetasi |
| **VRAM Tekstur** | `<= 300 MB` | `<= 150 MB` | Kompresi KTX2 (UASTC untuk Normal, ETC1S untuk BaseColor/ORM) |
| **Shadow-Casting Lights** | `1` Directional (`2048×2048`) | `1` Directional (`1024×1024`) | Frustum ketat `±28 m` + *Threshold/Texel-Snapped Update* |
| **Post-Processing Passes** | Maks `1` (opsional) | `0` | `AgXToneMapping` + IBL tanpa post-pass berat di HP |
| **Physics Step** | `< 1.0 ms` | `< 1.5 ms` | Rapier3D WASM (`1/60s`) dengan ~30 Compound Proxy Colliders/rumah |

---

## 3. Struktur Folder Proyek

Proyek web ditempatkan di `c:\laragon\www\grafkom\kampung-sumba-3d\` agar terpisah bersih dari sumber `.blend`:

```text
c:\laragon\www\grafkom\
├── implementasi_plan.md                     # Dokumen rencana final ini
├── rumah_adat_sumba/
│   └── rumah_adat_sumba_utuh.blend          # Sumber master 15 rumah & kampung di Blender 5.2
└── kampung-sumba-3d/
    ├── index.html
    ├── package.json
    ├── tsconfig.json
    ├── vite.config.ts
    ├── public/
    │   ├── assets/
    │   │   ├── models/
    │   │   │   ├── rumah_eksterior_lod0.glb # Meshopt + KTX2 (12k-16k tris, 3-4 grup material)
    │   │   │   ├── rumah_eksterior_lod1.glb # Meshopt + KTX2 (2k-4k tris, siluet jauh)
    │   │   │   ├── rumah_interior_hd.glb    # Meshopt + KTX2 (streaming per jarak & frustum)
    │   │   │   ├── environment_props.glb    # Kubur batu, tembok batu, pohon, lontar, lentera
    │   │   │   └── terrain_kampung.glb      # Medan sabana + jaringan jalan tanah-batu & setapak
    │   │   └── data/
    │   │       ├── village_layout.json      # Koordinat Y-up Three.js untuk 15 rumah, pohon, lampu
    │   │       └── rumah_colliders.json     # Proxy colliders (box/cylinder/ramp) ruang Y-up
    │   └── libs/
    │       └── basis/                       # Salinan dari node_modules/three/.../libs/basis/
    │           ├── basis_transcoder.js
    │           └── basis_transcoder.wasm
    ├── scripts/
    │   ├── blender/
    │   │   └── bake_and_export_glb.py       # Otomatisasi UV, Bake PBR, LOD1, & konversi koordinat Y-up
    │   └── optimize_assets.mjs              # Pipeline gltf-transform (meshopt + ktx2 UASTC/ETC1S)
    └── src/
        ├── main.ts                          # Entrypoint aplikasi & orkestrasi loading
        ├── core/
        │   ├── Engine.ts                    # WebGLRenderer (AgX), Scene, Camera, Adaptive DPR, Loop
        │   ├── AssetManager.ts              # LoadingManager, GLTFLoader + Meshopt + KTX2Loader
        │   ├── QualityManager.ts            # Preset Kualitas (HD / Seimbang / Hemat)
        │   └── DayNightSystem.ts            # Siklus Siang-Malam, Sky Dome, IBL, & Smart Shadow
        ├── world/
        │   ├── VillageBuilder.ts            # Dynamic InstancedMesh (LOD0/LOD1) & Interior Streaming
        │   └── PhysicsWorld.ts              # Rapier3D WASM, Trimesh tanah/jalan & 15x House Proxies
        ├── player/
        │   ├── InputSystem.ts               # Keyboard/Mouse + Virtual Joystick HP + Aksi 'interact'
        │   └── PlayerController.ts          # Kinematic First-Person Controller (beranda, dek, loteng)
        └── ui/
            └── HUD.ts                       # Loading screen, Slider/Preset Siang-Malam, Kualitas, FPS
```

---

## 4. Pipeline Aset & Konversi Koordinat Blender → Three.js (Task T1 & T2)

Skrip `scripts/blender/bake_and_export_glb.py` wajib menangani 5 syarat teknis berikut:
1. **UV Unwrap & Tileable Separation:**
   - Objek bangunan/properti dengan shader prosedural (`Wave`, `Noise`, `Random Per Island`, `Bump`) di-*unwrap* non-overlapping (`Smart UV Project`, *island margin* `>= 0.005`).
   - Medan tanah (`Tanah_Rumput`) dan pita jalan (`Jalan_Utama_Melingkar`, `Jalan_Masuk_Selatan`, `Setapak_*`) mempertahankan UV *tiling/ribbon* dan memakai tekstur PBR *tileable* (`512–1024px`) agar detail dekat tetap tajam HD.
2. **Bake Margin Aman:** Set *Bake Margin* minimal `8–16 px` untuk mencegah garis jahitan gelap (*seam bleeding*) saat tekstur di-mipmap di kejauhan dan dikompresi ke KTX2.
3. **Merge by Material & Pembuatan LOD1 (`InstancedMesh` Ready):**
   - Gabungkan `rumah_eksterior_lod0.glb` berdasarkan kelompok material utama (3–5 grup: atap jerami, dinding/lantai bambu, rangka/kolong kayu) sehingga 15 rumah hanya membutuhkan **3–5 draw calls**.
   - Hasilkan `rumah_eksterior_lod1.glb` (`Decimate` rasio `0.20–0.25`, tanpa rumbai jerami halus & tiang kecil dalam) untuk rumah berjarak `>= 40 m`.
4. **Konversi Eksplisit Koordinat `Z-up` (Blender) → `Y-up` (Three.js/Rapier):**
   - `GLTFLoader` otomatis memetakan mesh ke `Y-up`. Oleh karena itu, `village_layout.json` dan `rumah_colliders.json` **wajib diekspor langsung dalam koordinat Three.js `Y-up`**:
     - `position: [x_blender, z_blender, -y_blender]`
     - `rotationY: rot_z_blender`
   - Ini menjamin ke-15 instance rumah, pohon, lampu jalan, dan *collider* tangga presisi 1:1 tanpa miring 90°.
5. **Kompresi CLI (`@gltf-transform/cli`):**
   - Geometri: `meshopt` (instan di-decode CPU HP).
   - Tekstur: `KTX2` — **UASTC** untuk *Normal Map* (menjaga ketajaman ukiran kayu & serat bambu) dan **ETC1S** untuk *BaseColor / ORM* (hemat VRAM drastis di Android/iOS).

---

## 5. Sistem Pencahayaan & Transisi Siang–Malam (`DayNightSystem.ts`)

### 5.1. Siklus Waktu (`timeOfDay`: `0.0` – `24.0`)
- **Pagi (`06:00 – 09:00`):** Matahari rendah dari timur, cahaya keemasan hangat (`#ffb36b`), kabut pagi lembut.
- **Siang (`10:00 – 15:00`):** Matahari tinggi, putih hangat tropis (`#fff8eb`), langit biru cerah Sumba.
- **Sore / Senja (`16:30 – 18:30`):** Matahari condong ke barat, jingga kemerahan (`#ff6e3a`), bayangan panjang dramatis.
- **Malam (`19:00 – 05:00`):** Cahaya bulan kebiruan redup (`#4a6fa5`), `scene.environmentIntensity` turun ke `0.15–0.25`, kubah langit gelap berbintang, serta material **lentera bambu jalan (`Lentera_Jalan_Kampung`)** otomatis menaikkan `emissiveIntensity` hangat sehingga jalan melingkar kampung tampak hidup di malam hari **tanpa menambah lampu real-time**.

### 5.2. Optimasi Anti-Lag & Anti-Stutter Siang–Malam
1. **Procedural Sky + Cached PMREM IBL (Tanpa Generate PMREM per Frame):**
   - Gunakan `THREE.Sky` ringan (atau kubah gradasi langit/bintang) + 1 tekstur IBL ter-prefilter di *loading screen*, lalu interpolasi halus (`lerp`) warna `HemisphereLight`, warna `FogExp2`, dan `scene.environmentIntensity` sesuai jam.
2. **Pre-Allocated Interior `PointLight` (Nol Shader Recompile Stutter):**
   - Pasang **2 `PointLight`** (tanpa shadow: 1 untuk bara tungku ber-efek *flicker* lembut, 1 untuk bohlam gantung) secara permanen ke `scene` sejak awal (`renderer.compileAsync` saat *loading*).
   - Ketika pemain di luar di siang hari, set `intensity = 0` (jangan pernah `scene.remove()`). Ketika pemain mendekati/masuk rumah atau hari mulai malam, pindahkan `.position` kedua lampu ke koordinat tungku & bohlam rumah terdekat dan naikkan intensitasnya secara halus.
3. **Texel-Snapped Smart Shadow Update:**
   - Frustum bayangan `DirectionalLight` mengikuti pemain secara ketat (`±28 m`).
   - `dirLight.shadow.autoUpdate = false`; nyalakan `needsUpdate = true` **hanya jika** pemain bergeser `> 1,5 m` **atau** sudut matahari/bulan berubah `> 1°`, disertai *texel snapping* agar bayangan atap menara tidak bergetar.

---

## 6. Fisika, Navigasi Bertingkat & Kesiapan Misi/Multiplayer

1. **Fokus First-Person Controller (FPS) dengan Rapier `KinematicCharacterController`:**
   - Menghindari bug kamera menembus atap/dinding sempit saat menaiki **tangga beranda (`Y = 0 → 1.0 m`)**, **tangga ruang belakang (`Y = 1.0 → 2.68 m`)**, maupun **tangga loteng utama (`Y = 1.0 → 6.20 m`)**.
   - Menggunakan `enableAutostep` & `maxSlopeClimbAngle` (~75° pada collider ramp tangga khusus atau sistem *ladder climb zone* halus saat menyentuh tangga loteng curam `72,7°` agar naik/turun loteng mulus dan natural!).
2. **Dual Input + Hook `interact` Siap Pakai:**
   - **Desktop:** `WASD` jalan, `Shift` lari, `Space` lompat, `PointerLock` mouse untuk menoleh, `E` untuk aksi `interact`.
   - **Mobile (HP):** Virtual Joystick responsif di kiri + area geser kamera di kanan + tombol aksi tap ukuran `>= 48×48 px` (sesuai pedoman aksesibilitas sentuh `.agents`).
   - Raycaster interaksi jarak dekat (`<= 3,0 m`) disiapkan modular agar fitur **Misi / Pop-up Edukasi Budaya / Multiplayer** tinggal dipasang di fase lanjutan.

---

## 7. Task Breakdown & Dependency Graph

```mermaid
flowchart TD
    T0["T0: Git Branch (feature/kampung-sumba-threejs)"] --> T1["T1: Skrip Blender Bake PBR, LOD0/LOD1, Interior & JSON Y-up"]
    T1 --> T2["T2: Kompresi gltf-transform (Meshopt + KTX2 UASTC/ETC1S)"]
    T0 --> T3["T3: Scaffold Vite + TS + Engine (AgX) + Basis Transcoder"]
    T2 --> T4["T4: VillageBuilder (Per-House Frustum/LOD Instancing & Interior Streaming)"]
    T3 --> T4
    T4 --> T5["T5: DayNightSystem (Sky, Smart Shadow, Permanent PointLights & Lentera Malam)"]
    T4 --> T6["T6: PhysicsWorld (Rapier3D Proxies) & PlayerController (Jalan + Naik 2 Tangga)"]
    T5 --> T7["T7: Input Dual-Device (PC + Mobile Joystick) & HUD (Slider Waktu + Quality)"]
    T6 --> T7
    T7 --> T8["Phase X: Audit Performa, Build & Validasi Skrip .agents"]
```

### Rincian Tugas & Kriteria Verifikasi

| ID | Tugas | Agent & Skills (`.agents`) | Dependensi | INPUT → OUTPUT → VERIFY |
| :--- | :--- | :--- | :--- | :--- |
| **T0** | **Buat Git Branch Khusus** | `devops-engineer` (`clean-code`) | - | **IN:** Branch `main`<br>**OUT:** Branch `feature/kampung-sumba-threejs`<br>**VERIFY:** `git branch --show-current` = `feature/kampung-sumba-threejs`. |
| **T1** | **Skrip Blender Bake UV, Merge Material, LOD1 & JSON `Y-up`** | `game-developer` (`threejs-aaa-graphics-builder`) | T0 | **IN:** `rumah_adat_sumba_utuh.blend`<br>**OUT:** Raw GLB (`lod0`, `lod1`, `interior_hd`, `props`, `terrain`) + `village_layout.json` & `rumah_colliders.json` (`Y-up`)<br>**VERIFY:** Semua GLB & JSON terekspor bersih dari Blender 5.2 tanpa *seam* hitam atau rotasi terbalik. |
| **T2** | **Kompresi CLI `Meshopt` + `KTX2` (`UASTC`/`ETC1S`)** | `performance-optimizer` (`threejs-asset-pipeline`) | T1 | **IN:** Raw GLB dari T1<br>**OUT:** Aset teroptimasi di `public/assets/models/` + salinan `/libs/basis/`<br>**VERIFY:** `npx @gltf-transform/cli validate` lulus (0 error) & `inspect` membuktikan kompresi aktif. |
| **T3** | **Setup `kampung-sumba-3d`, `Engine.ts`, `QualityManager` & `AssetManager`** | `frontend-specialist` (`threejs-loaders`, `clean-code`) | T0 | **IN:** Vite + TS + Three.js + Rapier<br>**OUT:** Core engine (AgX, Adaptive DPR, `KTX2Loader` + `MeshoptDecoder`, `LoadingScreen`)<br>**VERIFY:** `npm install && npx tsc --noEmit` lulus 0 error. |
| **T4** | **`VillageBuilder`: Dynamic `InstancedMesh` (LOD0/LOD1) & Interior Streaming** | `game-developer` (`threejs-performance`) | T2, T3 | **IN:** Aset `.glb` + `village_layout.json`<br>**OUT:** 15 rumah instanced ber-culling + streaming interior ber-histeresis (aman 360° saat di dalam rumah)<br>**VERIFY:** Draw calls eksterior kampung `<= 70` di mode Mobile; interior muncul mulus tanpa *stutter* saat masuk rumah. |
| **T5** | **`DayNightSystem`: Siklus 24 Jam, Smart Shadow & Lentera Malam** | `game-developer` (`threejs-aaa-graphics-builder`) | T4 | **IN:** Scene & `QualityManager`<br>**OUT:** Interpolasi Pagi/Siang/Senja/Malam, *texel-snapped shadow*, 2 `PointLight` permanen, & lentera jalan menyala malam<br>**VERIFY:** Geser waktu 00:00–24:00 berjalan mulus 60 FPS tanpa kompilasi ulang shader (*zero frame spike*). |
| **T6** | **`PhysicsWorld` (Rapier) & `PlayerController` (Tangga Beranda, Dek & Loteng)** | `game-developer` (`threejs-gameplay-systems`, `game-development`) | T4 | **IN:** `rumah_colliders.json` + mesh tanah/jalan<br>**OUT:** Collider 15 rumah + pergerakan FPS + zona panjat tangga loteng (`72,7°`) & dek belakang (`2,68 m`)<br>**VERIFY:** Pemain bisa berjalan di jalan lurus/belok, masuk ke semua 15 rumah, tidak tembus meja U/dinding, dan naik mulus ke dek belakang maupun loteng. |
| **T7** | **`InputSystem` (PC + Mobile Joystick) & `HUD.ts` (Waktu, Kualitas, FPS)** | `frontend-specialist` (`threejs-game-ui-designer`, `mobile-design`) | T5, T6 | **IN:** State pemain, waktu, & kualitas<br>**OUT:** Kontrol `WASD+Mouse` & `Virtual Joystick+Touch Look` (`>= 48px`), tombol Pagi/Siang/Sore/Malam + Auto-Cycle, toggle `HD / Hemat`, & aksi `interact`<br>**VERIFY:** Responsif di layar Desktop maupun emulasi Mobile Touch DevTools tanpa memblokir kanvas. |

---

## 8. Phase X: Final Verification Checklist (Wajib Sebelum Selesai)
- [ ] **Type & Build Check:** `npx tsc --noEmit && npm run build` di `kampung-sumba-3d` sukses 0 error.
- [ ] **glTF Integrity:** Seluruh `.glb` lulus `npx @gltf-transform/cli validate`.
- [ ] **Render & Memory Audit (`renderer.info`):**
  - Desktop HD: Draw calls `<= 120`, Triangles `<= 450k`, 60 FPS stabil.
  - Mobile Mode: Draw calls `<= 70`, Triangles `<= 220k`, DPR `<= 1.5`, maks 1 interior aktif.
- [ ] **Audit Skrip `.agents`:**
  - `python .agents/skills/vulnerability-scanner/scripts/security_scan.py kampung-sumba-3d`
  - `python .agents/skills/frontend-design/scripts/ux_audit.py kampung-sumba-3d`
- [ ] **Hands-on Playtest (Siang & Malam, PC & Mobile):** Uji jalan keliling 15 rumah, transisi Pagi/Siang/Sore/Malam, nyala lentera jalan & api tungku malam hari, serta naik ke dek ruang belakang dan loteng.
