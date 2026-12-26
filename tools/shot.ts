/**
 * npm run shot                      every screenshot, seed 1
 * npm run shot -- cube-auto --seed 7 --webgl
 * npm run shot -- ridge-ride --look  one quick picture without the repeat check
 * Each picture is taken twice, in two pages and in opposite order, and must match. The only difference
 * allowed is GPU rounding: one brightness level, on at most 1 pixel in 10,000.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import type { Browser } from '@playwright/test';
import type {} from '../src/debug/hooks.ts';
import { shots } from '../src/debug/shots.ts';
import { launchChrome, openGame, serveBuild, VIEWPORT } from './shared.ts';

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { seed: { type: 'string', default: '1' }, webgl: { type: 'boolean', default: false }, look: { type: 'boolean', default: false }, quality: { type: 'string', default: 'high' } },
});
const names = positionals.length > 0 ? positionals : Object.keys(shots);

/** One page takes every picture without reloading, so shaders are built only once. */
async function captureAll(browser: Browser, url: string, order: readonly string[]): Promise<{ images: Map<string, Buffer>; gpu: string }> {
  const page = await browser.newPage({ viewport: VIEWPORT, deviceScaleFactor: 1 });
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
  const images = new Map<string, Buffer>();
  try {
    await openGame(page, `${url}?shot=${encodeURIComponent(order[0]!)}&seed=${values.seed}&quality=${values.quality}${values.webgl ? '&webgl' : ''}`);
    for (const [i, name] of order.entries()) {
      if (i > 0) await page.evaluate((n) => window.ridgeline.shoot!(n), name);
      images.set(name, await page.screenshot());
      if (errors.length > 0) throw new Error(`${name}\n  ${errors.join('\n  ')}`);
    }
    return { images, gpu: await page.evaluate(() => window.ridgeline.gpuName) };
  } finally {
    await page.close();
  }
}

/** Counts differing pixels and the largest difference, using the browser to decode. */
async function compare(browser: Browser, a: Buffer, b: Buffer): Promise<{ pixels: number; most: number; total: number }> {
  if (a.equals(b)) return { pixels: 0, most: 0, total: 1 };
  const page = await browser.newPage();
  try {
    return await page.evaluate(async ([first, second]) => {
      const load = async (base64: string): Promise<Uint8ClampedArray> => {
        const image = new Image();
        image.src = 'data:image/png;base64,' + base64;
        await image.decode();
        const context = new OffscreenCanvas(image.width, image.height).getContext('2d')!;
        context.drawImage(image, 0, 0);
        return context.getImageData(0, 0, image.width, image.height).data;
      };
      const [x, y] = [await load(first!), await load(second!)];
      let pixels = 0;
      let most = 0;
      for (let i = 0; i < x.length; i += 4) {
        const d = Math.max(Math.abs(x[i]! - y[i]!), Math.abs(x[i + 1]! - y[i + 1]!), Math.abs(x[i + 2]! - y[i + 2]!));
        if (d > 0) pixels++;
        most = Math.max(most, d);
      }
      return { pixels, most, total: x.length / 4 };
    }, [a.toString('base64'), b.toString('base64')]);
  } finally {
    await page.close();
  }
}

const server = await serveBuild('shot');
const browser = await launchChrome(true);
try {
  mkdirSync('shots', { recursive: true });
  const fileOf = (name: string): string => `shots/${name}-seed${values.seed}${values.quality === 'high' ? '' : `-${values.quality}`}${values.webgl ? '-webgl' : ''}.png`;
  // The second page goes backwards, which also proves that no picture depends on the one before it.
  const [first, second] = await Promise.all([
    captureAll(browser, server.url, names),
    values.look ? null : captureAll(browser, server.url, [...names].reverse()),
  ]);
  console.log(`graphics: ${first.gpu}${second ? '' : ', quick look without the repeat check'}`);
  for (const name of names) {
    const file = fileOf(name);
    const image = first.images.get(name)!;
    writeFileSync(file, image);
    if (!second) {
      console.log(`looked  ${file}`);
      continue;
    }
    const again = second.images.get(name)!;
    const { pixels, most, total } = await compare(browser, image, again);
    const same = most <= 1 && pixels <= total / 10_000;
    console.log(`${same ? 'ok     ' : 'DIFFERS'} ${file}${pixels > 0 ? `, ${pixels} pixels differ by up to ${most}` : ''}`);
    if (!same) {
      writeFileSync(file.replace('.png', '-second.png'), again);
      process.exitCode = 1;
    }
  }
} finally {
  await browser.close();
  await server.close();
}
