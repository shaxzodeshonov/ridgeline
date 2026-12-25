/** Measurements on raw samples, shared by the command line check, the tests and the audio test page. */

/**
 * How much the jump from the last sample to the first stands out from normal movement.
 * About 1 is seamless; over CLICK_LIMIT you would hear a tick on every repeat.
 */
export function seamClick(samples: ArrayLike<number>): number {
  const n = samples.length;
  if (n < 16) return Infinity;
  // Bend, not slope: a loud low note may move fast, but it never turns a corner.
  const bend = (i: number): number =>
    Math.abs(samples[(i + 1) % n]! - 2 * samples[i % n]! + samples[(i + n - 1) % n]!);
  const seam = Math.max(bend(n - 2), bend(n - 1), bend(0), bend(1));
  // Compared with the busiest 1% of the sound itself.
  const step = Math.max(1, Math.floor(n / 20000));
  const normal: number[] = [];
  for (let i = 2; i < n - 2; i += step) normal.push(bend(i));
  normal.sort((a, b) => a - b);
  const usual = normal[Math.floor(normal.length * 0.99)]!;
  return seam / Math.max(usual, 1e-5);
}
export const CLICK_LIMIT = 1.5;

/** Rpm of a single-cylinder four-stroke, which fires once every two turns. 0 when no rhythm is found. */
export function measureRpm(samples: ArrayLike<number>, rate: number, lowest = 1200, highest = 13000): number {
  const n = samples.length;
  const shortest = Math.floor((120 / highest) * rate);
  const longest = Math.min(Math.ceil((120 / lowest) * rate), n - 1);
  const stride = Math.max(1, Math.floor(n / 24000));
  let energy = 0;
  for (let i = 0; i < n; i += stride) energy += samples[i]! ** 2;
  if (energy === 0) return 0;
  // It is a loop, so it wraps round.
  const match = (lag: number): number => {
    let sum = 0;
    for (let i = 0; i < n; i += stride) sum += samples[i]! * samples[(i + lag) % n]!;
    return sum / energy;
  };
  const scores = new Float64Array(longest + 2);
  let best = 0;
  for (let lag = shortest; lag <= longest; lag++) best = Math.max(best, scores[lag] = match(lag));
  if (best < 0.2) return 0;
  // Two or three firings later matches just as well, so take the first strong peak.
  for (let lag = shortest + 1; lag < longest; lag++) {
    const [a, b, c] = [scores[lag - 1]!, scores[lag]!, scores[lag + 1]!];
    if (b < best * 0.9 || b < a || b < c) continue;
    const between = (a - c) / (2 * (a - 2 * b + c) || 1);
    return (120 * rate) / (lag + between);
  }
  return 0;
}

export function peak(samples: ArrayLike<number>): number {
  let most = 0;
  for (let i = 0; i < samples.length; i++) most = Math.max(most, Math.abs(samples[i]!));
  return most;
}
