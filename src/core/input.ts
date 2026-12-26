import { config } from './config.ts';

/** What the physics reads each step. One object, reused. */
export interface Controls {
  /** 0 to 1 */
  throttle: number;
  frontBrake: number;
  rearBrake: number;
  /** -1 left, +1 right */
  steer: number;
  /** -1 back, +1 forward */
  lean: number;
  /** True for exactly one physics step per press. */
  wipe: boolean;
  shiftUp: boolean;
  shiftDown: boolean;
  checkpoint: boolean;
  restart: boolean;
}

export function createControls(): Controls {
  return {
    throttle: 0, frontBrake: 0, rearBrake: 0, steer: 0, lean: 0,
    wipe: false, shiftUp: false, shiftDown: false, checkpoint: false, restart: false,
  };
}

/** The parts of the browser Gamepad we use, so tests can pass plain objects. */
export interface PadLike {
  readonly connected: boolean;
  readonly mapping: string;
  readonly axes: readonly number[];
  readonly buttons: readonly { readonly pressed: boolean; readonly value: number }[];
}

type PressAction = 'wipe' | 'shiftUp' | 'shiftDown' | 'checkpoint' | 'restart';

const PRESS_KEYS: ReadonlyMap<string, PressAction> = new Map([
  ['KeyF', 'wipe'], ['KeyE', 'shiftUp'], ['KeyQ', 'shiftDown'], ['KeyC', 'checkpoint'], ['KeyR', 'restart'],
]);
const HELD_KEYS = new Set(['KeyW', 'KeyS', 'KeyA', 'KeyD', 'Space', 'ArrowUp', 'ArrowDown']);

/** Standard gamepad layout: https://w3c.github.io/gamepad/#remapping */
const PAD = { A: 0, X: 2, Y: 3, LB: 4, RB: 5, LT: 6, RT: 7 } as const;

/** Rescaled so the value still starts at 0 just outside the dead zone. */
export function applyDeadzone(value: number, deadzone: number): number {
  const size = Math.abs(value);
  if (size <= deadzone) return 0;
  return Math.sign(value) * Math.min(1, (size - deadzone) / (1 - deadzone));
}

function stronger(a: number, b: number): number {
  return Math.abs(a) >= Math.abs(b) ? a : b;
}

/**
 * Merges keyboard, gamepad and on-screen controls. Ramps and hold timers advance in `step`, on physics
 * time, so the same presses give the same result at any frame rate.
 */
export class Input {
  readonly controls = createControls();
  padConnected = false;

  private readonly held = new Set<string>();
  /** Presses waiting for the next physics step, so a quick tap is never lost. */
  private readonly pending: Record<PressAction, boolean> = {
    wipe: false, shiftUp: false, shiftDown: false, checkpoint: false, restart: false,
  };
  private keySteer = 0;

  private touchSteer = 0;
  private touchLean = 0;
  private touchThrottle = 0;
  private touchFrontBrake = 0;
  private touchRearBrake = 0;

  private padThrottle = 0;
  private padFrontBrake = 0;
  private padRearBrake = 0;
  private padSteer = 0;
  private padLean = 0;
  private padX = false;
  private padLB = false;
  private padRB = false;
  private padY = false;
  private yHeldSeconds = 0;
  private yUsed = false;

  /** A tap on an on-screen button. */
  press(action: PressAction): void {
    this.pending[action] = true;
  }

  /** The thumb stick, -1 to 1 each way. Up is positive. */
  touchStick(x: number, y: number): void {
    const { stickDeadzone, touchSteerCurve, touchLeanDeadzone } = config.input;
    const steer = applyDeadzone(x, stickDeadzone);
    this.touchSteer = Math.sign(steer) * Math.abs(steer) ** touchSteerCurve;
    this.touchLean = applyDeadzone(y, touchLeanDeadzone);
  }

  /** Slide is the rear brake alone. */
  touchPedals(gas: boolean, brake: boolean, slide: boolean): void {
    this.touchThrottle = gas ? 1 : 0;
    this.touchFrontBrake = brake ? config.input.touchFrontBrake : 0;
    this.touchRearBrake = brake || slide ? 1 : 0;
  }

  /** Returns true when the game uses this key. */
  keyDown(code: string): boolean {
    const press = PRESS_KEYS.get(code);
    if (press) {
      if (!this.held.has(code)) this.pending[press] = true;
      this.held.add(code);
      return true;
    }
    if (!HELD_KEYS.has(code)) return false;
    this.held.add(code);
    return true;
  }

  keyUp(code: string): void {
    this.held.delete(code);
  }

  /** False while a menu is open, so its keys work the menu instead. */
  enabled = true;

  /** Forgets every press that no step has used yet. */
  clear(): void {
    this.releaseAll();
    for (const key of Object.keys(this.pending) as PressAction[]) this.pending[key] = false;
  }

