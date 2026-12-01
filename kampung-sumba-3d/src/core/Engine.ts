import * as THREE from "three";
import type { QualityManager } from "./QualityManager";

/** Renderer, scene, camera, loop, dan adaptive DPR (AgX tone mapping). */
export class Engine {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene: THREE.Scene;
  readonly camera: THREE.PerspectiveCamera;


  onFrame: ((dt: number, elapsed: number) => void) | null = null;
  onStats: ((fps: number, calls: number, tris: number) => void) | null = null;

  private readonly container: HTMLElement;
  private readonly quality: QualityManager;
  private raf = 0;
  private lastTime = 0;
  private elapsed = 0;
  private fps = 60;
  private statAccum = 0;
  private resizeObserver: ResizeObserver | null = null;

  constructor(container: HTMLElement, quality: QualityManager) {
    this.container = container;
    this.quality = quality;

    this.renderer = new THREE.WebGLRenderer({
      antialias: quality.settings.antialias,
      powerPreference: "high-performance",
      stencil: false,
      alpha: false,
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.NeutralToneMapping;
    this.renderer.toneMappingExposure = 1.0;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.setPixelRatio(quality.dpr);
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.FogExp2(0xc9b48c, 0.0032);

    this.camera = new THREE.PerspectiveCamera(
      quality.isMobile ? 72 : 66,
      1,
      0.08,
      900,
    );
    this.camera.rotation.order = "YXZ";
    this.scene.add(this.camera);

    this.resize();
    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(container);
    quality.addEventListener("change", () => this.applyQuality());
  }

  get isMobile(): boolean {
    return this.quality.isMobile;
  }

  applyQuality(): void {
    this.renderer.setPixelRatio(this.quality.dpr);
    this.renderer.setSize(this.container.clientWidth, this.container.clientHeight, false);
    this.renderer.shadowMap.needsUpdate = true;
  }

  private resize(): void {
    const w = Math.max(1, this.container.clientWidth);
    const h = Math.max(1, this.container.clientHeight);
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  start(): void {
    if (this.raf) return;
    this.lastTime = performance.now();
    const loop = (): void => {
      this.raf = requestAnimationFrame(loop);
      const now = performance.now();
      const dtRaw = (now - this.lastTime) / 1000;
      this.lastTime = now;
      const dt = Math.min(dtRaw, 0.05);
      this.elapsed += dt;

      this.onFrame?.(dt, this.elapsed);

      const calls = this.renderer.info.render.calls;
      const tris = this.renderer.info.render.triangles;
      this.renderer.render(this.scene, this.camera);

      const frameMs = dtRaw * 1000;
      if (frameMs > 0) this.fps += (1 / dtRaw - this.fps) * 0.08;
      this.quality.reportFrame(frameMs, now);

      this.statAccum += dt;
      if (this.statAccum > 0.4) {
        this.statAccum = 0;
        this.onStats?.(this.fps, calls, tris);
      }
    };
    this.raf = requestAnimationFrame(loop);
  }

  dispose(): void {
    cancelAnimationFrame(this.raf);
    this.resizeObserver?.disconnect();
    this.renderer.dispose();
  }
}
