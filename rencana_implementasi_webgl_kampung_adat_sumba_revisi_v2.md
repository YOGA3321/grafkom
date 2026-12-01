# Rencana Implementasi WebGL 3D — Eksplorasi Kampung Adat Sumba (Uma Mbatangu)
**Versi:** 2.0 (Revisi Optimasi Mobile, Render Parsial, & Siklus Siang–Malam)  
**Target Platform:** Web Browser (Desktop HD 60 FPS & Mobile Mid-Range 30–60 FPS)  
**Tech Stack:** Vite + TypeScript + Three.js + Rapier3D (WASM) + KTX2 (Basis Universal) + Meshopt

---

## 1. Arsitektur Render Parsial ("Kamera Parsial")

Untuk menjawab kebutuhan **render parsial agar tidak lag di awal**, **JANGAN** memuat kerangka (*geometry*) dulu lalu memuat tekstur saat kamera menoleh ke objek. Cara tersebut justru memicu *stutter* (patah-patah saat upload tekstur ke GPU) dan efek *pop-in* (objek terlihat abu-abu sesaat sebelum teksturnya muncul).

Sebagai gantinya, kita menerapkan **4 Lapisan Render Parsial Standar Industri**:
1. **GPU Frustum Culling (Otomatis):** Three.js hanya merender objek yang masuk dalam sudut pandang kamera (`frustumCulled = true`). Objek di belakang kamera otomatis dilewati GPU.
2. **Pre-load Aset Ringan di Awal (Eksterior + Lingkungan):** Karena menggunakan kompresi **Meshopt + KTX2**, total ukuran eksterior dan tekstur sangat kecil (hanya beberapa MB). Semua eksterior dimuat di *loading screen* awal agar saat pemain menoleh 360°, tidak ada *lag* sama sekali.
3. **Distance-Based LOD (Level of Detail) untuk Eksterior:**
   - **LOD0 (Jarak `< 40 m`):** Model eksterior HD (`12k–16k` tris) dengan detail ukiran dan tekstur penuh.
   - **LOD1 (Jarak `>= 40 m`):** Model siluet ringan (`2k–4k` tris) untuk rumah-rumah yang jauh.
4. **Proximity + Frustum Streaming untuk Interior HD:**
   - Aset `rumah_interior_hd.glb` (~60k tris) **tidak diaktifkan di awal**.
   - Interior baru diaktifkan/ditampilkan secara parsial **hanya jika** jarak pemain ke rumah `< 14 m` **dan** rumah berada di depan arah pandang kamera.
   - **Batas Maksimal:** Maksimal **1 interior aktif** di Mobile (dan maksimal 2 di Desktop).

---

## 2. Anggaran Performa (Render Budgets)

| Metrik | Target Desktop (HD) | Target Mobile (Mid-Range) | Strategi Pencapaian |
| :--- | :--- | :--- | :--- |
| **FPS** | 60 FPS | 30–60 FPS | Adaptive DPR (`max 1.5` di HP, `max 2.0` di PC) |
| **Triangles / Frame** | `<= 450.000` | `<= 220.000` | Eksterior LOD0/LOD1 + Maks 1 Interior aktif di HP |
| **Draw Calls** | `<= 120` | `<= 70` | `InstancedMesh` untuk 15 rumah & vegetasi |
| **VRAM Tekstur** | `<= 350 MB` | `<= 180 MB` | Kompresi KTX2 (UASTC untuk Normal, ETC1S untuk Albedo) |
| **Physics Step** | `< 1 ms` | `< 1.5 ms` | Rapier3D dengan ~30 Compound Proxy Colliders (JSON) |

---

## 3. Struktur Folder Proyek

