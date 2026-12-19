'use client';
/**
 * Gestion des entrées hors React (aucun re-render) : état clavier/souris lu à chaque frame.
 * Les touches sont lues via `event.code` (position physique) → ZQSD (AZERTY) = WASD (QWERTY).
 */

export const KEYMAP = {
  forward: ['KeyW', 'ArrowUp'],
  back: ['KeyS', 'ArrowDown'],
  left: ['KeyA', 'ArrowLeft'],
  right: ['KeyD', 'ArrowRight'],
  jump: ['Space'],
  sprint: ['ShiftLeft', 'ShiftRight'],
  ability: ['KeyE'],
  defense: ['KeyF', 'KeyQ'], // F, ou la touche physique Q (= A en AZERTY)
  reload: ['KeyR'],
  scoreboard: ['Tab'],
  weapon1: ['Digit1', 'Numpad1'],
  weapon2: ['Digit2', 'Numpad2'],
  swap: ['KeyX', 'Wheel'], // molette : pseudo-touche « Wheel »
} as const;

export type Action = keyof typeof KEYMAP;

class InputManager {
  private down = new Set<string>();
  private pressed = new Set<string>(); // fronts montants depuis la dernière consommation
  mouseDX = 0;
  mouseDY = 0;
  fire = false;
  firePressed = false;
  aim = false;
  locked = false;
  private lockedAt = 0;
  private target: HTMLElement | null = null;
  private listeners: (() => void)[] = [];
  onLockChange?: (locked: boolean) => void;

  attach(el: HTMLElement) {
    this.detach();
    this.target = el;
    const kd = (e: KeyboardEvent) => {
      if (!this.locked) return;
      if (e.code === 'Tab' || e.code === 'Space') e.preventDefault();
      if (!this.down.has(e.code)) this.pressed.add(e.code);
      this.down.add(e.code);
    };
    const ku = (e: KeyboardEvent) => this.down.delete(e.code);
    const mm = (e: MouseEvent) => {
      if (!this.locked) return;
      // Chrome envoie parfois des deltas parasites énormes (au verrouillage, au clic) : on les ignore
      if (performance.now() - this.lockedAt < 120) return;
      if (Math.abs(e.movementX) > 250 || Math.abs(e.movementY) > 250) return;
      this.mouseDX += e.movementX;
      this.mouseDY += e.movementY;
    };
    const md = (e: MouseEvent) => {
      if (!this.locked) return;
      if (e.button === 0) { this.fire = true; this.firePressed = true; }
      if (e.button === 2) this.aim = true;
    };
    const mu = (e: MouseEvent) => {
      if (e.button === 0) this.fire = false;
      if (e.button === 2) this.aim = false;
    };
    const wheel = (e: WheelEvent) => {
      if (!this.locked || Math.abs(e.deltaY) < 1) return;
      this.pressed.add('Wheel');
    };
    const ctx = (e: Event) => e.preventDefault();
    const plc = () => {
      this.locked = document.pointerLockElement === this.target;
      if (this.locked) this.lockedAt = performance.now();
      if (!this.locked) this.reset();
      this.onLockChange?.(this.locked);
    };
    const blur = () => this.reset();

    window.addEventListener('keydown', kd);
    window.addEventListener('keyup', ku);
    window.addEventListener('mousemove', mm);
    window.addEventListener('mousedown', md);
    window.addEventListener('mouseup', mu);
    window.addEventListener('contextmenu', ctx);
    window.addEventListener('wheel', wheel, { passive: true });
    window.addEventListener('blur', blur);
    document.addEventListener('pointerlockchange', plc);
    this.listeners = [
      () => window.removeEventListener('keydown', kd),
      () => window.removeEventListener('keyup', ku),
      () => window.removeEventListener('mousemove', mm),
      () => window.removeEventListener('mousedown', md),
      () => window.removeEventListener('mouseup', mu),
      () => window.removeEventListener('contextmenu', ctx),
      () => window.removeEventListener('wheel', wheel),
      () => window.removeEventListener('blur', blur),
      () => document.removeEventListener('pointerlockchange', plc),
    ];
  }

  detach() {
    this.listeners.forEach((f) => f());
    this.listeners = [];
    this.reset();
    if (document.pointerLockElement) document.exitPointerLock();
  }

  async lock() {
    if (!this.target || this.locked) return;
    try {
      // unadjustedMovement : pas d'accélération souris de l'OS quand c'est supporté
      await (this.target.requestPointerLock as (o?: object) => Promise<void> | void).call(this.target, { unadjustedMovement: true });
    } catch {
      try { await this.target.requestPointerLock(); } catch { /* refus navigateur */ }
    }
  }

  unlock() {
    if (document.pointerLockElement) document.exitPointerLock();
  }

  reset() {
    this.down.clear();
    this.pressed.clear();
    this.fire = this.firePressed = this.aim = false;
    this.mouseDX = this.mouseDY = 0;
  }

  isDown(a: Action) {
    return KEYMAP[a].some((c) => this.down.has(c));
  }

  /** Vrai une seule fois par appui. */
  consume(a: Action) {
    const hit = KEYMAP[a].some((c) => this.pressed.has(c));
    if (hit) KEYMAP[a].forEach((c) => this.pressed.delete(c));
    return hit;
  }

  consumeMouse() {
    const d = { x: this.mouseDX, y: this.mouseDY };
    this.mouseDX = this.mouseDY = 0;
    return d;
  }

  consumeFire() {
    const f = this.firePressed;
    this.firePressed = false;
    return f;
  }
}

export const input = new InputManager();
