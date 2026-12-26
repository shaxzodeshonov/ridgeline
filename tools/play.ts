/**
 * npm run play             plays the whole game once, from the first menu to the ghost of the best ride
 * npm run play -- --webgl  the same with the WebGL 2 fallback
 * Uses real key presses. The long ride down is steered by the test rider and runs faster than real time.
 * Pictures of every screen land in shots/play-*.png.
 */
import { mkdirSync } from 'node:fs';
import { parseArgs } from 'node:util';
import type { Page } from '@playwright/test';
import type {} from '../src/debug/hooks.ts';
import { launchChrome, openGame, serveBuild, VIEWPORT } from './shared.ts';

const { values } = parseArgs({ options: { webgl: { type: 'boolean', default: false } } });
const extra = values.webgl ? '&webgl' : '';
const suffix = values.webgl ? '-webgl' : '';
let failed = 0;
function check(what: string, ok: boolean, detail = ''): void {
  if (!ok) failed++;
  console.log(`${ok ? 'ok    ' : 'FAILED'} ${what}${detail ? `: ${detail}` : ''}`);
}

const server = await serveBuild(`play${suffix}`);
const browser = await launchChrome(true);

/** The very first visit: the 3-second test picks a quality and remembers it. */
async function firstVisit(): Promise<void> {
  const context = await browser.newContext({ viewport: VIEWPORT });
  const page = await context.newPage();
  await openGame(page, `${server.url}?first${extra}`);
  const quality = await page.evaluate(() => (JSON.parse(localStorage.getItem('ridgeline-save-1') ?? '{}') as { settings?: { quality?: string } }).settings?.quality);
  check('first visit picks a quality', ['low', 'medium', 'high'].includes(quality ?? ''), quality);
  await context.close();
}

/** A page with the helpers both players need. */
async function open() {
  const context = await browser.newContext({ viewport: VIEWPORT, acceptDownloads: true });
  const page = await context.newPage();
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  const url = `${server.url}?quality=high${extra}`;
  const picture = (name: string): Promise<Buffer> => page.screenshot({ path: `shots/play-${name}${suffix}.png` });
  const state = (p: Page = page) => p.evaluate(() => {
    const { state: now, run, screens } = window.ridgeline.session!;
    return { state: now, phase: run.phase, time: run.time, crashes: run.crashes, splits: run.splits.length, screen: screens.current };
  });
  const until = (test: string, timeout = 30_000) => page.waitForFunction(`(() => { const g = window.ridgeline, s = g.session, r = s.run; return ${test}; })()`, undefined, { timeout });

  await openGame(page, url);
  return { context, page, errors, picture, state, until };
}

/** A new rider: menus, hints, pause, a crash and a restart. */
async function newRider(): Promise<void> {
  const { context, page, errors, picture, state, until } = await open();
  await page.waitForTimeout(700);
  await picture('menu');
  check('starts in the menu', (await state()).screen === 'menu');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  check('arrows and Enter open the credits', (await state()).screen === 'credits');
  await picture('credits');
  await page.keyboard.press('Escape');

  await page.keyboard.press('Enter');
  await page.waitForTimeout(400);
  await picture('countdown');
  await until('r.phase === "riding"');
  await page.waitForTimeout(1200);
  await picture('hint');
  check('tells a new rider how to go', (await page.locator('.hud-hint.on').innerText()).includes('Hold W'));
  await page.keyboard.down('KeyW');
  await page.waitForTimeout(2500);
  check('W rides', Number(await page.locator('.hud-speed b').innerText()) > 15, `${await page.locator('.hud-speed b').innerText()} km/h`);
  await page.keyboard.press('Escape');
  const paused = await state();
  await page.waitForTimeout(400);
  check('Esc pauses the clock', paused.state === 'paused' && (await state()).time === paused.time);
  await picture('pause');
  await page.getByRole('button', { name: 'Settings' }).click();
  await picture('settings');
  await page.getByRole('slider').first().fill('0.4');
  await page.getByRole('button', { name: 'Back' }).click();
  await page.getByRole('button', { name: 'Keep riding' }).click();

  // Full throttle and full steering always ends in the bushes.
  await page.keyboard.up('KeyW');
  await page.keyboard.down('KeyW');
  await page.waitForTimeout(3500);
  await page.keyboard.down('KeyD');
  await until('r.crashes > 0', 60_000);
  const crashed = Date.now();
  await page.waitForTimeout(350);
  await picture('crash');
  await until('!s.parts.sim.crashed', 5000);
  check('back on the bike after a crash', (await state()).state === 'riding', `${((Date.now() - crashed) / 1000).toFixed(1)} s`);
  await page.keyboard.up('KeyD');
  await page.keyboard.up('KeyW');

  const pressed = Date.now();
  await page.keyboard.press('KeyR');
  await until('r.phase === "riding" && r.time < 1');
  check('R starts over in under a second', Date.now() - pressed < 1000, `${((Date.now() - pressed) / 1000).toFixed(2)} s`);

  check('no errors in the menus', errors.length === 0, errors.join(' | '));
  await context.close();
}

/** The whole ride, the results and the ghost. */
async function wholeRide(): Promise<void> {
  const { context, page, errors, picture, state, until } = await open();
  await page.keyboard.press('Enter');
  await page.evaluate(() => { window.ridgeline.autopilot = true; window.ridgeline.timeScale = 9; });
  await until('r.splits.length >= 1', 60_000);
  await page.waitForTimeout(150);
  await picture('split');
  // At normal speed again for each picture: these show motion blur, which npm run shot leaves out.
  for (const [splits, name] of [[3, 'forest'], [6, 'mud'], [8, 'night']] as const) {
    await until(`r.splits.length >= ${splits}`, 60_000);
    await page.evaluate(() => { window.ridgeline.timeScale = 1; });
    await page.waitForTimeout(700);
    await picture(name);
    await page.evaluate(() => { window.ridgeline.timeScale = 9; });
  }
  // An eager R right after the finish line must not throw the time away.
  await until('r.phase === "finished"', 150_000);
  await page.keyboard.press('KeyR');
  await until('s.state === "results"', 10_000);
  await page.waitForTimeout(400);
  const done = await state();
  await picture('results');
  check('finishes with ten splits', done.splits === 10, `${done.time.toFixed(1)} s, ${done.crashes} crashes`);
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Save picture' }).click()]);
  await download.saveAs(`shots/play-share${suffix}.png`);
  check('saves a picture with the time', download.suggestedFilename().startsWith('ridgeline-'), download.suggestedFilename());

  await page.reload();
  await page.waitForFunction(() => window.ridgeline?.ready || window.ridgeline?.error, undefined, { timeout: 60_000 });
  check('remembers the best time after a reload', (await page.locator('.menu p').innerText()).includes('Your best'), await page.locator('.menu p').innerText());
  await page.keyboard.press('Enter');
  await until('r.phase === "riding"');
  await page.waitForTimeout(1500);
  await page.evaluate(() => { window.ridgeline.autopilot = true; });
  await page.waitForTimeout(5000);
  check('shows the ghost', await page.evaluate('window.ridgeline.session.parts.stage.ghost.mesh.visible') as boolean);
  await picture('ghost');
  check('no errors on the ride', errors.length === 0, errors.join(' | '));
  await context.close();
}

try {
  mkdirSync('shots', { recursive: true });
  // The first visit measures the graphics, so it runs alone. The other two save waiting.
  await firstVisit();
  await Promise.all([newRider(), wholeRide()]);
} finally {
  await browser.close();
  await server.close();
}
if (failed > 0) process.exitCode = 1;