```text
kampung-sumba-3d/
├── public/
│   ├── assets/
│   │   ├── models/
│   │   │   ├── rumah_eksterior_lod0.glb   # Meshopt + KTX2 (12k-16k tris, merge by material)
│   │   │   ├── rumah_eksterior_lod1.glb   # Meshopt + KTX2 (2k-4k tris, siluet jauh)
│   │   │   ├── rumah_interior_hd.glb      # Meshopt + KTX2 (loaded on-demand / streaming)
│   │   │   ├── environment_props.glb      # Kubur batu, pohon, pagar (instanced)
│   │   │   └── terrain_kampung.glb        # Medan tanah kampung
│   │   ├── env/
│   │   │   ├── sky_day.hdr                # IBL PMREM Siang (resolusi 256x128 cukup)
│   │   │   └── sky_night.hdr              # IBL PMREM Malam
│   │   └── data/
│   │       ├── village_layout.json        # Koordinat & rotasi 15 rumah + props
│   │       └── rumah_colliders.json       # Proxy colliders (box/ramp) untuk Rapier
│   └── libs/
│       └── basis/                         # WAJIB untuk KTX2Loader offline/Vite build
│           ├── basis_transcoder.js
│           └── basis_transcoder.wasm
├── scripts/
│   └── blender/
│       └── bake_and_export_glb.py         # Skrip otomatisasi baking & ekspor Blender
└── src/
    ├── core/
    │   ├── Engine.ts                      # Renderer (AgX), Scene, Camera, Resize, Adaptive DPR
    │   ├── AssetManager.ts                # GLTFLoader + Meshopt + KTX2Loader
    │   └── DayNightSystem.ts              # Siklus Siang-Malam + Pencahayaan Dinamis
    ├── world/
    │   ├── VillageBuilder.ts              # InstancedMesh (LOD0/LOD1) & Frustum/Proximity Streaming
    │   └── PhysicsWorld.ts                # Rapier3D WASM & Proxy Colliders
    ├── player/
    │   ├── InputSystem.ts                 # Keyboard/Mouse + Virtual Joystick + Aksi 'interact'
    │   └── PlayerController.ts            # First-Person Controller (tangga & lantai bertingkat)
    └── ui/
        └── HUD.ts                         # Loading screen, Kontrol waktu (Siang/Malam), FPS/Quality
```

---

## 4. Pipeline Aset & Optimasi Blender (Task T1)

Sebelum masuk ke Three.js, skrip `bake_and_export_glb.py` harus memenuhi syarat teknis berikut:
1. **UV Unwrap Aman:** Pastikan setiap objek dengan material prosedural (`Wave`, `Noise`, `Bump`) memiliki UV Map non-overlapping (`Smart UV Project`, *island margin* `>= 0.005`) sebelum di-bake.
2. **Bake Margin:** Set *Bake Margin* minimal `8–16 px` agar tidak muncul garis hitam (*seam bleeding*) saat tekstur di-mipmap dan dikompresi ke KTX2.
3. **Merge by Material (Syarat `InstancedMesh`):**
   - `THREE.InstancedMesh` hanya mendukung **1 Geometry & 1 Material** per instanced mesh.
   - Gabungkan seluruh mesh di `rumah_eksterior_lod0.glb` berdasarkan materialnya (misal: hanya 3–4 mesh: `atap_jerami`, `kayu_bambu`, `batu_fondasi`).
   - Hasil: 15 rumah eksterior hanya memakan **3–4 draw calls** total!
4. **Kompresi CLI (`gltf-transform`):**
   - Geometry: `meshopt` (lebih cepat di-decode di CPU HP dibanding Draco).
   - Texture: `KTX2` — gunakan **UASTC** untuk *Normal Map* (menjaga detail ukiran tetap HD) dan **ETC1S** untuk *BaseColor/Roughness* (ukuran file super kecil).

---

## 5. Sistem Pencahayaan & Transisi Siang–Malam (`DayNightSystem.ts`)

Untuk memenuhi kebutuhan realistis dari dosen tanpa membunuh performa HP:

### 5.1. Parameter Siklus Waktu (`timeOfDay`: `0.0` – `24.0`)
- **Pagi (`06:00 – 09:00`):** Matahari rendah dari timur, cahaya keemasan hangat (`#ffb36b`), kabut tipis cerah.
- **Siang (`10:00 – 15:00`):** Matahari tinggi, cahaya putih netral (`#fff8eb`), intensitas penuh, langit biru tropis Sumba.
- **Sore / Senja (`16:30 – 18:30`):** Matahari turun ke barat, cahaya jingga kemerahan (`#ff6e3a`), bayangan memanjang.
- **Malam (`19:00 – 05:00`):** Cahaya bulan kebiruan redup (`#4a6fa5`), `scene.environmentIntensity` diturunkan ke `0.15–0.25`, langit gelap berbintang.

