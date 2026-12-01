import * as THREE from "three";
import { GLTFLoader, type GLTF } from "three/examples/jsm/loaders/GLTFLoader.js";
import { KTX2Loader } from "three/examples/jsm/loaders/KTX2Loader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import type { AssetBundle, CollidersFile, VillageLayout } from "../types";

const MODELS = [
  "rumah_eksterior_lod0",
  "rumah_eksterior_lod1",
  "rumah_interior_hd",
  "environment_props",
  "lanterns",
  "pohon_depan",
  "pohon_belakang",
  "terrain_kampung",
  "jalan_kampung",
] as const;

export type ModelKey = (typeof MODELS)[number];

/** Memuat GLB (meshopt) + JSON layout dengan progres gabungan. */
export class AssetManager {
  private readonly loader: GLTFLoader;

  constructor(renderer: THREE.WebGLRenderer) {
    const ktx2 = new KTX2Loader()
      .setTranscoderPath(`${import.meta.env.BASE_URL}libs/basis/`)
      .detectSupport(renderer);

    this.loader = new GLTFLoader();
    this.loader.setKTX2Loader(ktx2);
    this.loader.setMeshoptDecoder(MeshoptDecoder);
  }

  async loadAll(onProgress: (ratio: number, label: string) => void): Promise<AssetBundle> {
    const base = import.meta.env.BASE_URL;
    const total = MODELS.length + 2;
    let done = 0;
    const tick = (label: string): void => {
      done += 1;
      onProgress(Math.min(1, done / total), label);
    };

    const gltfPromise = Promise.all(
      MODELS.map(
        (name) =>
          new Promise<[ModelKey, GLTF]>((resolve, reject) => {
            this.loader.load(
              `${base}assets/models/${name}.glb`,
              (gltf) => {
                tick(name);
                resolve([name, gltf]);
              },
              undefined,
              (err) => reject(new Error(`Gagal memuat ${name}.glb: ${String(err)}`)),
            );
          }),
      ),
    );

    const layoutPromise = fetch(`${base}assets/data/village_layout.json`).then(async (r) => {
      if (!r.ok) throw new Error(`village_layout.json: HTTP ${r.status}`);
      tick("layout");
      return (await r.json()) as VillageLayout;
    });

    const collidersPromise = fetch(`${base}assets/data/rumah_colliders.json`).then(async (r) => {
      if (!r.ok) throw new Error(`rumah_colliders.json: HTTP ${r.status}`);
      tick("colliders");
      return (await r.json()) as CollidersFile;
    });

    const [pairs, layout, colliders] = await Promise.all([gltfPromise, layoutPromise, collidersPromise]);
    const gltfs = new Map<ModelKey, GLTF>(pairs);

    const missing = MODELS.filter((m) => !gltfs.has(m));
    if (missing.length) throw new Error(`Aset tidak lengkap: ${missing.join(", ")}`);

    return { gltfs, layout, colliders };
  }
}
