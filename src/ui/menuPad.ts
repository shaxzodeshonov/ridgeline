import type { PadLike } from '../core/input.ts';
import type { Session } from '../game/session.ts';

const A = 0, B = 1, START = 9, UP = 12, DOWN = 13, LEFT = 14, RIGHT = 15;

const held = (pad: PadLike, i: number): boolean => pad.buttons[i]?.pressed ?? false;

/** Lets a gamepad work the menus. Each press counts once. */
export class MenuPad {
  private readonly was = new Map<string, boolean>();
  private readonly session: Session;

  constructor(session: Session) {
    this.session = session;
  }

  poll(pads: readonly (PadLike | null)[]): void {
    let pad: PadLike | null = null;
    for (const p of pads) if (!pad && p?.connected && p.mapping === 'standard') pad = p;
    if (!pad) return;
    const { session } = this;
    const { screens } = session;
    const x = pad.axes[0] ?? 0;
    const y = pad.axes[1] ?? 0;
    // Followed while riding too, so a brake still held at the finish does not press a button.
    const start = this.pressed('start', held(pad, START));
    const a = this.pressed('a', held(pad, A));
    const b = this.pressed('b', held(pad, B));
    const up = this.pressed('up', held(pad, UP) || y < -0.6);
    const low = this.pressed('down', held(pad, DOWN) || y > 0.6);
    const left = this.pressed('left', held(pad, LEFT) || x < -0.6);
    const right = this.pressed('right', held(pad, RIGHT) || x > 0.6);
    if (session.state === 'riding') {
      if (start) session.pause();
      return;
    }
    if (up) screens.move(-1);
    if (low) screens.move(1);
    if (left) screens.nudge(-1);
    if (right) screens.nudge(1);
    if (a) screens.press();
    else if (b || (start && session.state === 'paused')) session.escape();
  }

  private pressed(name: string, now: boolean): boolean {
    const before = this.was.get(name) ?? false;
    this.was.set(name, now);
    return now && !before;
  }
}
