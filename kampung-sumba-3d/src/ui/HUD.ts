import type { QualityManager, QualityTier } from "../core/QualityManager";

export interface HudCallbacks {
  onTime: (hours: number) => void;
  onAuto: (on: boolean) => void;
  onQuality: (tier: QualityTier) => void;
}

const PRESETS: Array<{ label: string; hour: number }> = [
  { label: "Pagi", hour: 7 },
  { label: "Siang", hour: 12 },
  { label: "Sore", hour: 17.2 },
  { label: "Malam", hour: 21 },
];

/** Semua overlay DOM: loading, jam, stats, dock waktu/kualitas, reticle, hint. */
export class HUD {
  private readonly root: HTMLElement;
  private readonly loading: HTMLElement;
  private readonly fill: HTMLElement;
  private readonly status: HTMLElement;
  private readonly clock: HTMLElement;
  private readonly phase: HTMLElement;
  private readonly stats: HTMLElement;
  private readonly slider: HTMLInputElement;
  private readonly autoBtn: HTMLButtonElement;
  private readonly qualityButtons = new Map<QualityTier, HTMLButtonElement>();
  private readonly reticle: HTMLElement;
  private readonly hint: HTMLElement;
  private readonly toastEl: HTMLElement;
  private readonly pauseNote: HTMLElement;
  private toastTimer = 0;

  constructor(
    title: string,
    private readonly quality: QualityManager,
    cb: HudCallbacks,
  ) {
    this.root = document.getElementById("ui")!;

    this.loading = document.createElement("div");
    this.loading.className = "loading";
    this.loading.innerHTML = `
      <div class="loading__inner">
        <div class="loading__kicker">Kampung Adat Sumba</div>
        <h1 class="loading__title">Uma Mbatangu</h1>
        <p class="loading__sub">Menyiapkan 15 rumah adat, medan sabana, dan siklus siang–malam…</p>
        <div class="loading__bar"><div class="loading__fill"></div></div>
        <div class="loading__status"><span class="js-status">memuat aset</span><span class="js-pct">0%</span></div>
      </div>`;
    this.root.appendChild(this.loading);
    this.fill = this.loading.querySelector(".loading__fill")!;
    this.status = this.loading.querySelector(".js-status")!;

    const hud = document.createElement("div");
    hud.className = "hud";
    hud.innerHTML = `
      <div class="hud__brand">
        <div class="hud__eyebrow">Sumba · Nusa Tenggara Timur</div>
        <h2 class="hud__title">${title}</h2>
        <div class="hud__clock"><strong class="js-clock">08:30</strong> · <span class="js-phase">Pagi</span></div>
      </div>
      <div class="stats">
        <div class="stats__row"><span>FPS</span><b class="js-fps">–</b></div>
        <div class="stats__row"><span>Draw</span><b class="js-calls">–</b></div>
        <div class="stats__row"><span>Tris</span><b class="js-tris">–</b></div>
        <div class="stats__row"><span>Interior</span><b class="js-interior">–</b></div>
      </div>
      <div class="dock">
        <div class="dock__row">
          <span class="dock__label">Waktu</span>
          <input class="time-slider interactive" type="range" min="0" max="24" step="0.05" value="8.5" aria-label="Waktu dalam jam" />
          <div class="seg js-presets"></div>
          <button type="button" class="interactive js-auto" style="background:rgba(0,0,0,.28);border:1px solid var(--panel-border);color:var(--ink-dim);border-radius:8px;padding:6px 10px;font-size:11px;min-height:30px">Auto</button>
        </div>
        <div class="dock__row">
          <span class="dock__label">Kualitas</span>
          <div class="seg js-quality"></div>
          <span class="dock__hint">Klik kanvas untuk menangkap mouse · <kbd>WASD</kbd> jalan · <kbd>Shift</kbd> lari · <kbd>Space</kbd> lompat · <kbd>E</kbd> interaksi</span>
        </div>
      </div>
      <div class="reticle"></div>
      <div class="hint"></div>
      <div class="toast"></div>
      <div class="pause-note is-on">Klik untuk mulai menjelajah</div>`;
    this.root.appendChild(hud);

    this.clock = hud.querySelector(".js-clock")!;
    this.phase = hud.querySelector(".js-phase")!;
    this.stats = hud.querySelector(".stats")!;
    this.slider = hud.querySelector(".time-slider")!;
    this.autoBtn = hud.querySelector(".js-auto")!;
    this.reticle = hud.querySelector(".reticle")!;
    this.hint = hud.querySelector(".hint")!;
    this.toastEl = hud.querySelector(".toast")!;
    this.pauseNote = hud.querySelector(".pause-note")!;

    this.slider.addEventListener("input", () => cb.onTime(Number(this.slider.value)));

    const presetWrap = hud.querySelector(".js-presets")!;
    for (const p of PRESETS) {
      const b = document.createElement("button");
      b.type = "button";
      b.textContent = p.label;
      b.addEventListener("click", () => {
        this.slider.value = String(p.hour);
        cb.onTime(p.hour);
        this.setActivePreset(p.hour);
      });
      presetWrap.appendChild(b);
    }

    this.autoBtn.addEventListener("click", () => {
      const on = !this.autoBtn.classList.contains("is-active");
      this.setAuto(on);
      cb.onAuto(on);
    });

    const qWrap = hud.querySelector(".js-quality")!;
    (["hd", "balanced", "low"] as QualityTier[]).forEach((tier) => {
      const b = document.createElement("button");
      b.type = "button";
      b.textContent = tier === "hd" ? "HD" : tier === "balanced" ? "Seimbang" : "Hemat";
      b.addEventListener("click", () => {
        this.setQuality(tier);
        cb.onQuality(tier);
      });
      qWrap.appendChild(b);
      this.qualityButtons.set(tier, b);
    });
    this.setQuality(quality.tier);
    this.setActivePreset(8.5);

    // tinggi dock dipakai CSS untuk menaruh joystick/tombol di atasnya
    const dock = hud.querySelector<HTMLElement>(".dock");
    if (dock && "ResizeObserver" in window) {
      const sync = (): void =>
        document.documentElement.style.setProperty("--dock-h", `${dock.offsetHeight}px`);
      new ResizeObserver(sync).observe(dock);
      sync();
    }
  }

