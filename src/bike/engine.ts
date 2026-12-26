import { config } from '../core/config.ts';

export const GEAR_COUNT = 5;
const TO_RPM = 60 / (Math.PI * 2);
/** Short memory so the needle and the sound never jump in one step. */
const RPM_SMOOTHING = 0.03;
const MIN_SECONDS_IN_GEAR = 0.3;

export function gearRatio(gear: number): number {
  const e = config.engine;
  switch (gear) {
    case 1: return e.gear1;
    case 2: return e.gear2;
    case 3: return e.gear3;
    case 4: return e.gear4;
    default: return e.gear5;
  }
}

/** Full-throttle torque in N·m: a hill with its top at peakRpm. */
export function engineTorque(rpm: number): number {
  const e = config.engine;
  const below = rpm < e.peakRpm;
  const span = below ? e.peakRpm - e.idleRpm : e.limitRpm - e.peakRpm;
  const share = below ? e.idleTorqueShare : e.limitTorqueShare;
  const away = Math.min(1, Math.abs(rpm - e.peakRpm) / Math.max(1, span));
  return e.peakTorque * (1 - (1 - share) * away * away);
}

/** Engine, clutch and gearbox. The rear wheel itself is turned by the physics step. */
export class Engine {
  gear = 1;
  rpm = config.engine.idleRpm;
  /** Results of the last `update`: torque at the wheel, and the inertia that turns with it. */
  wheelTorque = 0;
  wheelInertia = config.engine.wheelInertia;

  private cutSeconds = 0;
  private secondsInGear = 0;
  /** True while the rev limiter cuts the engine. */
  limiting = false;

  reset(): void {
    this.gear = 1;
    this.rpm = config.engine.idleRpm;
    this.wheelTorque = 0;
    this.wheelInertia = config.engine.wheelInertia;
    this.cutSeconds = 0;
    this.secondsInGear = 0;
    this.limiting = false;
  }

  /**
   * `wheelSpin` is the rear wheel in rad/s, `groundSpin` what it would be without wheelspin.
   * `power` below 1 is the rider easing off. `clutchIn` disconnects the engine.
   */
  update(throttle: number, power: number, wheelSpin: number, groundSpin: number, grounded: boolean,
    clutchIn: boolean, shiftUp: boolean, shiftDown: boolean, dt: number): void {
    const e = config.engine;
    this.secondsInGear += dt;
    if (this.cutSeconds > 0) this.cutSeconds -= dt;

    if (e.automaticGears >= 0.5) this.shiftAutomatically(throttle, wheelSpin, groundSpin, grounded);
    else if (shiftUp) this.shiftTo(this.gear + 1);
    else if (shiftDown) this.shiftTo(this.gear - 1);

    const ratio = gearRatio(this.gear);
    const wheelRpm = Math.max(0, wheelSpin * ratio * TO_RPM);
    // Below this rpm the clutch slips, so the engine never stalls.
    const slipRpm = e.idleRpm + throttle * (e.clutchRpm - e.idleRpm);
    const connected = !clutchIn && wheelRpm >= slipRpm;
    const targetRpm = clutchIn ? e.idleRpm : Math.max(slipRpm, wheelRpm);
    this.rpm += (targetRpm - this.rpm) * (1 - Math.exp(-dt / RPM_SMOOTHING));

    if (wheelRpm > e.limitRpm) this.limiting = true;
    else if (wheelRpm < e.limitRpm - 250) this.limiting = false;

    let torque = 0;
    if (!clutchIn && this.cutSeconds <= 0) {
      const pull = this.limiting ? 0 : throttle * power * engineTorque(Math.max(slipRpm, wheelRpm));
      const braking = connected ? (1 - throttle) * e.engineBrake * (wheelRpm / e.limitRpm) : 0;
      torque = pull - braking;
    }
    this.wheelTorque = torque * ratio;
    this.wheelInertia = e.wheelInertia + (connected ? e.crankInertia * ratio * ratio : 0);
  }

  private shiftAutomatically(throttle: number, wheelSpin: number, groundSpin: number, grounded: boolean): void {
    if (!grounded || this.secondsInGear < MIN_SECONDS_IN_GEAR) return;
    const e = config.engine;
    const ratio = gearRatio(this.gear);
    const groundRpm = groundSpin * ratio * TO_RPM;
    if (this.gear < GEAR_COUNT && wheelSpin * ratio * TO_RPM > e.upshiftRpm) {
      // Wheelspin alone must not run up through the gears.
      const nextRpm = groundSpin * gearRatio(this.gear + 1) * TO_RPM;
      if (nextRpm > e.downshiftRpm * 1.08) this.shiftTo(this.gear + 1);
    } else if (this.gear > 1 && groundRpm < e.downshiftRpm) {
      // Off the throttle it waits longer, so a slide or a slow corner is not full of shifts.
      if (throttle > 0.1 || groundRpm < e.downshiftRpm * 0.8) this.shiftTo(this.gear - 1);
    }
  }

  private shiftTo(gear: number): void {
    if (gear < 1 || gear > GEAR_COUNT) return;
    this.gear = gear;
    this.cutSeconds = config.engine.shiftCutMs / 1000;
    this.secondsInGear = 0;
  }
}
