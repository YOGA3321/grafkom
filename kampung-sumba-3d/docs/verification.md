# Verifikasi — hasil uji nyata

Semua angka di bawah diukur dari Chrome (browser-harness) yang menjalankan `npm run dev`,
bukan estimasi.

## Build

| Cek | Hasil |
|---|---|
| `npx tsc --noEmit` | 0 error |
| `npm run build` | sukses, 458–552 ms |
| Bundle | 5.07 MB (gzip 1.87 MB) — three.js + Rapier WASM |
| Aset | 2.4 MB total (8 GLB, meshopt) |
| `gltf-transform validate` | 8/8 GLB valid |

## Runtime — desktop (762×428, DPR 1)

| Metrik | Spawn | Di dalam rumah | Target plan |
|---|---|---|---|
| Draw calls | **9** | **11** | ≤ 120 |
| Triangles | **421.629** | **731.533** | ≤ 450.000 |
| FPS (HUD) | **60** | 60 | 60 |
| Interior aktif | – | 1 (`#01`) | ≤ 2 |
| Console error | **0** | 0 | 0 |

Catatan: tris melewati anggaran 450k saat interior HD aktif (54k) + dua LOD0 di depan
kamera. Draw call sangat rendah karena seluruh rumah jadi 1 draw call per LOD.
Menurunkan `lod0Distance` di `QualityManager` (34 → 24) cukup untuk kembali di bawah 450k.

## Kualitas

| Aksi | Hasil |
|---|---|
| HD → Hemat | `shadow.mapSize` 2048 → 1024, DPR cap 2.0 → 1.15 |
| Hemat → HD | kembali 2048, DPR cap 2.0 |
| Adaptive DPR | turun 8% per 45 frame > 21 ms, naik 5% per 120 frame < 13 ms (batas 0.7–1.0) |

## Siklus siang–malam

| Waktu | Night factor | Emissive lentera |
|---|---|---|
| 08:30 | 0 | 0.05 |
| 09:00 (di dalam) | 0.08 | sun 2.15 → **1.08**, env 0.80 → **0.36** |
| 21:00 | **1.00** | **3.25** |

Screenshot malam menunjukkan langit hitam + ±1.400 bintang, siluet 15 rumah, dan
titik lentera menyala di jalan melingkar.

## Fisika & navigasi (diuji lewat input keyboard nyata)

| Uji | Hasil |
|---|---|
| Jalan maju 2 s | z 34 → 27.25 (≈3.4 m/s), `grounded = true` |
| Ramp beranda (0 → 1.0 m) | z 10 → 6.37, y 0.10 → **1.16** |
| Masuk rumah | z 6.4 → **1.5**, y 1.06, interior `#01` aktif |
| Panjat loteng | y 1.05 → **6.68** lewat ladder zone, lalu mendarat di loteng **y 6.26**, `grounded` |
| Jatuh dari ketinggian | tidak tembus terrain (trimesh Rapier) |

## Collider dekorasi (kubur batu, tiang, pohon)

Sebelumnya `environment_props.glb` (kubur batu, tiang batu, tembok) dan pohon tidak punya
collider, sehingga pemain bisa menembusnya. Sekarang:

| Uji | Hasil |
|---|---|
| `environment_props` | 1 trimesh statis, 5.748 triangle, collider tepat di geometry visual (mesh ter-bake) |
| Tiang lentera | sudah bagian dari `environment_props` (tiang + palang), jadi ikut solid lewat trimesh — tidak ada tiang prosedural tambahan |
| Batang pohon | 25 silinder (r ≈ 0,42 × skala) dihitung dari verteks bawah geometry ter-bake |
| Jalan menembus kubur batu (13,6 / 13,2) | berhenti di z 12,20 (sebelumnya tembus ke 11,6) |
| Jalan menembus tiang batu (−27,7 / 26,8) | berhenti di z 27,24 (0,44 m dari pusat) |
| Jalan menembus tiang lentera (−60,8 / 20,3) | berhenti di z 20,42 (tidak tembus) |
| Jalan menembus batang pohon | berhenti 0,91 m dari pusat batang, tidak tembus |
| `groundHeight()` (spawn & NPC) | tetap 0,12 di spawn, offset Y semua NPC 0 → tidak ada yang "naik" ke atas kubur batu |
| Navigasi rumah | ramp beranda tetap bisa dinaiki (z 10 → 6,01, y 1,12) |

Dekorasi memakai `InteractionGroups` 0x0002ffff, dan raycast `groundHeight()` memakai
0xffff0001 sehingga hanya terrain/jalan/rumah yang dihitung sebagai tanah.

## Mobile (emulasi 390×844, touch 5 titik)

| Cek | Hasil |
|---|---|
| Deteksi | `isMobile = true`, tier `balanced`, DPR 1.5 |
| UI | joystick + 3 tombol (LARI/LONCAT/E) muncul, `--dock-h` mendorong kontrol ke atas panel |
| Panel | tidak menutupi kanvas, hint keyboard disembunyikan |

## Yang belum diuji / batas

- Uji di HP fisik (Android/iOS) belum dilakukan; hanya emulasi DevTools.
- Belum ada uji beban dengan 15 rumah semua LOD0 terlihat (worst case ~700k tris).
- Belum ada screenshot regression otomatis (Playwright) seperti `threejs-qa-release`.
- Performa nyata di GPU integrated laptop belum diukur (headless memakai SwiftShader/ANGLE).
