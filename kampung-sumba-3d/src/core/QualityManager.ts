export type QualityTier = "hd" | "balanced" | "low";

export interface QualitySettings {
  tier: QualityTier;
  label: string;
  /** Batas devicePixelRatio. */
  dprCap: number;
  /** Ukuran peta bayangan directional light. */
  shadowMap: number;
  /** Jarak maksimum LOD0 (m); di luar itu pakai LOD1. */
  lod0Distance: number;
  /** Jumlah interior HD yang boleh aktif. */
  maxInteriors: number;
  antialias: boolean;
  /** Anisotropi tekstur (dipakai bila ada tekstur). */
  anisotropy: number;
  /** Skala resolusi render (1 = native, <1 = di-upscale). */
  renderScale: number;
  /** Jumlah lampu jalan (SpotLight) yang aktif. */
  lampBudget: number;
}

const PRESETS: Record<QualityTier, QualitySettings> = {
  hd: {
    tier: "hd",
    label: "HD",
    dprCap: 2,
    shadowMap: 2048,
    lod0Distance: 52,
    maxInteriors: 2,
    antialias: true,
    anisotropy: 8,
    renderScale: 1,
    lampBudget: 4,
  },
  balanced: {
    tier: "balanced",
    label: "Seimbang",
    dprCap: 1.5,
    shadowMap: 1024,
    lod0Distance: 34,
    maxInteriors: 1,
    antialias: true,
    anisotropy: 4,
    renderScale: 0.82,
    lampBudget: 2,
  },
  low: {
    tier: "low",
    label: "Hemat",
    dprCap: 1.15,
    shadowMap: 512,
    lod0Distance: 22,
    maxInteriors: 1,
    antialias: false,
    anisotropy: 2,
    renderScale: 0.7,
    lampBudget: 0,
  },
};

/**
 * Preset kualitas + adaptive DPR.
 * Menurunkan resolusi render saat frame time > 21 ms, menaikkan lagi saat < 13 ms,
 * dengan histeresis supaya tidak berosilasi.
 */
export class QualityManager extends EventTarget {
  readonly isMobile: boolean;
  private tierValue: QualityTier;
  private adaptive = 1;
  private lastChange = 0;
  private slowWindows = 0;
  private fastWindows = 0;

  constructor() {
    super();
    this.isMobile =
      typeof navigator !== "undefined" &&
      (navigator.maxTouchPoints > 1 || /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent));
    this.tierValue = this.isMobile ? "balanced" : "hd";
  }

  get settings(): QualitySettings {
    return PRESETS[this.tierValue];
  }

  get tier(): QualityTier {
    return this.tierValue;
  }

  /** DPR efektif setelah adaptive scaling. */
  get dpr(): number {
    const device = typeof window === "undefined" ? 1 : window.devicePixelRatio || 1;
    return Math.min(device, this.settings.dprCap) * this.settings.renderScale * this.adaptive;
  }

  setTier(tier: QualityTier): void {
    if (tier === this.tierValue) return;
    this.tierValue = tier;
    this.adaptive = 1;
    this.dispatchEvent(new CustomEvent("change", { detail: this.settings }));
  }

  /** Dipanggil setiap frame oleh Engine. */
  reportFrame(ms: number, now: number): void {
    if (ms <= 0 || ms > 200) return;
    if (now - this.lastChange < 3500) return;

    if (ms > 21) {
      this.slowWindows++;
      this.fastWindows = 0;
    } else if (ms < 13) {
      this.fastWindows++;
      this.slowWindows = 0;
    } else {
      this.slowWindows = Math.max(0, this.slowWindows - 1);
      this.fastWindows = Math.max(0, this.fastWindows - 1);
    }

    let next = this.adaptive;
    if (this.slowWindows >= 90 && this.adaptive > 0.75) next = this.adaptive - 0.06;
    else if (this.fastWindows >= 240 && this.adaptive < 1) next = this.adaptive + 0.04;

    if (next !== this.adaptive) {
      this.adaptive = Math.min(1, Math.max(0.75, next));
      this.lastChange = now;
      this.slowWindows = 0;
      this.fastWindows = 0;
      this.dispatchEvent(new CustomEvent("change", { detail: this.settings }));
    }
  }
}
