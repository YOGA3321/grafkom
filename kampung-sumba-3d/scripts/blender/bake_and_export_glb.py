"""
Bake & export GLB untuk Kampung Adat Sumba (T1).

Strategi (lihat docs/asset-pipeline.md):
- Semua material di .blend bersifat prosedural dan mesh tidak punya UV.
  Membuat atlas KTX2 per-material butuh bake Cycles + UV unwrap untuk 107 objek
  (berjam-jam, rawan gagal headless). Sebagai gantinya warna material di-bake ke
  vertex color (+ ambient occlusion + variasi noise), lalu seluruh grup memakai
  SATU material. Hasil: 1 draw call per grup, VRAM tekstur nol, tanpa decode stall.
- Kompresi geometri tetap meshopt (lihat scripts/optimize_assets.mjs).

Output:
  public/assets/models/rumah_eksterior_lod0.glb
  public/assets/models/rumah_eksterior_lod1.glb
  public/assets/models/rumah_interior_hd.glb
  public/assets/models/environment_props.glb
  public/assets/models/lanterns.glb
  public/assets/models/pohon_depan.glb
  public/assets/models/pohon_belakang.glb
  public/assets/models/terrain_kampung.glb
  public/assets/data/village_layout.json
  public/assets/data/rumah_colliders.json
"""
import bpy
import bmesh
import json
import math
import os
import sys
from mathutils import Vector

PROJECT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
OUT_MODELS = os.path.join(PROJECT, "public", "assets", "models")
OUT_DATA = os.path.join(PROJECT, "public", "assets", "data")
os.makedirs(OUT_MODELS, exist_ok=True)
os.makedirs(OUT_DATA, exist_ok=True)

# ---------------------------------------------------------------- palette
PALETTE = [
    (("jerami", "alang"), (0.50, 0.38, 0.18)),
    (("bambu", "rotan"), (0.42, 0.29, 0.13)),
    (("kayu",), (0.22, 0.13, 0.06)),
    (("jalan", "setapak"), (0.30, 0.24, 0.15)),
    (("batu", "megalit", "kapur"), (0.34, 0.32, 0.27)),
    (("tanah", "rumput", "sabana"), (0.26, 0.29, 0.11)),
    (("daun", "pohon"), (0.14, 0.24, 0.07)),
    (("kain", "tenun", "ikat"), (0.30, 0.14, 0.18)),
    (("kaca",), (0.12, 0.22, 0.15)),
    (("bara", "api", "lentera", "bohlam"), (1.0, 0.48, 0.12)),
    (("abu", "jelaga"), (0.07, 0.06, 0.05)),
    (("enamel", "putih"), (0.78, 0.77, 0.72)),
]


def srgb_to_linear(c):
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def palette_for(name):
    low = name.lower()
    for keys, col in PALETTE:
        if any(k in low for k in keys):
            return col
    return (0.5, 0.5, 0.5)


def walk_colors(node, out, depth=0):
    if node is None or depth > 8:
        return
    if node.type == "RGB":
        out.append(tuple(node.outputs[0].default_value)[:3])
    elif node.type == "VALTORGB":
        for el in node.color_ramp.elements:
            out.append(tuple(el.color)[:3])
    for inp in node.inputs:
        for link in getattr(inp, "links", []):
            walk_colors(link.from_node, out, depth + 1)


