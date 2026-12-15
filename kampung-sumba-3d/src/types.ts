export interface HousePlacement {
  id: number;
  name: string;
  pos: [number, number, number];
  rotY: number;
}

export interface TreePlacement {
  name: string;
  type: "depan" | "belakang";
  pos: [number, number, number];
  rotY: number;
  scale: number;
}

export interface VillageLayout {
  coordinateSystem: string;
  houses: HousePlacement[];
  trees: TreePlacement[];
  spawn: { pos: [number, number, number]; lookAt: [number, number, number] };
}

export interface BoxDef {
  min: [number, number, number];
  max: [number, number, number];
}

export interface CollidersFile {
  note: string;
  parts: Record<string, BoxDef>;
}

/** Collider silinder dekoratif (batang pohon) dalam ruang dunia. */
export interface CylinderCollider {
  x: number;
  y: number;
  z: number;
  radius: number;
  height: number;
}

export interface AssetBundle {
  gltfs: Map<string, import("three/examples/jsm/loaders/GLTFLoader.js").GLTF>;
  layout: VillageLayout;
  colliders: CollidersFile;
}
