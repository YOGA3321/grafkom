import * as THREE from "three";
import type { QualityManager } from "../core/QualityManager";
import type { HousePlacement } from "../types";

interface Keyframe {
  t: number;
  top: string;
  horizon: string;
  sun: string;
  sunI: number;
  hemiSky: string;
  hemiGround: string;
  hemiI: number;
  fog: string;
  fogD: number;
  env: number;
  ambient: string;
}

const KEYS: Keyframe[] = [
  { t: 0, top: "#070d1c", horizon: "#101a30", sun: "#5b7bb5", sunI: 0.18, hemiSky: "#1b2a45", hemiGround: "#0a0906", hemiI: 0.3, fog: "#0a1020", fogD: 0.0072, env: 0.18, ambient: "#0d1526" },
  { t: 5, top: "#0e1730", horizon: "#26324e", sun: "#7c88b5", sunI: 0.22, hemiSky: "#2a3a55", hemiGround: "#0d0b08", hemiI: 0.34, fog: "#141c2c", fogD: 0.0062, env: 0.24, ambient: "#131c2e" },
  { t: 6.4, top: "#3b4a6b", horizon: "#ffb36b", sun: "#ffc89a", sunI: 1.1, hemiSky: "#8a7c86", hemiGround: "#3a2a1c", hemiI: 0.5, fog: "#d9b28a", fogD: 0.0052, env: 0.55, ambient: "#4a3a34" },
  { t: 9, top: "#7aa6d6", horizon: "#ffd9a8", sun: "#ffeeda", sunI: 2.15, hemiSky: "#b9d4ef", hemiGround: "#5a4a34", hemiI: 0.62, fog: "#d7c3a1", fogD: 0.0036, env: 0.8, ambient: "#6b5a44" },
  { t: 12, top: "#5f96d6", horizon: "#cfe6ff", sun: "#fff8eb", sunI: 2.5, hemiSky: "#cfe4ff", hemiGround: "#6b5a40", hemiI: 0.68, fog: "#cbb896", fogD: 0.0032, env: 0.85, ambient: "#73604a" },
  { t: 15.5, top: "#6a94c8", horizon: "#ffe2b8", sun: "#ffd9a0", sunI: 2.2, hemiSky: "#c6d9ee", hemiGround: "#6a5238", hemiI: 0.64, fog: "#cdb694", fogD: 0.0034, env: 0.92, ambient: "#6d5942" },
  { t: 17.6, top: "#3c4a72", horizon: "#ff6e3a", sun: "#ff6e3a", sunI: 1.45, hemiSky: "#8a6f74", hemiGround: "#3c2a20", hemiI: 0.5, fog: "#c08a6a", fogD: 0.0048, env: 0.6, ambient: "#4b3a34" },
  { t: 19, top: "#141c34", horizon: "#4a3350", sun: "#7a5a8a", sunI: 0.4, hemiSky: "#33405c", hemiGround: "#120e0a", hemiI: 0.36, fog: "#2a2438", fogD: 0.0062, env: 0.3, ambient: "#1d2036" },
  { t: 21, top: "#080e1e", horizon: "#131b2e", sun: "#5b7bb5", sunI: 0.18, hemiSky: "#1b2a45", hemiGround: "#0a0906", hemiI: 0.3, fog: "#0a1020", fogD: 0.0072, env: 0.18, ambient: "#0d1526" },
  { t: 24, top: "#070d1c", horizon: "#101a30", sun: "#5b7bb5", sunI: 0.18, hemiSky: "#1b2a45", hemiGround: "#0a0906", hemiI: 0.3, fog: "#0a1020", fogD: 0.0072, env: 0.18, ambient: "#0d1526" },
];

const SKY_VERT = /* glsl */ `
  varying vec3 vDir;
  void main() {
    vDir = normalize(position);
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mv;
  }
`;

const SKY_FRAG = /* glsl */ `
  uniform vec3 topColor;
  uniform vec3 horizonColor;
  uniform vec3 sunColor;
  uniform vec3 sunDirection;
  uniform float sunGlow;
  varying vec3 vDir;
  void main() {
    float h = clamp(vDir.y, -0.2, 1.0);
    float grad = pow(max(h, 0.0), 0.55);
    vec3 col = mix(horizonColor, topColor, grad);
    float sun = pow(max(dot(normalize(vDir), normalize(sunDirection)), 0.0), 380.0);
    float halo = pow(max(dot(normalize(vDir), normalize(sunDirection)), 0.0), 12.0);
    col += sunColor * (sun * 1.6 + halo * 0.16) * sunGlow;
    gl_FragColor = vec4(col, 1.0);
  }
`;

