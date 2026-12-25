/**
 * npm run play            clicks through the whole game in a real browser: menu, start, pause, restart,
 *                         crash, finish, results, saved best time, settings
 * npm run play -- --keep  also writes a picture of every screen to shots/ui
 */
import { mkdirSync } from 'node:fs';
import { parseArgs } from 'node:util';
import type {} from '../src/debug/hooks.ts';
import { launchChrome, openGame, serveBuild } from './shared.ts';

const { values } = parseArgs({ options: { keep: { type: 'boolean', default: false } } });
const server = await serveBuild('play');
const browser = await launchChrome(true);
let failed = 0;
const check = (name: string, ok: boolean, note = ''): void => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${note ? `  (${note})` : ''}`);
  if (!ok) failed++;
};
try {
  const page = await browser.newPage({ viewport: { width: 640, height: 360 } });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  // Low, because this checks the steps and not the picture.
  const url = `${server.url}?webgl&quality=low`;
  await openGame(page, url);
  const visible = (name: string): Promise<boolean> => page.isVisible(`.panel.${name}`);
  const keep = async (name: string): Promise<void> => {
    if (!values.keep) return;
    mkdirSync('shots/ui', { recursive: true });
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.waitForTimeout(700);
    await page.screenshot({ path: `shots/ui/${name}.png` });
    await page.setViewportSize({ width: 640, height: 360 });
  };
  const time = async (): Promise<number> => {
    const [m, s] = (await page.textContent('.hud .time'))!.split(':');
    return Number(m) * 60 + Number(s);
  };

  check('menu opens', await visible('menu'));
  await keep('menu');
  await page.click('text=Settings');
  check('settings open', await visible('settings'));
  await keep('settings');
  await page.locator('.settings input[type=range]').first().fill('0.3');
  await page.keyboard.press('Escape');
  check('Esc goes back to the menu', await visible('menu'));

  await page.click('text=Ride');
  check('menu closes on Ride', !(await visible('menu')));
  await page.waitForFunction(() => document.querySelector('.count')!.textContent === '3' || document.querySelector('.count')!.textContent === '2');
  await keep('countdown');
  await page.keyboard.down('KeyW');
  await page.waitForFunction(() => window.ridgeline.sim!.current.speed > 4, undefined, { timeout: 60_000 });
  check('W moves the bike and the clock runs', (await time()) > 0, `${await time()} s`);
  await keep('riding');

  await page.keyboard.press('Escape');
  const stopped = await time();
  await page.waitForTimeout(600);
  check('pause stops the clock', (await visible('pause')) && (await time()) === stopped);
  await keep('pause');
  await page.keyboard.press('Escape');
  check('Esc resumes', !(await visible('pause')));

  // Counts game time, because this computer may draw slowly.
  const taken = await page.evaluate(async () => {
    const { sim, loop } = window.ridgeline;
    dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyR' }));
    dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyR' }));
    while (!sim!.jumped && sim!.current.speed > 0.01) await new Promise(requestAnimationFrame);
    const began = loop!.stepCount;
    dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyW' }));
    while (sim!.current.throttle === 0) await new Promise(requestAnimationFrame);
    return (loop!.stepCount - began) / 120;
  });
  check('restart takes under a second', taken < 1, `${taken.toFixed(2)} s of game time`);

  // Full throttle without steering ends in a tree. Stepped by hand, because slow computers would need minutes.
  const crash = await page.evaluate(async () => {
    const { sim } = window.ridgeline;
    const frame = (): Promise<unknown> => new Promise(requestAnimationFrame);
    const push = { throttle: 1, frontBrake: 0, rearBrake: 0, steer: 0, lean: 0, wipe: false, shiftUp: false, shiftDown: false, checkpoint: false, restart: false };
    sim!.goTo(8);
    for (let i = 0; i < 40 * 120 && !sim!.crashed; i++) sim!.step(push, 1 / 120);
    const crashed = sim!.crashed;
    const until = performance.now() + 60_000;
    while (sim!.crashed && performance.now() < until) await frame();
    return { crashed, back: !sim!.crashed && sim!.checkpoint === 8, reason: sim!.crashReason };
  });
  check('a crash puts you back at the checkpoint', crash.crashed && crash.back, crash.reason);

  await page.evaluate(() => {
    window.ridgeline.autopilot = true;
    window.ridgeline.sim!.goTo(9);
  });
  await page.waitForFunction(() => !document.querySelector<HTMLElement>('.panel.results')!.hidden, undefined, { timeout: 150_000 });
  check('the finish shows results', /\d:\d\d\.\d\d/.test((await page.textContent('.results .final'))!), (await page.textContent('.results .final'))!);
  check('ten split times', (await page.locator('.results .splits tr').count()) === 10);
  await keep('results');
  // R just after the line starts a new run, and the old results must not cover it.
  const covered = await page.evaluate(async () => {
    const { sim, loop } = window.ridgeline;
    const frame = (): Promise<unknown> => new Promise(requestAnimationFrame);
    [...document.querySelectorAll('button')].find((b) => b.textContent === 'Ride again')!.click();
    const since = async (seconds: number): Promise<void> => { const from = loop!.stepCount; while (loop!.stepCount - from < seconds * 120) await frame(); };
    await since(3.2);
    sim!.goTo(9);
    const split = document.querySelector('.hud .time')!;
    let last = '';
    do { last = split.textContent!; await since(0.1); } while (split.textContent !== last);
    dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyR' }));
    dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyR' }));
    await since(2.5);
    const shown = !document.querySelector<HTMLElement>('.panel.results')!.hidden;
    return shown;
  });
  check('R after the finish starts clean', !covered);
  await page.evaluate(() => window.ridgeline.sim!.goTo(9));
  await page.waitForFunction(() => !document.querySelector<HTMLElement>('.panel.results')!.hidden, undefined, { timeout: 150_000 });
  const download = page.waitForEvent('download');
  await page.click('text=Save picture');
  const file = await download;
  check('the share picture downloads', file.suggestedFilename().endsWith('.png'));
  if (values.keep) await file.saveAs('shots/ui/share.png');
  await page.keyboard.up('KeyW');

  await openGame(page, url);
  check('best time is remembered', /Your best: \d/.test((await page.textContent('.menu .best'))!));
  const volume = await page.locator('.settings input[type=range]').first().inputValue();
  check('settings are remembered', volume === '0.3', volume);
  check('no errors in the browser', errors.length === 0, [...new Set(errors)].slice(0, 3).join(' | '));
} finally {
  await browser.close();
  await server.close();
}
if (failed) process.exitCode = 1;
