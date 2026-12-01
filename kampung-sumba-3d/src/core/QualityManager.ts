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
}

const PRESETS: Record<QualityTier, QualitySettings> = {
  hd: {
    tier: "hd",
    label: "HD",
    dprCap: 2,
    shadowMap: 2048,
    lod0Distance: 34,
    maxInteriors: 2,
    antialias: true,
    anisotropy: 8,
  },
  balanced: {
    tier: "balanced",
    label: "Seimbang",
    dprCap: 1.5,
    shadowMap: 1536,
    lod0Distance: 26,
    maxInteriors: 1,
    antialias: true,
    anisotropy: 4,
  },
  low: {
    tier: "low",
    label: "Hemat",
    dprCap: 1.15,
    shadowMap: 1024,
    lod0Distance: 18,
    maxInteriors: 1,
    antialias: false,
    anisotropy: 2,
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
    return Math.min(device, this.settings.dprCap) * this.adaptive;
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
    if (now - this.lastChange < 1500) return;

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
    if (this.slowWindows >= 45 && this.adaptive > 0.7) next = this.adaptive - 0.08;
    else if (this.fastWindows >= 120 && this.adaptive < 1) next = this.adaptive + 0.05;

    if (next !== this.adaptive) {
      this.adaptive = Math.min(1, Math.max(0.7, next));
      this.lastChange = now;
      this.slowWindows = 0;
      this.fastWindows = 0;
      this.dispatchEvent(new CustomEvent("change", { detail: this.settings }));
    }
  }
}