const c = (hex: string): THREE.Color => new THREE.Color(hex);

/** Siklus 24 jam: kubah langit prosedural, IBL ter-cache, bayangan hemat, lentera malam. */
export class DayNightSystem {
  time = 8.5;
  auto = false;

  readonly sunLight: THREE.DirectionalLight;
  readonly hemi: THREE.HemisphereLight;

  private readonly scene: THREE.Scene;
  private readonly quality: QualityManager;
  private readonly sky: THREE.Mesh;
  private readonly skyMat: THREE.ShaderMaterial;
  private readonly stars: THREE.Points;
  private readonly starMat: THREE.PointsMaterial;
  private readonly tungku: THREE.PointLight;
  private readonly bohlam: THREE.PointLight;
  private readonly houses: HousePlacement[];
  private readonly tmpColor = new THREE.Color();
  private readonly sunDir = new THREE.Vector3();
  private lastShadowPos = new THREE.Vector3(1e9, 0, 0);
  private lastSunAngle = 99;
  private shadowTick = 0;
  private nightFactor = 0;
  private indoor = 0;
  private elapsed = 0;
  private readonly pmrem: THREE.PMREMGenerator;

  constructor(scene: THREE.Scene, renderer: THREE.WebGLRenderer, quality: QualityManager, houses: HousePlacement[]) {
    this.scene = scene;
    this.quality = quality;
    this.houses = houses;

    this.skyMat = new THREE.ShaderMaterial({
      uniforms: {
        topColor: { value: c("#5f96d6") },
        horizonColor: { value: c("#cfe6ff") },
        sunColor: { value: c("#fff8eb") },
        sunDirection: { value: new THREE.Vector3(0.3, 0.8, 0.2) },
        sunGlow: { value: 1 },
      },
      vertexShader: SKY_VERT,
      fragmentShader: SKY_FRAG,
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
    });
    this.sky = new THREE.Mesh(new THREE.SphereGeometry(520, 32, 16), this.skyMat);
    this.sky.frustumCulled = false;
    this.sky.renderOrder = -10;
    scene.add(this.sky);

    this.starMat = new THREE.PointsMaterial({
      color: 0xdfe8ff,
      size: 1.5,
      sizeAttenuation: false,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      fog: false,
    });
    this.stars = new THREE.Points(this.buildStars(1400), this.starMat);
    this.stars.frustumCulled = false;
    scene.add(this.stars);

    this.sunLight = new THREE.DirectionalLight(0xffffff, 3);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(quality.settings.shadowMap, quality.settings.shadowMap);
    this.sunLight.shadow.camera.near = 1;
    this.sunLight.shadow.camera.far = 140;
    this.sunLight.shadow.camera.left = -30;
    this.sunLight.shadow.camera.right = 30;
    this.sunLight.shadow.camera.top = 30;
    this.sunLight.shadow.camera.bottom = -30;
    this.sunLight.shadow.bias = -0.0006;
    this.sunLight.shadow.normalBias = 0.035;
    this.sunLight.shadow.autoUpdate = false;
    this.sunLight.shadow.needsUpdate = true;
    scene.add(this.sunLight);
    scene.add(this.sunLight.target);

    this.hemi = new THREE.HemisphereLight(0xcfe4ff, 0x6b5a40, 1);
    scene.add(this.hemi);

    this.tungku = new THREE.PointLight(0xff8a3d, 0, 14, 2);
    this.bohlam = new THREE.PointLight(0xffcf94, 0, 12, 2);
    scene.add(this.tungku, this.bohlam);

    this.pmrem = new THREE.PMREMGenerator(renderer);
    this.bakeEnvironment();

    quality.addEventListener("change", () => {
      this.sunLight.shadow.mapSize.set(quality.settings.shadowMap, quality.settings.shadowMap);
      this.sunLight.shadow.map?.dispose();
      this.sunLight.shadow.map = null;
      this.lastSunAngle = 99;
    });
  }

