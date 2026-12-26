import type { BikeState } from '../bike/physics.ts';

/** Positions per second. */
const RATE = 20;
/** x, y, z, direction, lean, nose up. */
const VALUES = 6;
const LONGEST = 15 * 60;

/** Records where the bike was 20 times a second. */
export class GhostRecorder {
  private readonly data = new Float32Array(LONGEST * RATE * VALUES);
  private count = 0;

  start(): void {
    this.count = 0;
  }

  /** Every physics step while riding. */
  step(time: number, s: BikeState): void {
    if (time * RATE < this.count || this.count >= LONGEST * RATE) return;
    const at = this.count++ * VALUES;
    const { data } = this;
    data[at] = s.x; data[at + 1] = s.y; data[at + 2] = s.z;
    data[at + 3] = Math.atan2(2 * (s.qx * s.qz + s.qw * s.qy), 1 - 2 * (s.qx * s.qx + s.qy * s.qy));
    data[at + 4] = s.lean; data[at + 5] = s.pitch;
  }

  /** Text for localStorage. */
  save(): string {
    const bytes = new Uint8Array(this.data.buffer, 0, this.count * VALUES * 4);
    let text = '';
    for (let i = 0; i < bytes.length; i += 8192) text += String.fromCharCode(...bytes.subarray(i, i + 8192));
    return btoa(text);
  }
}

export interface GhostPose { x: number; y: number; z: number; heading: number; lean: number; pitch: number }

/** Plays a recording back. */
export class Ghost {
  private readonly data: Float32Array;
  readonly pose: GhostPose = { x: 0, y: 0, z: 0, heading: 0, lean: 0, pitch: 0 };

  private constructor(data: Float32Array) {
    this.data = data;
  }

  /** Null when the text is damaged. */
  static load(text: string): Ghost | null {
    try {
      const bytes = Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
      if (bytes.length < VALUES * 8 || bytes.length % (VALUES * 4) !== 0) return null;
      const data = new Float32Array(bytes.buffer);
      return data.every(Number.isFinite) ? new Ghost(data) : null;
    } catch {
      return null;
    }
  }

  /** Moves `pose` to where the ghost was at this time. */
  at(time: number): GhostPose {
    const { data, pose } = this;
    const last = data.length / VALUES - 1;
    const exact = Math.min(last - 1e-3, Math.max(0, time * RATE));
    const i = Math.floor(exact);
    const t = exact - i;
    const value = (k: number): number => data[i * VALUES + k]! + (data[(i + 1) * VALUES + k]! - data[i * VALUES + k]!) * t;
    pose.x = value(0); pose.y = value(1); pose.z = value(2);
    pose.lean = value(4); pose.pitch = value(5);
    const a = data[i * VALUES + 3]!;
    // The short way round.
    const turn = data[(i + 1) * VALUES + 3]! - a;
    pose.heading = a + Math.atan2(Math.sin(turn), Math.cos(turn)) * t;
    return pose;
  }
}
