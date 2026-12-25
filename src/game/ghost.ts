/** Your best run, stored as 20 positions a second. */
export const GHOST_HZ = 20;
/** x, y, z, heading and lean, in centimetres and thousandths of a radian. */
const VALUES = 5;
/** Longer runs than this are not kept as a ghost. */
const MAX_SECONDS = 900;

export interface GhostPose { x: number; y: number; z: number; heading: number; lean: number }

/** Never -0, which would not survive being written as text. */
const whole = (v: number): number => Math.round(v) || 0;

export class GhostRecorder {
  data: number[] = [];
  private wait = 0;

  clear(): void {
    this.data.length = 0;
    this.wait = 0;
  }

  step(pose: GhostPose, seconds: number): void {
    this.wait -= seconds;
    if (this.wait > 1e-9 || this.data.length >= MAX_SECONDS * GHOST_HZ * VALUES) return;
    this.wait += 1 / GHOST_HZ;
    this.data.push(whole(pose.x * 100), whole(pose.y * 100), whole(pose.z * 100), whole(pose.heading * 1000), whole(pose.lean * 1000));
  }
}

/** Differences between neighbours are small numbers, so the text is a third of the size. */
export function packGhost(data: readonly number[]): string {
  return data.map((v, i) => (i < VALUES ? v : v - data[i - VALUES]!).toString(36)).join(',');
}
export function unpackGhost(text: string): number[] | null {
  const data: number[] = [];
  for (const [i, part] of text.split(',').entries()) {
    const v = parseInt(part, 36);
    if (!Number.isFinite(v)) return null;
    data.push(i < VALUES ? v : v + data[i - VALUES]!);
  }
  return data.length >= VALUES && data.length % VALUES === 0 ? data : null;
}

/** Where the ghost is at a time. Returns false once its run is over. */
export function ghostAt(data: readonly number[], seconds: number, out: GhostPose): boolean {
  const frames = data.length / VALUES;
  const at = Math.max(0, seconds * GHOST_HZ);
  const i = Math.floor(at);
  if (i >= frames - 1) return false;
  const t = at - i;
  const a = i * VALUES;
  const b = a + VALUES;
  const between = (k: number): number => data[a + k]! + (data[b + k]! - data[a + k]!) * t;
  // A crash puts the bike back at its checkpoint. Jump there instead of flying.
  const far = Math.hypot(data[b]! - data[a]!, data[b + 2]! - data[a + 2]!) > 400;
  const pick = far ? (k: number): number => data[a + k]! : between;
  out.x = pick(0) / 100; out.y = pick(1) / 100; out.z = pick(2) / 100;
  let turn = data[b + 3]! - data[a + 3]!;
  if (turn > 3142) turn -= 6283; else if (turn < -3142) turn += 6283;
  out.heading = (data[a + 3]! + (far ? 0 : turn * t)) / 1000;
  out.lean = pick(4) / 1000;
  return true;
}