  private buildStars(count: number): THREE.BufferGeometry {
    const positions = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      const u = Math.random() * Math.PI * 2;
      const v = Math.acos(Math.random() * 0.9 + 0.05);
      const r = 460;
      positions[i * 3] = Math.sin(v) * Math.cos(u) * r;
      positions[i * 3 + 1] = Math.cos(v) * r + 20;
      positions[i * 3 + 2] = Math.sin(v) * Math.sin(u) * r;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    return geo;
  }

  /** IBL sekali di loading screen (bukan per frame). */
  private bakeEnvironment(): void {
    const tmp = new THREE.Scene();
    const mat = this.skyMat.clone();
    (mat.uniforms.topColor.value as THREE.Color).set("#5f96d6");
    (mat.uniforms.horizonColor.value as THREE.Color).set("#cfe6ff");
    (mat.uniforms.sunColor.value as THREE.Color).set("#fff8eb");
    mat.uniforms.sunGlow.value = 0.4;
    const dome = new THREE.Mesh(new THREE.SphereGeometry(50, 24, 12), mat);
    tmp.add(dome);
    const env = this.pmrem.fromScene(tmp, 0.04, 0.1, 200);
    this.scene.environment = env.texture;
    this.scene.environmentIntensity = 1;
    mat.dispose();
    dome.geometry.dispose();
  }

  get night(): number {
    return this.nightFactor;
  }

  setTime(t: number): void {
    this.time = ((t % 24) + 24) % 24;
    this.apply(0);
  }

  phaseLabel(): string {
    const t = this.time;
    if (t >= 5 && t < 9.5) return "Pagi";
    if (t >= 9.5 && t < 15.5) return "Siang";
    if (t >= 15.5 && t < 18.6) return "Sore";
    return "Malam";
  }

  clockLabel(): string {
    const h = Math.floor(this.time);
    const m = Math.floor((this.time - h) * 60);
    return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
  }

  /** 0 = di luar, 1 = di dalam rumah (meredupkan cahaya luar). */
  setIndoor(target: number, dt: number): void {
    this.indoor += (target - this.indoor) * Math.min(1, dt * 6);
  }

  update(dt: number, playerPos: THREE.Vector3): void {
    this.elapsed += dt;
    if (this.auto) {
      this.time = (this.time + dt * 0.32) % 24;
    }
    this.apply(dt);

    this.sky.position.copy(playerPos);
    this.stars.position.copy(playerPos);

    // arah matahari
    const hourAngle = ((this.time - 6) / 12) * Math.PI;
    this.sunDir.set(Math.cos(hourAngle), Math.sin(hourAngle) * 0.94, 0.38).normalize();

    const sunAngleDeg = THREE.MathUtils.radToDeg(Math.acos(THREE.MathUtils.clamp(this.sunDir.y, -1, 1)));
    const moved = this.lastShadowPos.distanceToSquared(playerPos) > 2.25;
    const sunMoved = Math.abs(sunAngleDeg - this.lastSunAngle) > 1;
    if (moved || sunMoved) {
      this.updateShadow(playerPos, sunAngleDeg);
    } else {
      const interval = this.quality.tier === "low" ? 0.05 : 0;
      this.shadowTick += dt;
      if (this.shadowTick >= interval) {
        this.shadowTick = 0;
        this.sunLight.shadow.needsUpdate = true;
      }
    }

    this.nightFactor = THREE.MathUtils.smoothstep(-this.sunDir.y, 0.02, 0.35);
    this.starMat.opacity = this.nightFactor * 0.9;
    this.stars.visible = this.starMat.opacity > 0.02;

    // cahaya luar tidak menembus atap: redam saat berada di dalam rumah
    if (this.indoor > 0.001) {
      this.hemi.intensity *= 1 - 0.55 * this.indoor;
      this.sunLight.intensity *= 1 - 0.5 * this.indoor;
      this.scene.environmentIntensity *= 1 - 0.55 * this.indoor;
    }

    // lentera & interior lights
    this.updateInteriorLights(playerPos);
  }

