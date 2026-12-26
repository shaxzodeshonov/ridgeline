/**
 * npm run perf                  10 seconds at 1920x1080 in a real Chrome window
 * npm run perf -- --seconds 20 --webgl
 * npm run perf -- --from 6       starts at checkpoint 6
 * npm run perf -- --quality low  also medium; the budget belongs to high
 * npm run perf -- --off shadows  what a part costs: shadows, ao, bloom, plants or trees
 * Leave the window alone while it runs. Compares against the budget in ROADMAP.md.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import type {} from '../src/debug/hooks.ts';
import { launchChrome, openGame, serveBuild, VIEWPORT } from './shared.ts';

const { values } = parseArgs({
  options: { seconds: { type: 'string', default: '10' }, webgl: { type: 'boolean', default: false }, from: { type: 'string', default: '0' }, quality: { type: 'string', default: 'high' }, off: { type: 'string', default: '' } },
});
const seconds = Number(values.seconds);
if (!(seconds > 0 && seconds <= 240)) throw new Error('--seconds must be from 1 to 240.');

const server = await serveBuild('perf');
const browser = await launchChrome(false);
try {
  const page = await browser.newPage({ viewport: VIEWPORT, deviceScaleFactor: 1 });
  await openGame(page, `${server.url}?perf&from=${encodeURIComponent(values.from!)}&quality=${values.quality}&off=${values.off}${values.webgl ? '&webgl' : ''}`);
  // Let shader compilation and page loading settle before measuring.
  await page.waitForTimeout(2000);
  const result = await page.evaluate(async (duration) => {
    const game = window.ridgeline;
    const loop = game.loop!;
    const all = [game.frameMs!, game.physicsMs!, game.cpuMs!, game.gpuMs!];
    for (const stats of all) stats.reset();
    game.freezes.length = 0;
    const steps = loop.stepCount;
    const dropped = loop.droppedSeconds;
    const began = performance.now();
    await new Promise((resolve) => setTimeout(resolve, duration * 1000));
    const elapsed = (performance.now() - began) / 1000;
    const [frame, physics, cpu, gpu] = all.map((s) => ({
      median: s.percentile(0.5), p95: s.percentile(0.95), p99: s.percentile(0.99), samples: s.count,
    }));
    return {
      graphics: game.gpuName,
      physicsHz: (loop.stepCount - steps) / elapsed,
      freezes: game.freezes.map((f) => ({ atSeconds: (f.at - began) / 1000, ms: f.ms })),
      droppedSeconds: loop.droppedSeconds - dropped,
      frame, physics, cpu, gpu,
      drawCalls: game.render!.drawCalls,
      triangles: game.render!.triangles,
    };
  }, seconds);

  const ms = (value: number | undefined): string => `${(value ?? 0).toFixed(2)} ms`;
  // 16.6 ms budget plus screen-refresh jitter: a perfect 60 Hz screen reads 16.7.
  const checks: [string, string, boolean][] = [
    ['physics rate', `${result.physicsHz.toFixed(1)} Hz`, Math.abs(result.physicsHz - 120) < 1],
    ['frame time p95', ms(result.frame?.p95), (result.frame?.p95 ?? 99) <= 17.2],
    ['physics time p95', ms(result.physics?.p95), (result.physics?.p95 ?? 99) < 2],
    ['draw calls', String(result.drawCalls), result.drawCalls <= 300],
    ['triangles', String(result.triangles), result.triangles <= 2_500_000],
  ];
  console.log(`graphics: ${result.graphics}, quality ${values.quality}, from checkpoint ${values.from}${values.webgl ? ', WebGL 2' : ''}${values.off ? `, without ${values.off}` : ''}`);
  for (const [name, value, ok] of checks) console.log(`${ok ? 'ok  ' : 'OVER'} ${name.padEnd(17)} ${value}`);
  console.log(`     frame median     ${ms(result.frame?.median)}, p99 ${ms(result.frame?.p99)}`);
  console.log(`     CPU work p95     ${ms(result.cpu?.p95)}, median ${ms(result.cpu?.median)}`);
  console.log(`     GPU work p95     ${result.gpu?.samples ? `${ms(result.gpu.p95)}, median ${ms(result.gpu.median)}` : 'not available'}`);
  console.log(`     dropped time     ${result.droppedSeconds.toFixed(3)} s`);

  for (const f of result.freezes) console.log(`     FREEZE           ${ms(f.ms)}, ${f.atSeconds.toFixed(1)} s into the run`);

  mkdirSync('perf', { recursive: true });
  writeFileSync('perf/latest.json', JSON.stringify(result, null, 2));
  if (checks.some(([, , ok]) => !ok)) process.exitCode = 1;
} finally {
  await browser.close();
  await server.close();
}