### 5.2. Trik Anti-Lag untuk Siang–Malam di WebGL
1. **Jangan Generate PMREM Setiap Frame:** Siapkan 2 *environment map* ringan (`sky_day.hdr` dan `sky_night.hdr`) saat *loading*, atau cukup atur `scene.environmentIntensity` dan warna `HemisphereLight` secara halus (lerp) sesuai `timeOfDay`.
2. **Anti Shader-Stutter untuk Lampu Interior (Tungku & Bohlam):**
   - **WAJIB:** Pasang **2 `PointLight`** (tanpa shadow) secara permanen ke `scene` sejak inisialisasi awal agar shader WebGL selesai dikompilasi di *loading screen*.
   - Saat siang hari atau pemain di luar rumah, cukup set `light.intensity = 0` (jangan di-`remove` dari scene).
   - Saat sore/malam atau pemain masuk rumah, pindahkan koordinat `light.position.set(...)` ke tungku api / lampu rumah terdekat dan naikkan intensitasnya secara halus (dengan sedikit efek kedip lembut untuk api tungku).
3. **Optimasi Shadow Map HD (Anti-Pixelated & Anti-Lag):**
   - Gunakan frustum bayangan ketat (`±28 m`) yang mengikuti posisi pemain.
   - Set `dirLight.shadow.autoUpdate = false`.
   - Set `dirLight.shadow.needsUpdate = true` **hanya jika** pemain berpindah `> 1,5 meter` **ATAU** sudut matahari berubah `> 1 derajat` (saat transisi siang-malam berjalan).
   - Terapkan *texel snapping* pada posisi target bayangan agar pinggiran bayangan tidak berkedip saat berjalan.

### 5.3. Kontrol Waktu di UI (`HUD.ts`)
- Sediakan opsi **Auto-Cycle** (misal: 1 hari penuh = 4–5 menit waktu nyata) **dan** **Slider / Tombol Cepat** (Pagi, Siang, Sore, Malam) agar dosen bisa langsung menguji transisi siang–malam saat demo tanpa menunggu lama.

---

## 6. Kontrol Pemain & Kesiapan Tahap Berikutnya (Misi & Multiplayer)

- **Fokus First-Person (FPS) Terlebih Dahulu:** Menghindari bug kamera menembus dinding (*camera clipping*) saat menaiki tangga sempit menuju dek (`Z = 2.68 m`) dan loteng (`Z = 6.20 m`).
- **Aksi `interact` Siap Pakai:** `InputSystem.ts` langsung menyertakan aksi `interact` (tombol `E` di PC / tombol tap di HP) beserta *raycaster* jarak dekat (`<= 3 m`), sehingga modul **Misi / Edukasi Budaya** di fase berikutnya tinggal disambungkan tanpa *refactor*.

---

## 7. Urutan Pengerjaan (Roadmap)

1. **T1 — Pipeline Aset Blender:** Skrip bake UV, merge by material, ekspor `LOD0`, `LOD1`, `Interior HD`, kompresi `Meshopt + KTX2`, dan ekspor JSON `rumah_colliders.json`.
2. **T2 — Core Engine & AssetManager:** Setup Vite + Three.js (AgX Tone Mapping) + `KTX2Loader` (dengan `/libs/basis/`) + `MeshoptDecoder`.
3. **T3 — VillageBuilder (Render Parsial):** Implementasi `InstancedMesh` untuk 15 rumah (LOD0/LOD1) + Proximity/Frustum Streaming untuk Interior HD.
4. **T4 — DayNightSystem:** Siklus matahari/bulan, interpolasi warna langit & fog, optimasi shadow update, dan 2 `PointLight` permanen untuk tungku/lampu malam.
5. **T5 — Physics & First-Person Controller:** Integrasi Rapier3D WASM, proxy colliders, navigasi tangga/dek, dan input PC + Mobile Joystick.
6. **T6 — HUD & Profiling:** Loading screen, slider waktu Siang–Malam, tombol kualitas grafis (HD / Hemat), serta uji FPS di HP.