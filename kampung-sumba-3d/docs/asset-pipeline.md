# Pipeline Aset — Blender → GLB → Three.js

## Keputusan: vertex color, bukan atlas KTX2

Plan v2.1 meminta bake PBR + UV atlas + KTX2 (UASTC/ETC1S). Setelah diperiksa,
`rumah_adat_sumba_utuh.blend` memakai **37 material prosedural tanpa UV sama sekali**
(`wave`, `noise`, `random per island`, `bump`). Jalur plan akan menuntut UV unwrap
otomatis + bake Cycles untuk 107 objek — berjam-jam, rawan gagal di mode headless,
dan menghasilkan banyak atlas yang justru menaikkan draw call.

Alternatif yang dipakai: **bake warna material + AO + noise ke vertex color**, satu
material per grup. Konsekuensinya:

| | Atlas KTX2 (plan) | Vertex color (implementasi) |
|---|---|---|
| Draw call rumah | 3–5 per LOD | **1 per LOD** (instanced) |
| VRAM tekstur | 150–300 MB | **0 MB** |
| Waktu muat | decode KTX2 + upload | tidak ada decode |
| Detail permukaan | grain bambu, jerami halus | hanya geometri + variasi vertex |
| Waktu build aset | jam | ~20 detik |

Semua persyaratan performa lain tetap dipenuhi: LOD, frustum per-instance,
interior streaming, dan kompresi meshopt.

## Langkah

1. **Blender 5.2 headless**
   ```bash
   blender -b ../rumah_adat_sumba/rumah_adat_sumba_utuh.blend \
     --python scripts/blender/bake_and_export_glb.py
   ```
   Skrip:
   - join objek per grup (rumah eksterior, interior, props, pohon, terrain+jalan, lentera)
   - apply transform (konversi Z-up → Y-up ditangani exporter glTF)
   - decimate LOD0 0.42 dan LOD1 0.33 dari LOD0
   - bake warna material (palet kuratif per nama material) × AO cavity × noise per-vertex
     ke `FLOAT_COLOR` `Col`, lalu ganti seluruh material dengan `VCOL_Baked`
   - tulis `village_layout.json` (posisi 15 rumah + 25 pohon, koordinat Y-up:
     `[x, z, -y]`, `rotationY = rot_z`) dan `rumah_colliders.json` (bbox objek kunci
     untuk collider: lantai, dinding, tangga, dek, loteng)

2. **Kompresi + validasi**
   ```bash
   node scripts/optimize_assets.mjs
   ```
   `gltf-transform optimize --compress meshopt` untuk tiap GLB, lalu `validate`.

## Catatan teknis penting

- **Jangan bake dua kali pada mesh yang sama.** `bake_vertex_colors` mengganti semua
  slot material dengan `VCOL_Baked`; bake kedua akan membaca warna abu-abu fallback.
  LOD1 harus dicopy **sebelum** LOD0 di-bake.
- **`KHR_mesh_quantization`** membuat posisi tersimpan int16 ternormalisasi dengan
  skala di node. `InstancedMesh` hanya memakai geometry, jadi `VillageBuilder.bakedGeometry()`
  mengonversi atribut ke float dan meng-apply `matrixWorld` sebelum instancing.
- **`drawRange.count = null`** muncul pada sebagian mesh hasil `gltf-transform optimize`;
  renderer akan menggambar 0 triangle. `fixDrawRange()` menormalkannya ke seluruh index.
- **Collider tangga:** anak tangga sempit (run < 0.18 m) tidak bisa di-autostep Rapier.
  Dipakai ramp miring 42–50° (`addRamp`) dengan `minSlopeSlideAngle` 62°.

## Angka

| Aset | Tris | GLB mentah | Setelah meshopt |
|---|---|---|---|
| rumah_eksterior_lod0 | 46.898 | 5.7 MB | 1.10 MB |
| rumah_eksterior_lod1 | 10.565 | 3.7 MB | 0.73 MB |
| rumah_interior_hd | 54.768 | 1.9 MB | 0.35 MB |
| environment_props | 5.748 | 389 KB | 55 KB |
| pohon_depan / belakang | 2.628 | 60 KB | 17 KB |
| terrain_kampung | 27.632 | 933 KB | 118 KB |
| lanterns | 1.960 | 111 KB | 22 KB |