  /** Call when the window loses focus, or keys stay stuck down. */
  releaseAll(): void {
    this.held.clear();
    this.touchStick(0, 0);
    this.touchPedals(false, false, false);
  }

  /** Call once per frame with navigator.getGamepads(). */
  pollGamepads(pads: readonly (PadLike | null)[]): void {
    let pad: PadLike | null = null;
    for (let i = 0; i < pads.length; i++) {
      const candidate = pads[i];
      if (candidate?.connected && candidate.mapping === 'standard') {
        pad = candidate;
        break;
      }
    }

    this.padConnected = pad !== null;
    const { stickDeadzone, triggerDeadzone } = config.input;
    this.padThrottle = applyDeadzone(pad?.buttons[PAD.RT]?.value ?? 0, triggerDeadzone);
    this.padFrontBrake = applyDeadzone(pad?.buttons[PAD.LT]?.value ?? 0, triggerDeadzone);
    this.padRearBrake = pad?.buttons[PAD.A]?.pressed ? 1 : 0;
    this.padSteer = applyDeadzone(pad?.axes[0] ?? 0, stickDeadzone);
    // Stick up reads as -1 in browsers; up means lean forward here.
    this.padLean = applyDeadzone(-(pad?.axes[1] ?? 0), stickDeadzone);

    const x = pad?.buttons[PAD.X]?.pressed ?? false;
    const lb = pad?.buttons[PAD.LB]?.pressed ?? false;
    const rb = pad?.buttons[PAD.RB]?.pressed ?? false;
    const y = pad?.buttons[PAD.Y]?.pressed ?? false;
    if (x && !this.padX) this.pending.wipe = true;
    if (lb && !this.padLB) this.pending.shiftDown = true;
    if (rb && !this.padRB) this.pending.shiftUp = true;
    if (y && !this.padY) {
      this.yHeldSeconds = 0;
      this.yUsed = false;
    }
    // A short Y press only counts as "checkpoint" once released; holding restarts.
    // Unplugging the pad is not a release.
    if (!y && this.padY && !this.yUsed && pad) this.pending.checkpoint = true;
    this.padX = x;
    this.padLB = lb;
    this.padRB = rb;
    this.padY = y;
  }

  /** Call at the start of every physics step. */
  step(dt: number): Controls {
    const { held, controls, pending } = this;

    const target = (held.has('KeyD') ? 1 : 0) - (held.has('KeyA') ? 1 : 0);
    const { steerRampMs, steerReturnMs, steerCurve } = config.input;
    // Letting go or changing sides is quick, turning further is slow.
    const ramp = (this.keySteer * target > 0 || this.keySteer === 0 ? steerRampMs : steerReturnMs) / 1000;
    const maxChange = ramp > 0 ? dt / ramp : 2;
    const goal = this.keySteer * target < 0 ? 0 : target;
    const change = goal - this.keySteer;
    this.keySteer = Math.abs(change) <= maxChange
      ? goal
      : this.keySteer + Math.sign(change) * maxChange;
    const keySteer = Math.sign(this.keySteer) * Math.abs(this.keySteer) ** steerCurve;

    if (this.padY && !this.yUsed) {
      this.yHeldSeconds += dt;
      if (this.yHeldSeconds >= config.input.holdToRestartMs / 1000) {
        pending.restart = true;
        this.yUsed = true;
      }
    }

    controls.throttle = Math.max(held.has('KeyW') ? 1 : 0, this.padThrottle, this.touchThrottle);
    controls.frontBrake = Math.max(held.has('KeyS') ? 1 : 0, this.padFrontBrake, this.touchFrontBrake);
    controls.rearBrake = Math.max(held.has('Space') ? 1 : 0, this.padRearBrake, this.touchRearBrake);
    controls.steer = stronger(stronger(keySteer, this.padSteer), this.touchSteer);
    controls.lean = stronger(
      (held.has('ArrowUp') ? 1 : 0) - (held.has('ArrowDown') ? 1 : 0),
      stronger(this.padLean, this.touchLean),
    );

    controls.wipe = pending.wipe;
    controls.shiftUp = pending.shiftUp;
    controls.shiftDown = pending.shiftDown;
    controls.checkpoint = pending.checkpoint;
    controls.restart = pending.restart;
    pending.wipe = false;
    pending.shiftUp = false;
    pending.shiftDown = false;
    pending.checkpoint = false;
    pending.restart = false;
    return controls;
  }
}

/** Connects an Input to the page. */
export function attachKeyboard(input: Input, target: Window): void {
  target.addEventListener('keydown', (event) => {
    // Leave browser shortcuts (Ctrl+R) and typing in the debug panel alone.
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    if (!input.enabled || event.target instanceof HTMLInputElement) return;
    if (input.keyDown(event.code)) event.preventDefault();
  });
  target.addEventListener('keyup', (event) => input.keyUp(event.code));
  target.addEventListener('blur', () => input.releaseAll());
}