  setProgress(ratio: number, label: string): void {
    this.fill.style.width = `${Math.round(ratio * 100)}%`;
    this.status.textContent = label;
    const pct = this.loading.querySelector(".js-pct");
    if (pct) pct.textContent = `${Math.round(ratio * 100)}%`;
  }

  hideLoading(): void {
    this.loading.classList.add("is-hidden");
    window.setTimeout(() => this.loading.remove(), 900);
  }

  setClock(text: string, phase: string): void {
    this.clock.textContent = text;
    this.phase.textContent = phase;
  }

  setStats(fps: number, calls: number, tris: number, interior: string): void {
    this.stats.querySelector(".js-fps")!.textContent = String(Math.round(fps));
    this.stats.querySelector(".js-calls")!.textContent = String(calls);
    this.stats.querySelector(".js-tris")!.textContent = `${(tris / 1000).toFixed(0)}k`;
    this.stats.querySelector(".js-interior")!.textContent = interior;
  }

  setTime(hours: number): void {
    if (document.activeElement !== this.slider) this.slider.value = String(hours);
    this.setActivePreset(hours);
  }

  private setActivePreset(hours: number): void {
    const buttons = this.root.querySelectorAll<HTMLButtonElement>(".js-presets button");
    const idx = PRESETS.findIndex((p) => Math.abs(p.hour - hours) < 0.6);
    buttons.forEach((b, i) => b.classList.toggle("is-active", i === idx));
  }

  setAuto(on: boolean): void {
    this.autoBtn.classList.toggle("is-active", on);
    this.autoBtn.style.background = on ? "var(--accent)" : "rgba(0,0,0,.28)";
    this.autoBtn.style.color = on ? "#1b120a" : "var(--ink-dim)";
  }

  setQuality(tier: QualityTier): void {
    for (const [t, btn] of this.qualityButtons) btn.classList.toggle("is-active", t === tier);
    void this.quality;
  }

  setReticle(on: boolean): void {
    this.reticle.classList.toggle("is-on", on);
  }

  showHint(text: string | null): void {
    if (text) {
      this.hint.textContent = text;
      this.hint.classList.add("is-on");
    } else {
      this.hint.classList.remove("is-on");
    }
  }

  toast(text: string, ms = 2600): void {
    this.toastEl.textContent = text;
    this.toastEl.classList.add("is-on");
    window.clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => this.toastEl.classList.remove("is-on"), ms);
  }

  setPointerLocked(locked: boolean): void {
    this.pauseNote.classList.toggle("is-on", !locked);
    document.body.classList.toggle("is-locked", locked);
  }
}
