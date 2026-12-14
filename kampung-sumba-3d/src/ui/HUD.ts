import type { QualityManager, QualityTier } from "../core/QualityManager";
import type { CameraMode } from "../player/PlayerController";
import type { Gender } from "../characters/SumbaAttire";
import { CULTURAL_DISCOVERIES, type DialoguePayload } from "../world/InteractionSystem";

export interface HudCallbacks {
  onTime: (hours: number) => void;
  onAuto: (on: boolean) => void;
  onQuality: (tier: QualityTier) => void;
  onCameraMode: (mode: CameraMode) => void;
  onGender: (gender: Gender) => void;
  onSit: () => void;
  onGreet: () => void;
  onDialogueClose: () => void;
  onJournalToggle?: (open: boolean) => void;
}

const PRESETS: Array<{ label: string; hour: number }> = [
  { label: "Pagi", hour: 7 },
  { label: "Siang", hour: 12 },
  { label: "Sore", hour: 17.2 },
  { label: "Malam", hour: 21 },
];

const CAMERA_MODES: Array<{ mode: CameraMode; label: string; title: string }> = [
  { mode: "fps", label: "FPS", title: "Kamera Orang Pertama (V)" },
  { mode: "tps", label: "TPS", title: "Kamera Orang Ketiga — Lihat Karakter Adat (V)" },
  { mode: "bird", label: "Burung", title: "Perspektif Burung — Tampak Atas Kampung (V)" },
];

