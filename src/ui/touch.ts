import type { Input } from '../core/input.ts';
import { config } from '../core/config.ts';

/** True on phones and tablets: a finger is the main way to point. `?touch` forces it for tests. */
export const isTouchDevice = (): boolean => new URLSearchParams(location.search).has('touch') || matchMedia('(hover: none) and (pointer: coarse)').matches;

type Role = 'stick' | 'gas' | 'brake' | 'slide' | null;

/**
 * Thumb controls. The left thumb gets a stick wherever it lands. The right thumb can roll between
 * gas and brake without lifting. Everything goes into Input, so the physics sees no difference.
 */
export class TouchPad {
  readonly root = document.createElement('div');
  private readonly input: Input;
  private readonly roles = new Map<number, Role>();
  private readonly base = document.createElement('div');
  private readonly knob = document.createElement('div');
  private readonly held: Record<'gas' | 'brake' | 'slide', HTMLElement>;
  private readonly shifts = document.createElement('div');
  private startX = 0;
  private startY = 0;

  constructor(parent: HTMLElement, input: Input, pause: () => void) {
    this.input = input;
    this.root.className = 'touch-pad';
    this.root.hidden = true;
    this.base.className = 'stick';
    this.knob.className = 'knob';
    this.base.append(this.knob);
    const pedal = (role: 'gas' | 'brake' | 'slide', text: string): HTMLElement => {
      const e = document.createElement('div');
      e.className = `pedal ${role}`;
      e.dataset.role = role;
      e.textContent = text;
      return e;
    };
    this.held = { gas: pedal('gas', 'Gas'), brake: pedal('brake', 'Brake'), slide: pedal('slide', 'Slide') };
    const tap = (text: string, name: string, action: () => void): HTMLElement => {
      const e = document.createElement('button');
      e.type = 'button';
      e.className = `tap ${name}`;
      e.textContent = text;
      e.addEventListener('pointerdown', (event) => { event.preventDefault(); event.stopPropagation(); action(); });
      return e;
    };
    this.shifts.className = 'shifts';
    this.shifts.append(tap('Gear −', 'down', () => input.press('shiftDown')), tap('Gear +', 'up', () => input.press('shiftUp')));
    this.root.append(
      this.base, this.held.gas, this.held.brake, this.held.slide, this.shifts,
      tap('Wipe', 'wipe', () => input.press('wipe')), tap('Checkpoint', 'back', () => input.press('checkpoint')), tap('Pause', 'pause', pause),
    );
    this.root.addEventListener('pointerdown', (e) => this.down(e));
    this.root.addEventListener('pointermove', (e) => this.move(e));
    for (const end of ['pointerup', 'pointercancel'] as const) this.root.addEventListener(end, (e) => this.up(e));
    // Long presses would open the browser's own menu.
    this.root.addEventListener('contextmenu', (e) => e.preventDefault());
    parent.append(this.root);
    this.centre();
  }

  show(on: boolean, automaticGears: boolean): void {
    this.shifts.hidden = automaticGears;
    if (this.root.hidden === !on) return;
    this.root.hidden = !on;
    // A finger that was down when a menu opened must not stay on the gas.
    this.roles.clear();
    this.centre();
    this.pedals();
  }

  private down(e: PointerEvent): void {
    e.preventDefault();
    this.root.setPointerCapture(e.pointerId);
    if (e.clientX < innerWidth * 0.45) {
      if ([...this.roles.values()].includes('stick')) return;
      this.roles.set(e.pointerId, 'stick');
      this.startX = e.clientX;
      this.startY = e.clientY;
      this.base.classList.add('held');
      this.place();
      this.steer(e.clientX, e.clientY);
    } else {
      this.roles.set(e.pointerId, this.under(e));
      this.pedals();
    }
  }

  private move(e: PointerEvent): void {
    const role = this.roles.get(e.pointerId);
    if (role === undefined) return;
    if (role === 'stick') return this.steer(e.clientX, e.clientY);
    const next = this.under(e);
    // Between two pedals the last one stays pressed.
    if (next === null || next === role) return;
    this.roles.set(e.pointerId, next);
    this.pedals();
  }

  private up(e: PointerEvent): void {
    const role = this.roles.get(e.pointerId);
    this.roles.delete(e.pointerId);
    if (role === 'stick') this.centre();
    else this.pedals();
  }

  private under(e: PointerEvent): Role {
    const target = document.elementFromPoint(e.clientX, e.clientY);
    return target instanceof HTMLElement ? (target.dataset.role as Role | undefined) ?? null : null;
  }

  private steer(x: number, y: number): void {
    const radius = config.input.touchRadius;
    const dx = x - this.startX;
    const dy = y - this.startY;
    const far = Math.hypot(dx, dy);
    if (far > radius) {
      // The stick follows the thumb, so turning back is always one short move.
      this.startX = x - (dx / far) * radius;
      this.startY = y - (dy / far) * radius;
      this.place();
    }
    const kx = x - this.startX;
    const ky = y - this.startY;
    this.knob.style.transform = `translate(${kx}px, ${ky}px)`;
    this.input.touchStick(kx / radius, -ky / radius);
  }

  private place(): void {
    this.base.style.left = `${this.startX}px`;
    this.base.style.top = `${this.startY}px`;
  }

  private centre(): void {
    this.base.classList.remove('held');
    this.base.style.left = this.base.style.top = this.knob.style.transform = '';
    this.input.touchStick(0, 0);
  }

  private pedals(): void {
    const down = new Set(this.roles.values());
    for (const role of ['gas', 'brake', 'slide'] as const) this.held[role].classList.toggle('held', down.has(role));
    this.input.touchPedals(down.has('gas'), down.has('brake'), down.has('slide'));
  }
}

/** Android can turn the screen itself; an iPhone only gets full screen from the home screen. */
export function goFullScreen(): void {
  const page = document.documentElement;
  if (document.fullscreenElement || !page.requestFullscreen) return;
  const turn = (): unknown => (screen.orientation as unknown as { lock?: (to: string) => Promise<void> }).lock?.('landscape');
  page.requestFullscreen({ navigationUI: 'hide' }).then(turn).catch(() => { /* Riding works without it. */ });
}