def material_base_color(mat):
    """Warna representatif: palet kuratif dulu, fallback ke node tree prosedural."""
    if mat is None:
        return (0.5, 0.5, 0.5)
    low = mat.name.lower()
    for keys, col in PALETTE:
        if any(k in low for k in keys):
            return col
    if mat.use_nodes:
        bsdf = next((n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED"), None)
        if bsdf:
            inp = bsdf.inputs.get("Base Color")
            if inp is not None:
                if not inp.is_linked:
                    return tuple(inp.default_value)[:3]
                cols = []
                walk_colors(inp.links[0].from_node, cols)
                if cols:
                    # rata-rata, sedikit digelapkan agar tidak terlalu neon
                    n = len(cols)
                    avg = tuple(sum(c[i] for c in cols) / n * 0.92 for i in range(3))
                    return avg
    return palette_for(mat.name)


# ---------------------------------------------------------------- helpers
def deselect_all():
    for o in bpy.context.selected_objects:
        o.select_set(False)


def collection_objects(names):
    objs = []
    for n in names:
        c = bpy.data.collections.get(n)
        if c is None:
            print("  ! collection tidak ada:", n)
            continue
        for o in c.all_objects:
            if o.type == "MESH" and o not in objs:
                objs.append(o)
    return objs


def duplicate_join(objs, name):
    deselect_all()
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    # apply transform supaya koordinat dunia terpakai (blend tidak disimpan)
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    bpy.ops.object.join()
    joined = bpy.context.view_layer.objects.active
    joined.name = name
    # pindahkan ke collection khusus agar tidak ikut ter-instance oleh empty rumah/pohon
    for c in list(joined.users_collection):
        c.objects.unlink(joined)
    tmp = bpy.data.collections.get("__EXPORT__")
    if tmp is None:
        tmp = bpy.data.collections.new("__EXPORT__")
        bpy.context.scene.collection.children.link(tmp)
    tmp.objects.link(joined)
    return joined


def decimate(obj, ratio):
    mod = obj.modifiers.new("DEC_LOD", "DECIMATE")
    mod.ratio = ratio
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.modifier_apply(modifier=mod.name)


def bake_vertex_colors(obj):
    """Warna material + AO ke color attribute Col (CORNER/BYTE_COLOR)."""
    mesh = obj.data
    if not mesh.loop_triangles:
        mesh.calc_loop_triangles()

    mats = [material_base_color(s.material) for s in obj.material_slots]

    # 1) base color per loop
    col = mesh.color_attributes.get("Col")
    if col is None:
        col = mesh.color_attributes.new(name="Col", type="FLOAT_COLOR", domain="CORNER")
    for poly in mesh.polygons:
        base = mats[poly.material_index] if poly.material_index < len(mats) else (0.5, 0.5, 0.5)
        for li in poly.loop_indices:
            col.data[li].color = (*base, 1.0)

    # 2) AO via cavity (operator menulis ke color attribute aktif)
    ao = mesh.color_attributes.get("AO")
    if ao is None:
        ao = mesh.color_attributes.new(name="AO", type="FLOAT_COLOR", domain="CORNER")
    for i in range(len(ao.data)):
        ao.data[i].color = (1, 1, 1, 1)
    mesh.color_attributes.active_color = ao
    mesh.color_attributes.render_color_index = mesh.color_attributes.find("AO")

    deselect_all()
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.mode_set(mode="VERTEX_PAINT")
    try:
        bpy.ops.paint.vertex_color_dirt(
            blur_strength=1.0, blur_iterations=2, clean_angle=math.pi,
            dirt_angle=0.0, dirt_only=False, normalize=True,
        )
    except Exception as exc:  # noqa: BLE001
        print("  ! vertex_color_dirt gagal:", exc)
    bpy.ops.object.mode_set(mode="OBJECT")

    # 3) kalikan Col * AO + variasi noise halus (per-vertex, deterministik)
    from mathutils import noise as mnoise
    cache = {}
    for i in range(len(col.data)):
        c = col.data[i].color
        a = ao.data[i].color[0] if ao.data and i < len(ao.data) else 1.0
        vi = mesh.loops[i].vertex_index if i < len(mesh.loops) else 0
        f = cache.get(vi)
        if f is None:
            p = mesh.vertices[vi].co
            n = mnoise.noise(p * 2.3) * 0.5 + mnoise.noise(p * 7.1) * 0.25
            grad = 0.88 + 0.12 * min(1.0, max(0.0, p.z / 3.0))
            f = (0.86 + 0.22 * (n * 0.5 + 0.5)) * grad
            cache[vi] = f
        shade = (0.60 + 0.40 * a) * f
        col.data[i].color = (c[0] * shade, c[1] * shade, c[2] * shade, 1.0)

    mesh.color_attributes.remove(ao)
    mesh.color_attributes.active_color = col
    mesh.color_attributes.render_color_index = mesh.color_attributes.find("Col")

    # 4) satu material vertex-color
    mat = bpy.data.materials.get("VCOL_Baked")
    if mat is None:
        mat = bpy.data.materials.new("VCOL_Baked")
        mat.use_nodes = True
        nt = mat.node_tree
        bsdf = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")
        attr = nt.nodes.new("ShaderNodeVertexColor")
        attr.layer_name = "Col"
        attr.location = (-320, 200)
        nt.links.new(attr.outputs["Color"], bsdf.inputs["Base Color"])
        bsdf.inputs["Roughness"].default_value = 0.86
        bsdf.inputs["Metallic"].default_value = 0.0
    obj.data.materials.clear()
    obj.data.materials.append(mat)


def export_glb(obj, filename):
    deselect_all()
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    path = os.path.join(OUT_MODELS, filename)
    bpy.ops.export_scene.gltf(
        filepath=path,
        export_format="GLB",
        use_selection=True,
        export_apply=True,
        export_yup=True,
        export_texcoords=False,
        export_normals=True,
        export_materials="EXPORT",
        export_vertex_color="ACTIVE",
        export_all_vertex_colors=False,
        export_animations=False,
        export_cameras=False,
        export_lights=False,
        export_skins=False,
    )
    size = os.path.getsize(path)
    print(f"  -> {filename}  {size/1024:.0f} KB  tris={sum(len(p.vertices)-2 for p in obj.data.polygons)}")


def world_bbox(objs):
    mins = Vector((1e9, 1e9, 1e9))
    maxs = Vector((-1e9, -1e9, -1e9))
    for o in objs:
        for corner in o.bound_box:
            w = o.matrix_world @ Vector(corner)
            for i in range(3):
                mins[i] = min(mins[i], w[i])
                maxs[i] = max(maxs[i], w[i])
    return mins, maxs


# ---------------------------------------------------------------- build
print("=== T1: export geometri ===")
deselect_all()

# Empty yang meng-instance collection akan menduplikasi mesh hasil export,
# jadi disembunyikan dari view layer selama proses export.
for o in bpy.context.scene.objects:
    if o.type == "EMPTY" and o.instance_type == "COLLECTION":
        o.hide_viewport = True

KEY_PARTS = {
    "Lantai_Bambu": "floor",
    "Panggung_Tiang_Kolong": "stilts",
    "Panggung_Tangga_Bangku": "front_stairs",
    "Dinding_Bambu_Tegak": "walls",
    "Dinding_Rangka_Kayu": "wall_frame",
    "Loteng_Lantai_Bambu": "loft_floor",
    "Tangga_Loteng_Rangka": "loft_ladder",
    "Tangga_Loteng_Anak": "loft_steps",
    "Ruang_Belakang_Loteng_X": "back_deck",
    "Tangga_Belakang_Rangka": "back_stairs",
    "Tangga_Belakang_Anak": "back_steps",
    "Atap_Kulit_Jerami": "roof",
}

# Collider harus diukur SEBELUM objek di-join (nama objek hilang setelah join).
collider_parts = {}
for obj_name, key in KEY_PARTS.items():
    o = bpy.data.objects.get(obj_name)
    if o is None or o.type != "MESH":
        print("  ! collider part hilang:", obj_name)
        continue
    mn, mx = world_bbox([o])
    collider_parts[key] = {
        "min": [round(v, 3) for v in mn],
        "max": [round(v, 3) for v in mx],
    }

groups = {
    "rumah_eksterior_lod0": ["01_Atap_Jerami", "02_Rangka_Atap_Bambu", "04_Dinding_Bambu", "05_Lantai_Panggung"],
    "rumah_interior_hd": ["03_Pilar_Leli_Loteng", "06_Meja_Bambu_L", "07_Perabot", "08_Bilik_Tidur", "09_Tungku_Tradisional", "Ruang_Belakang_Atas"],
    "environment_props": ["14_Detail_Kampung"],
    "pohon_depan": ["10_Pohon_Depan"],
    "pohon_belakang": ["11_Pohon_Belakang"],
    "terrain_kampung": ["12_Tanah"],
    "jalan_kampung": ["13_Jalan_Kampung"],
}

# Lantern dipisah supaya bisa emissive malam
lantern_col = bpy.data.collections.get("14_Detail_Kampung")
lantern_objs = []
if lantern_col:
    for o in lantern_col.all_objects:
        if o.type == "MESH" and "lentera" in o.name.lower():
            lantern_objs.append(o)

for name, colls in groups.items():
    objs = collection_objects(colls)
    if name == "environment_props":
        objs = [o for o in objs if o not in lantern_objs]
    if not objs:
        print("  ! kosong:", name)
        continue
    print(f"[{name}] objek={len(objs)}")
    joined = duplicate_join(objs, name)
    if name == "jalan_kampung":
        # angkat jalan 8 cm di atas terrain agar tidak z-fighting / terkubur
        for v in joined.data.vertices:
            v.co.z += 0.08
    lod1 = None
    if name == "rumah_eksterior_lod0":
        decimate(joined, 0.42)
        # copy SEBELUM bake: bake kedua akan kehilangan slot material asli
        lod1 = joined.copy()
        lod1.data = joined.data.copy()
        bpy.data.collections["__EXPORT__"].objects.link(lod1)
    bake_vertex_colors(joined)
    export_glb(joined, f"{name}.glb")
    if lod1 is not None:
        decimate(lod1, 0.33)
        bake_vertex_colors(lod1)
        export_glb(lod1, "rumah_eksterior_lod1.glb")
        bpy.data.objects.remove(lod1, do_unlink=True)
    bpy.data.objects.remove(joined, do_unlink=True)

# Lantern: material emissive, tanpa vertex color
if lantern_objs:
    print(f"[lanterns] objek={len(lantern_objs)}")
    joined = duplicate_join(lantern_objs, "lanterns")
    mat = bpy.data.materials.get("Lentera_Emissive")
    if mat is None:
        mat = bpy.data.materials.new("Lentera_Emissive")
        mat.use_nodes = True
        bsdf = next(n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
        bsdf.inputs["Base Color"].default_value = (0.25, 0.16, 0.06, 1)
        bsdf.inputs["Roughness"].default_value = 0.7
        bsdf.inputs["Emission Color"].default_value = (1.0, 0.62, 0.25, 1)
        bsdf.inputs["Emission Strength"].default_value = 1.0
    joined.data.materials.clear()
    joined.data.materials.append(mat)
    export_glb(joined, "lanterns.glb")
    bpy.data.objects.remove(joined, do_unlink=True)

# ---------------------------------------------------------------- layout json
print("=== layout json ===")
houses = [{"id": 1, "name": "Rumah_01", "pos": [0.0, 0.0, 0.0], "rotY": 0.0}]
trees = []
lantern_anchor = []
for o in bpy.context.scene.objects:
    if o.type != "EMPTY" or o.instance_type != "COLLECTION" or o.instance_collection is None:
        continue
    coll = o.instance_collection.name
    loc = o.matrix_world.translation
    rot = o.matrix_world.to_euler().z
    if "Rumah" in o.name:
        houses.append({
            "id": int(o.name.split("_")[-1]),
            "name": o.name,
            "pos": [round(loc.x, 3), round(loc.z, 3), round(-loc.y, 3)],
            "rotY": round(rot, 4),
        })
    elif o.name.startswith("Pohon_Kampung"):
        trees.append({
            "name": o.name,
            "type": "depan" if coll.startswith("10") else "belakang",
            "pos": [round(loc.x, 3), round(loc.z, 3), round(-loc.y, 3)],
            "rotY": round(rot, 4),
            "scale": round(o.matrix_world.to_scale().x, 3),
        })

houses.sort(key=lambda h: h["id"])
layout = {
    "coordinateSystem": "three.js Y-up (dikonversi dari Blender Z-up: x, z, -y)",
    "houses": houses,
    "trees": trees,
    "spawn": {"pos": [0.0, 0.0, 34.0], "lookAt": [0.0, 3.0, 0.0]},
}
with open(os.path.join(OUT_DATA, "village_layout.json"), "w", encoding="utf-8") as f:
    json.dump(layout, f, indent=2)
print(f"  houses={len(houses)} trees={len(trees)}")

# ---------------------------------------------------------------- colliders
print("=== colliders json ===")
colliders = {
    "note": "Bounding box lokal rumah (Blender Z-up) dari objek kunci; dikonversi ke Y-up oleh PhysicsWorld.",
    "parts": collider_parts,
}
with open(os.path.join(OUT_DATA, "rumah_colliders.json"), "w", encoding="utf-8") as f:
    json.dump(colliders, f, indent=2)
print("  parts:", list(collider_parts.keys()))

print("=== SELESAI ===")