  private apply(_dt: number): void {
    const t = this.time;
    let a = KEYS[0];
    let b = KEYS[KEYS.length - 1];
    for (let i = 0; i < KEYS.length - 1; i++) {
      if (t >= KEYS[i].t && t <= KEYS[i + 1].t) {
        a = KEYS[i];
        b = KEYS[i + 1];
        break;
      }
    }
    const span = b.t - a.t || 1;
    const f = THREE.MathUtils.clamp((t - a.t) / span, 0, 1);

    const mix = (ka: string, kb: string): THREE.Color =>
      this.tmpColor.set(ka).lerp(c(kb), f).clone();

    (this.skyMat.uniforms.topColor.value as THREE.Color).copy(mix(a.top, b.top));
    (this.skyMat.uniforms.horizonColor.value as THREE.Color).copy(mix(a.horizon, b.horizon));
    (this.skyMat.uniforms.sunColor.value as THREE.Color).copy(mix(a.sun, b.sun));
    this.skyMat.uniforms.sunGlow.value = THREE.MathUtils.lerp(a.sunI, b.sunI, f) / 3;

    const sunColor = mix(a.sun, b.sun);
    const GAIN = 0.78; // NeutralToneMapping lebih terbuka; turunkan sedikit agar tidak pucat
    this.sunLight.color.copy(sunColor);
    this.sunLight.intensity = THREE.MathUtils.lerp(a.sunI, b.sunI, f) * GAIN;

    const hemiSky = mix(a.hemiSky, b.hemiSky);
    const hemiGround = mix(a.hemiGround, b.hemiGround);
    this.hemi.color.copy(hemiSky);
    this.hemi.groundColor.copy(hemiGround);
    this.hemi.intensity = THREE.MathUtils.lerp(a.hemiI, b.hemiI, f) * GAIN;

    const fog = this.scene.fog as THREE.FogExp2 | null;
    if (fog) {
      fog.color.copy(mix(a.fog, b.fog));
      fog.density = THREE.MathUtils.lerp(a.fogD, b.fogD, f);
    }
    this.scene.environmentIntensity = THREE.MathUtils.lerp(a.env, b.env, f) * GAIN;
  }

  private updateShadow(playerPos: THREE.Vector3, sunAngleDeg: number): void {
    const dir = this.sunDir;
    const size = 30;
    const mapSize = this.quality.settings.shadowMap;
    const texel = (size * 2) / mapSize;

    const lightRot = new THREE.Matrix4().lookAt(new THREE.Vector3(0, 0, 0), dir.clone().negate(), new THREE.Vector3(0, 1, 0));
    const inv = lightRot.clone().invert();
    const p = playerPos.clone().applyMatrix4(lightRot);
    p.x = Math.round(p.x / texel) * texel;
    p.y = Math.round(p.y / texel) * texel;
    p.applyMatrix4(inv);

    this.sunLight.target.position.copy(p);
    this.sunLight.position.copy(p).addScaledVector(dir, 80);
    this.sunLight.target.updateMatrixWorld();
    this.sunLight.shadow.needsUpdate = true;

    this.lastShadowPos.copy(playerPos);
    this.lastSunAngle = sunAngleDeg;
  }

  private updateInteriorLights(playerPos: THREE.Vector3): void {
    let best: HousePlacement | null = null;
    let bestDist = Infinity;
    for (const h of this.houses) {
      const d = Math.hypot(playerPos.x - h.pos[0], playerPos.z - h.pos[2]);
      if (d < bestDist) {
        bestDist = d;
        best = h;
      }
    }
    if (!best) return;

    const rot = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), best.rotY);
    const local = (x: number, y: number, z: number): THREE.Vector3 =>
      new THREE.Vector3(x, y, z).applyQuaternion(rot).add(new THREE.Vector3(best.pos[0], best.pos[1], best.pos[2]));

    this.tungku.position.copy(local(-4.1, 1.9, 0.9));
    this.bohlam.position.copy(local(1.6, 3.4, 2.5));

    const near = THREE.MathUtils.clamp(1 - (bestDist - 9) / 8, 0, 1);
    const nightBoost = 0.35 + this.nightFactor * 0.65;
    const flicker = 0.9 + Math.sin(this.elapsed * 11.3) * 0.05 + Math.sin(this.elapsed * 27.7) * 0.03;
    this.tungku.intensity = near * (nightBoost + this.indoor * 0.9) * 9 * flicker;
    this.bohlam.intensity = near * (nightBoost + this.indoor * 1.1) * 4.2;
  }

  dispose(): void {
    this.pmrem.dispose();
    this.sky.geometry.dispose();
    this.skyMat.dispose();
    this.stars.geometry.dispose();
    this.starMat.dispose();
  }
}