/** Semua overlay DOM: loading, jam, stats, dock waktu/kamera/busana/kualitas, dialog budaya, jejak budaya, hint. */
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
  private readonly cameraButtons = new Map<CameraMode, HTMLButtonElement>();
  private readonly genderButtons = new Map<Gender, HTMLButtonElement>();
  private readonly sitBtn: HTMLButtonElement;
  private readonly greetBtn: HTMLButtonElement;
  private readonly journalBtn: HTMLButtonElement;
  private readonly journalCountEl: HTMLElement;
  private readonly journalOverlay: HTMLElement;
  private readonly journalListEl: HTMLElement;

  private readonly dialogueEl: HTMLElement;
  private readonly dlgBadgeEl: HTMLElement;
  private readonly dlgSpeakerEl: HTMLElement;
  private readonly dlgRoleEl: HTMLElement;
  private readonly dlgHeadingEl: HTMLElement;
  private readonly dlgBodyEl: HTMLElement;
  private readonly dlgNoteEl: HTMLElement;
  private readonly dlgPageEl: HTMLElement;
  private readonly dlgNextBtn: HTMLButtonElement;

  private readonly reticle: HTMLElement;
  private readonly hint: HTMLElement;
  private readonly toastEl: HTMLElement;
  private readonly pauseNote: HTMLElement;
  private readonly cb: HudCallbacks;

  private toastTimer = 0;
  private activeDialogue: DialoguePayload | null = null;
  private dialoguePageIndex = 0;
  private journalOpen = false;
  private pointerLocked = false;
  private currentCameraMode: CameraMode = "fps";

  constructor(
    title: string,
    private readonly quality: QualityManager,
    cb: HudCallbacks,
  ) {
    this.cb = cb;
    this.root = document.getElementById("ui")!;

    this.loading = document.createElement("div");
    this.loading.className = "loading";
    this.loading.innerHTML = `
      <div class="loading__inner">
        <div class="loading__kicker">Kampung Adat Sumba</div>
        <h1 class="loading__title">Uma Mbatangu</h1>
        <p class="loading__sub">Menyiapkan 15 rumah adat, rumput sabana, warga adat Sumba, dan siklus siang–malam…</p>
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
        <h2 class="hud__title"></h2>
        <div class="hud__clock"><strong class="js-clock">08:30</strong> · <span class="js-phase">Pagi</span></div>
        <button type="button" class="journal-pill interactive js-journal-btn" title="Buka Jejak Budaya Kampung (J)">
          <span class="journal-pill__dot"></span>
          <span>Jejak Budaya</span>
          <strong class="js-journal-count">0/${CULTURAL_DISCOVERIES.length}</strong>
        </button>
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
          <button type="button" class="dock__toggle interactive js-auto">Auto</button>
        </div>
        <div class="dock__row dock__row--controls">
          <div class="dock__group">
            <span class="dock__label">Kamera</span>
            <div class="seg js-camera"></div>
          </div>
          <div class="dock__group">
            <span class="dock__label">Busana</span>
            <div class="seg js-gender"></div>
          </div>
          <div class="dock__group">
            <span class="dock__label">Aksi</span>
            <div class="seg js-actions">
              <button type="button" class="js-sit" title="Duduk bersila atau di bangku bambu terdekat (1)">Duduk</button>
              <button type="button" class="js-greet" title="Sapaan adat Tabea ke warga sekitar (2)">Sapa</button>
            </div>
          </div>
          <div class="dock__group">
            <span class="dock__label">Kualitas</span>
            <div class="seg js-quality"></div>
          </div>
        </div>
        <div class="dock__row dock__row--hint">
          <span class="dock__hint"><kbd>WASD</kbd> jalan · <kbd>Shift</kbd> lari · <kbd>Space</kbd> lompat · <kbd>V</kbd> kamera · <kbd>G</kbd> busana · <kbd>1</kbd> duduk · <kbd>2</kbd> sapa · <kbd>E</kbd> interaksi · <kbd>J</kbd> jejak</span>
        </div>
      </div>
      <div class="dialogue interactive" role="dialog" aria-modal="true" aria-label="Dialog Budaya Sumba">
        <div class="dialogue__head">
          <div>
            <div class="dialogue__badge js-dlg-badge"></div>
            <h3 class="dialogue__speaker js-dlg-speaker"></h3>
            <div class="dialogue__role js-dlg-role"></div>
          </div>
          <button type="button" class="dialogue__close js-dlg-close" aria-label="Tutup dialog">×</button>
        </div>
        <div class="dialogue__heading js-dlg-heading"></div>
        <p class="dialogue__body js-dlg-body"></p>
        <div class="dialogue__note js-dlg-note"></div>
        <div class="dialogue__foot">
          <span class="dialogue__page js-dlg-page"></span>
          <div class="dialogue__actions">
            <button type="button" class="dialogue__btn dialogue__btn--primary js-dlg-next">Lanjut</button>
          </div>
        </div>
      </div>
      <div class="journal interactive" role="dialog" aria-label="Jejak Budaya Kampung Sumba">
        <div class="journal__head">
          <div>
            <div class="dialogue__badge">Eksplorasi Budaya Sumba</div>
            <h3 class="dialogue__speaker">Jejak Budaya Kampung</h3>
          </div>
          <button type="button" class="dialogue__close js-journal-close" aria-label="Tutup jejak budaya">×</button>
        </div>
        <div class="journal__list js-journal-list"></div>
      </div>
      <div class="reticle"></div>
      <div class="hint"></div>
      <div class="toast"></div>
      <div class="pause-note is-on">Klik kanvas untuk mulai menjelajah</div>`;
    this.root.appendChild(hud);
    hud.querySelector(".hud__title")!.textContent = title;

    this.clock = hud.querySelector(".js-clock")!;
    this.phase = hud.querySelector(".js-phase")!;
    this.stats = hud.querySelector(".stats")!;
    this.slider = hud.querySelector(".time-slider")!;
    this.autoBtn = hud.querySelector(".js-auto")!;
    this.sitBtn = hud.querySelector(".js-sit")!;
    this.greetBtn = hud.querySelector(".js-greet")!;
    this.journalBtn = hud.querySelector(".js-journal-btn")!;
    this.journalCountEl = hud.querySelector(".js-journal-count")!;
    this.journalOverlay = hud.querySelector(".journal")!;
    this.journalListEl = hud.querySelector(".js-journal-list")!;

    this.dialogueEl = hud.querySelector(".dialogue")!;
    this.dlgBadgeEl = hud.querySelector(".js-dlg-badge")!;
    this.dlgSpeakerEl = hud.querySelector(".js-dlg-speaker")!;
    this.dlgRoleEl = hud.querySelector(".js-dlg-role")!;
    this.dlgHeadingEl = hud.querySelector(".js-dlg-heading")!;
    this.dlgBodyEl = hud.querySelector(".js-dlg-body")!;
    this.dlgNoteEl = hud.querySelector(".js-dlg-note")!;
    this.dlgPageEl = hud.querySelector(".js-dlg-page")!;
    this.dlgNextBtn = hud.querySelector(".js-dlg-next")!;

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

    const camWrap = hud.querySelector(".js-camera")!;
    for (const item of CAMERA_MODES) {
      const b = document.createElement("button");
      b.type = "button";
      b.textContent = item.label;
      b.title = item.title;
      b.addEventListener("click", () => {
        this.setCameraMode(item.mode);
        cb.onCameraMode(item.mode);
      });
      camWrap.appendChild(b);
      this.cameraButtons.set(item.mode, b);
    }

    const genderWrap = hud.querySelector(".js-gender")!;
    const genders: Array<{ g: Gender; label: string; title: string }> = [
      { g: "male", label: "Pria", title: "Busana Adat Pria Sumba: Hinggi, Tera & Katopo (G)" },
      { g: "female", label: "Wanita", title: "Busana Adat Wanita Sumba: Lau, Kebaya, Tiduhai & Mamuli (G)" },
    ];
    for (const item of genders) {
      const b = document.createElement("button");
      b.type = "button";
      b.textContent = item.label;
      b.title = item.title;
      b.addEventListener("click", () => {
        this.setGender(item.g);
        cb.onGender(item.g);
      });
      genderWrap.appendChild(b);
      this.genderButtons.set(item.g, b);
    }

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

    this.sitBtn.addEventListener("click", () => cb.onSit());
    this.greetBtn.addEventListener("click", () => cb.onGreet());
    hud.querySelector(".js-dlg-close")!.addEventListener("click", () => this.closeDialogue());
    this.dlgNextBtn.addEventListener("click", () => this.advanceDialogue());
    this.journalBtn.addEventListener("click", () => this.toggleJournal());
    hud.querySelector(".js-journal-close")!.addEventListener("click", () => this.setJournalOpen(false));

    this.setQuality(quality.tier);
    this.setCameraMode("fps");
    this.setGender("male");
    this.setActivePreset(8.5);
    this.renderDiscoveries(new Set());

    // tinggi dock dipakai CSS untuk menaruh joystick/tombol & dialog di atasnya
    const dock = hud.querySelector<HTMLElement>(".dock");
    if (dock && "ResizeObserver" in window) {
      const sync = (): void =>
        document.documentElement.style.setProperty("--dock-h", `${dock.offsetHeight}px`);
      new ResizeObserver(sync).observe(dock);
      sync();
    }
  }

  get isDialogueOpen(): boolean {
    return this.activeDialogue !== null;
  }

  get isJournalOpen(): boolean {
    return this.journalOpen;
  }

  openDialogue(payload: DialoguePayload): void {
    this.setJournalOpen(false);
    this.activeDialogue = payload;
    this.dialoguePageIndex = 0;
    this.renderDialoguePage();
    this.dialogueEl.classList.add("is-on");
    this.showHint(null);
    this.updatePauseNote();
  }

  advanceDialogue(): void {
    if (!this.activeDialogue) return;
    if (this.dialoguePageIndex + 1 < this.activeDialogue.pages.length) {
      this.dialoguePageIndex++;
      this.renderDialoguePage();
    } else {
      this.closeDialogue();
    }
  }

  closeDialogue(): void {
    if (!this.activeDialogue) return;
    this.activeDialogue = null;
    this.dialogueEl.classList.remove("is-on");
    this.cb.onDialogueClose();
    this.updatePauseNote();
  }

  private renderDialoguePage(): void {
    if (!this.activeDialogue) return;
    const d = this.activeDialogue;
    const page = d.pages[this.dialoguePageIndex];
    const total = d.pages.length;

    this.dlgBadgeEl.textContent = d.badge;
    this.dlgSpeakerEl.textContent = d.speaker;
    this.dlgRoleEl.textContent = d.role;
    this.dlgHeadingEl.textContent = page.heading;
    this.dlgBodyEl.textContent = page.body;
    this.dlgNoteEl.textContent = page.culturalNote;
    this.dlgPageEl.textContent = total > 1 ? `Halaman ${this.dialoguePageIndex + 1} / ${total}` : "Info Budaya";
    this.dlgNextBtn.textContent = this.dialoguePageIndex + 1 < total ? "Lanjut (E)" : "Selesai (E)";
  }

  toggleJournal(): void {
    this.setJournalOpen(!this.journalOpen);
  }

  setJournalOpen(open: boolean): void {
    if (open && this.activeDialogue) this.closeDialogue();
    this.journalOpen = open;
    this.journalOverlay.classList.toggle("is-on", open);
    this.cb.onJournalToggle?.(open);
    this.updatePauseNote();
  }

  renderDiscoveries(discovered: Set<string>, pulse = false): void {
    this.journalCountEl.textContent = `${discovered.size}/${CULTURAL_DISCOVERIES.length}`;
    if (pulse) {
      this.journalBtn.classList.remove("is-pulse");
      void this.journalBtn.offsetWidth;
      this.journalBtn.classList.add("is-pulse");
    }

    this.journalListEl.replaceChildren();
    for (const item of CULTURAL_DISCOVERIES) {
      const done = discovered.has(item.id);
      const row = document.createElement("div");
      row.className = `journal__item ${done ? "is-done" : ""}`;

      const icon = document.createElement("span");
      icon.className = "journal__mark";
      icon.textContent = done ? "✓" : "○";

      const content = document.createElement("div");
      const title = document.createElement("div");
      title.className = "journal__title";
      title.textContent = item.title;

      const desc = document.createElement("div");
      desc.className = "journal__desc";
      desc.textContent = done ? item.summary : `Petunjuk: ${item.hint}`;

      content.append(title, desc);
      row.append(icon, content);
      this.journalListEl.appendChild(row);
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
  }

  setQuality(tier: QualityTier): void {
    for (const [t, btn] of this.qualityButtons) btn.classList.toggle("is-active", t === tier);
    void this.quality;
  }

  setCameraMode(mode: CameraMode): void {
    this.currentCameraMode = mode;
    for (const [m, btn] of this.cameraButtons) btn.classList.toggle("is-active", m === mode);
    this.updatePauseNote();
  }

  setGender(gender: Gender): void {
    for (const [g, btn] of this.genderButtons) btn.classList.toggle("is-active", g === gender);
  }

  setSitting(sitting: boolean): void {
    this.sitBtn.classList.toggle("is-active", sitting);
    this.sitBtn.textContent = sitting ? "Berdiri" : "Duduk";
  }

  flashGreet(): void {
    this.greetBtn.classList.add("is-active");
    window.setTimeout(() => this.greetBtn.classList.remove("is-active"), 900);
  }

  setReticle(on: boolean): void {
    this.reticle.classList.toggle("is-on", on && this.currentCameraMode === "fps" && !this.isDialogueOpen);
  }

  showHint(text: string | null): void {
    if (text && !this.isDialogueOpen && !this.journalOpen) {
      this.hint.textContent = text;
      this.hint.classList.add("is-on");
    } else {
      this.hint.classList.remove("is-on");
    }
  }

  toast(text: string, ms = 3200): void {
    this.toastEl.textContent = text;
    this.toastEl.classList.add("is-on");
    window.clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => this.toastEl.classList.remove("is-on"), ms);
  }

  setPointerLocked(locked: boolean): void {
    this.pointerLocked = locked;
    document.body.classList.toggle("is-locked", locked);
    this.updatePauseNote();
  }

  private updatePauseNote(): void {
    if (this.isDialogueOpen || this.journalOpen) {
      this.pauseNote.classList.remove("is-on");
      return;
    }
    if (this.currentCameraMode === "bird") {
      this.pauseNote.textContent = "Perspektif Burung · WASD gerak karakter · Drag putar · Scroll zoom";
      this.pauseNote.classList.add("is-on");
      return;
    }
    this.pauseNote.textContent =
      this.currentCameraMode === "tps"
        ? "Klik kanvas untuk mengarahkan kamera TPS · Tekan G ganti busana adat"
        : "Klik kanvas untuk mulai menjelajah · Tekan V untuk TPS / Perspektif Burung";
    this.pauseNote.classList.toggle("is-on", !this.pointerLocked);
  }
}
