/** Input desktop (WASD + pointer lock / drag orbit + wheel) dan mobile (joystick + touch look + tombol aksi). */
export class InputSystem {
  readonly isTouch: boolean;

  private readonly canvas: HTMLCanvasElement;
  private keys = new Set<string>();
  private lookX = 0;
  private lookY = 0;
  private zoomDelta = 0;
  private jumpQueued = false;
  private interactQueued = false;
  private cameraCycleQueued = false;
  private genderToggleQueued = false;
  private respawnQueued = false;
  private journalToggleQueued = false;
  private sitToggleQueued = false;
  private greetQueued = false;
  private cancelQueued = false;
  private sprintHeld = false;
  private uiBlocked = false;
  private freeCursorMode = false;
  private dragging = false;
  private dragLast = { x: 0, y: 0 };

  private readonly joystick = { x: 0, y: 0 };
  private joystickPointer: number | null = null;
  private lookPointer: number | null = null;
  private lastLook = { x: 0, y: 0 };
  private readonly touchIds = new Set<number>();

  private readonly cleanups: Array<() => void> = [];

  constructor(canvas: HTMLCanvasElement, isTouch: boolean) {
    this.canvas = canvas;
    this.isTouch = isTouch;
    document.body.classList.toggle("is-touch", isTouch);
    document.body.classList.toggle("is-desktop", !isTouch);

    if (isTouch) this.buildTouchUi();
    else this.bindDesktop();

    this.on(window, "keydown", (e) => this.onKeyDown(e as KeyboardEvent));
    this.on(window, "keyup", (e) => this.keys.delete((e as KeyboardEvent).code));
    this.on(window, "blur", () => {
      this.keys.clear();
      this.sprintHeld = false;
      this.dragging = false;
    });
  }

  /** Saat dialog budaya terbuka, blokir gerak pemain tapi tetap terima E/Esc. */
  setUiBlocked(blocked: boolean): void {
    this.uiBlocked = blocked;
    if (blocked) {
      this.keys.clear();
      this.sprintHeld = false;
      this.dragging = false;
      if (document.pointerLockElement === this.canvas) {
        document.exitPointerLock();
      }
    }
  }

  /** Mode Bird's-Eye: kursor bebas (drag untuk putar, scroll untuk zoom) tanpa memaksa pointer lock. */
  setFreeCursorMode(free: boolean): void {
    this.freeCursorMode = free;
    document.body.classList.toggle("is-bird", free);
    if (free && document.pointerLockElement === this.canvas) {
      document.exitPointerLock();
    }
  }

  private on(target: EventTarget, type: string, fn: (ev: Event) => void, opts?: AddEventListenerOptions): void {
    target.addEventListener(type, fn, opts);
    this.cleanups.push(() => target.removeEventListener(type, fn, opts));
  }

