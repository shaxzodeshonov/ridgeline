/** npm run sounds:play   Plays the game's sound in a real browser and measures what comes out. */
import { launchChrome, openGame, serveBuild } from './shared.ts';

const server = await serveBuild('sound');
const browser = await launchChrome(true);
try {
  const page = await browser.newPage();
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto(`${server.url}?audio`);
  await page.click('#go');
  await page.waitForFunction(() => document.querySelector('#note')!.textContent !== 'Browsers need a click before any sound.');
  console.log(await page.textContent('#note'));
  const setSlider = (id: string, value: number): Promise<void> => page.evaluate(([i, v]) => {
    document.querySelector<HTMLInputElement>(`#${i}`)!.value = String(v);
  }, [id, value] as const);
  for (const [rpm, load] of [[1800, 0], [5000, 0], [5000, 1], [10500, 1]] as const) {
    await setSlider('rpm', rpm);
    await setSlider('load', load);
    await page.waitForTimeout(500);
    const bar = await page.evaluate(() => {
      // Width of the coloured part of the meter.
      const canvas = document.querySelector<HTMLCanvasElement>('#meter')!;
      const data = canvas.getContext('2d')!.getImageData(0, 2, 520, 1).data;
      let width = 0;
      while (width < 520 && data[width * 4]! > 40) width++;
      return width;
    });
    const db = Math.round((bar / 520 - 1) * 60);
    console.log(`rpm ${rpm}, load ${load}: ${db} dB`);
    if (db < -45 || db >= 0) errors.push(`rpm ${rpm} load ${load} is ${db < -45 ? 'silent' : 'too loud'}`);
  }
  await page.waitForFunction(() => document.querySelector('#check')!.textContent!.includes('skid'));
  const check = (await page.textContent('#check'))!;
  if (check.includes('CLICKS')) errors.push('a loop clicks in the browser');
  await page.close();

  // The game itself still opens.
  const game = await browser.newPage();
  // WebGL 2, because WebGPU on a software graphics chip reports errors of its own.
  await openGame(game, `${server.url}?webgl`);
  if (errors.length) throw new Error(errors.join('\n'));
  console.log('Sound works.');
} finally {
  await browser.close();
  await server.close();
}
