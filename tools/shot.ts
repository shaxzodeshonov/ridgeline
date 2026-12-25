/**
 * npm run shot                      every screenshot, seed 1
 * npm run shot -- trail-forest --seed 7 --webgl
 * npm run shot -- --small             half size, for computers without a graphics card
 * Each picture is taken twice in separate tabs and must match. The only difference
 * allowed is GPU rounding: one brightness level, on at most 1 pixel in 10,000.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import type { Browser } from '@playwright/test';
import type {} from '../src/debug/hooks.ts';
import { shots } from '../src/debug/shots.ts';
import { trailShots } from '../src/debug/trailShots.ts';
import { launchChrome, openGame, serveBuild, VIEWPORT } from './shared.ts';

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { seed: { type: 'string', default: '1' }, webgl: { type: 'boolean', default: false },
    small: { type: 'boolean', default: false } },
});
const names = positionals.length > 0 ? positionals : [...Object.keys(trailShots), ...Object.keys(shots)];

async function capture(browser: Browser, url: string): Promise<{ image: Buffer; gpu: string }> {
  const page = await browser.newPage({ viewport: values.small ? { width: 960, height: 540 } : VIEWPORT, deviceScaleFactor: 1 });
  try {
    await openGame(page, url);
    return { image: await page.screenshot(), gpu: await page.evaluate(() => window.ridgeline.gpuName) };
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
  const waiting = [...names];
  const shoot = async (name: string): Promise<void> => {
    const url = `${server.url}?shot=${encodeURIComponent(name)}&seed=${values.seed}${values.webgl ? '&webgl' : ''}`;
    const [first, second] = await Promise.all([capture(browser, url), capture(browser, url)]);
    const file = `shots/${name}-seed${values.seed}${values.webgl ? '-webgl' : ''}.png`;
    writeFileSync(file, first.image);
    const { pixels, most, total } = await compare(browser, first.image, second.image);
    const same = most <= 1 && pixels <= total / 10_000;
    const note = pixels > 0 ? `, ${pixels} pixels differ by up to ${most}` : '';
    console.log(`${same ? 'ok     ' : 'DIFFERS'} ${file}  [${first.gpu}]${note}`);
    if (!same) {
      writeFileSync(file.replace('.png', '-second.png'), second.image);
      process.exitCode = 1;
    }
  };
  // Two shots at a time. More would make them fight over the graphics chip.
  const worker = async (): Promise<void> => {
    for (let name = waiting.shift(); name !== undefined; name = waiting.shift()) await shoot(name);
  };
  await Promise.all([worker(), worker()]);
} finally {
  await browser.close();
  await server.close();
}