  private onKeyDown(e: KeyboardEvent): void {
    if (e.repeat) return;
    if (e.code === "Escape") {
      this.cancelQueued = true;
      return;
    }
    if (e.code === "KeyE") {
      this.interactQueued = true;
      return;
    }
    if (e.code === "KeyJ") {
      this.journalToggleQueued = true;
      return;
    }
    if (this.uiBlocked) return;

    this.keys.add(e.code);
    if (e.code === "Space") {
      this.jumpQueued = true;
      e.preventDefault();
    }
    if (e.code === "KeyV") this.cameraCycleQueued = true;
    if (e.code === "KeyG") this.genderToggleQueued = true;
    if (e.code === "KeyR") this.respawnQueued = true;
    if (e.code === "Digit1") this.sitToggleQueued = true;
    if (e.code === "Digit2") this.greetQueued = true;
    if (e.code === "ShiftLeft" || e.code === "ShiftRight") this.sprintHeld = true;
    if (["KeyW", "KeyA", "KeyS", "KeyD", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(e.code)) {
      e.preventDefault();
    }
  }

  private bindDesktop(): void {
    this.on(this.canvas, "click", () => {
      if (this.uiBlocked || this.freeCursorMode) return;
      if (document.pointerLockElement !== this.canvas) void this.canvas.requestPointerLock();
    });
    this.on(this.canvas, "mousedown", (ev) => {
      const e = ev as MouseEvent;
      if (this.uiBlocked) return;
      if (this.freeCursorMode || document.pointerLockElement !== this.canvas) {
        if (e.button === 0 || e.button === 2) {
          this.dragging = true;
          this.dragLast = { x: e.clientX, y: e.clientY };
        }
      }
    });
    this.on(window, "mouseup", () => {
      this.dragging = false;
    });
    this.on(document, "mousemove", (ev) => {
      const e = ev as MouseEvent;
      if (this.uiBlocked) return;
      if (document.pointerLockElement === this.canvas) {
        this.lookX += e.movementX;
        this.lookY += e.movementY;
      } else if (this.dragging && this.freeCursorMode) {
        this.lookX += (e.clientX - this.dragLast.x) * 1.45;
        this.lookY += (e.clientY - this.dragLast.y) * 1.45;
        this.dragLast = { x: e.clientX, y: e.clientY };
      }
    });
    this.on(
      this.canvas,
      "wheel",
      (ev) => {
        const e = ev as WheelEvent;
        if (this.uiBlocked) return;
        this.zoomDelta += Math.sign(e.deltaY);
        e.preventDefault();
      },
      { passive: false },
    );
    this.on(document, "pointerlockchange", () => {
      document.body.classList.toggle("is-locked", document.pointerLockElement === this.canvas);
    });
  }

  private buildTouchUi(): void {
    const ui = document.getElementById("ui");
    if (!ui) return;

    const stick = document.createElement("div");
    stick.className = "joystick touch interactive";
    stick.innerHTML = '<div class="joystick__knob"></div>';
    ui.appendChild(stick);
    const knob = stick.querySelector<HTMLElement>(".joystick__knob")!;

    const setStick = (dx: number, dy: number): void => {
      const r = 52;
      const len = Math.hypot(dx, dy) || 1;
      const cl = Math.min(len, r);
      const nx = (dx / len) * cl;
      const ny = (dy / len) * cl;
      knob.style.transform = `translate(${nx}px, ${ny}px)`;
      this.joystick.x = nx / r;
      this.joystick.y = -ny / r;
    };

    const startStick = (e: PointerEvent): void => {
      this.joystickPointer = e.pointerId;
      stick.setPointerCapture(e.pointerId);
      const rect = stick.getBoundingClientRect();
      setStick(e.clientX - rect.left - rect.width / 2, e.clientY - rect.top - rect.height / 2);
      e.stopPropagation();
      e.preventDefault();
    };
    const moveStick = (e: PointerEvent): void => {
      if (this.joystickPointer !== e.pointerId) return;
      const rect = stick.getBoundingClientRect();
      setStick(e.clientX - rect.left - rect.width / 2, e.clientY - rect.top - rect.height / 2);
      e.stopPropagation();
    };
    const endStick = (e: PointerEvent): void => {
      if (this.joystickPointer !== e.pointerId) return;
      this.joystickPointer = null;
      this.joystick.x = 0;
      this.joystick.y = 0;
      knob.style.transform = "translate(0,0)";
      e.stopPropagation();
    };
    this.on(stick, "pointerdown", startStick as (e: Event) => void);
    this.on(stick, "pointermove", moveStick as (e: Event) => void);
    this.on(stick, "pointerup", endStick as (e: Event) => void);
    this.on(stick, "pointercancel", endStick as (e: Event) => void);

    // touch look pada kanvas
    this.on(this.canvas, "pointerdown", (ev) => {
      const e = ev as PointerEvent;
      if (this.uiBlocked || this.lookPointer !== null) return;
      this.lookPointer = e.pointerId;
      this.lastLook = { x: e.clientX, y: e.clientY };
      this.touchIds.add(e.pointerId);
    });
    this.on(this.canvas, "pointermove", (ev) => {
      const e = ev as PointerEvent;
      if (e.pointerId !== this.lookPointer) return;
      this.lookX += (e.clientX - this.lastLook.x) * 1.6;
      this.lookY += (e.clientY - this.lastLook.y) * 1.6;
      this.lastLook = { x: e.clientX, y: e.clientY };
    });
    const endLook = (e: PointerEvent): void => {
      if (e.pointerId !== this.lookPointer) return;
      this.lookPointer = null;
      this.touchIds.delete(e.pointerId);
    };
    this.on(this.canvas, "pointerup", endLook as (e: Event) => void);
    this.on(this.canvas, "pointercancel", endLook as (e: Event) => void);

    const actions = document.createElement("div");
    actions.className = "touch-actions";
    const mk = (label: string, cls: string, onDown: () => void, onUp?: () => void): HTMLButtonElement => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = `touch-btn ${cls}`;
      b.textContent = label;
      const down = (ev: Event): void => {
        ev.preventDefault();
        b.classList.add("is-down");
        onDown();
      };
      const up = (ev: Event): void => {
        ev.preventDefault();
        b.classList.remove("is-down");
        onUp?.();
      };
      this.on(b, "pointerdown", down);
      this.on(b, "pointerup", up);
      this.on(b, "pointercancel", up);
      this.on(b, "pointerleave", up);
      actions.appendChild(b);
      return b;
    };
    mk("CAM", "", () => (this.cameraCycleQueued = true));
    mk("LARI", "", () => (this.sprintHeld = true), () => (this.sprintHeld = false));
    mk("LONCAT", "", () => (this.jumpQueued = true));
    mk("E", "touch-btn--interact", () => (this.interactQueued = true));
    ui.appendChild(actions);
  }

  /** -1..1 per sumbu; y positif = maju. */
  get move(): { x: number; y: number } {
    if (this.uiBlocked) return { x: 0, y: 0 };
    let x = this.joystick.x;
    let y = this.joystick.y;
    if (this.keys.has("KeyW") || this.keys.has("ArrowUp")) y += 1;
    if (this.keys.has("KeyS") || this.keys.has("ArrowDown")) y -= 1;
    if (this.keys.has("KeyA") || this.keys.has("ArrowLeft")) x -= 1;
    if (this.keys.has("KeyD") || this.keys.has("ArrowRight")) x += 1;
    const len = Math.hypot(x, y);
    if (len > 1) {
      x /= len;
      y /= len;
    }
    return { x, y };
  }

  get sprint(): boolean {
    if (this.uiBlocked) return false;
    return this.sprintHeld || this.keys.has("ShiftLeft") || this.keys.has("ShiftRight");
  }

  takeLook(): { x: number; y: number } {
    const out = { x: this.lookX, y: this.lookY };
    this.lookX = 0;
    this.lookY = 0;
    return out;
  }

  takeZoom(): number {
    const z = this.zoomDelta;
    this.zoomDelta = 0;
    return z;
  }

  takeJump(): boolean {
    const v = this.jumpQueued;
    this.jumpQueued = false;
    return v;
  }

  takeInteract(): boolean {
    const v = this.interactQueued;
    this.interactQueued = false;
    return v;
  }

  takeCameraCycle(): boolean {
    const v = this.cameraCycleQueued;
    this.cameraCycleQueued = false;
    return v;
  }

  takeGenderToggle(): boolean {
    const v = this.genderToggleQueued;
    this.genderToggleQueued = false;
    return v;
  }

  takeRespawn(): boolean {
    const v = this.respawnQueued;
    this.respawnQueued = false;
    return v;
  }

  takeJournalToggle(): boolean {
    const v = this.journalToggleQueued;
    this.journalToggleQueued = false;
    return v;
  }

  takeSitToggle(): boolean {
    const v = this.sitToggleQueued;
    this.sitToggleQueued = false;
    return v;
  }

  takeGreet(): boolean {
    const v = this.greetQueued;
    this.greetQueued = false;
    return v;
  }

  takeCancel(): boolean {
    const v = this.cancelQueued;
    this.cancelQueued = false;
    return v;
  }

  get pointerLocked(): boolean {
    return document.pointerLockElement === this.canvas;
  }

  dispose(): void {
    for (const fn of this.cleanups) fn();
    this.cleanups.length = 0;
  }
}
