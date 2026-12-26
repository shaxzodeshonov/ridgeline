/**
 * npm run play:phone  rides with two thumbs on an imitated phone: menu, stick, gas to brake, wipe,
 *                     pause, turning the phone. Writes pictures to shots/phone.
 */
import { mkdirSync } from 'node:fs';
import type {} from '../src/debug/hooks.ts';
import { launchChrome, openGame, serveBuild } from './shared.ts';

const server = await serveBuild('phone');
const browser = await launchChrome(true);
let failed = 0;
const check = (name: string, ok: boolean, note = ''): void => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${note ? `  (${note})` : ''}`);
  if (!ok) failed++;
};
mkdirSync('shots/phone', { recursive: true });
try {
  const wide = { width: 844, height: 390 };
  const context = await browser.newContext({ viewport: wide, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  const page = await context.newPage();
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  const keep = (name: string): Promise<unknown> => page.screenshot({ path: `shots/phone/${name}.png` });
  const cdp = await context.newCDPSession(page);
  const fingers = (type: 'touchStart' | 'touchMove' | 'touchEnd', ...points: [id: number, x: number, y: number][]): Promise<unknown> =>
    cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map(([id, x, y]) => ({ id, x, y })) });
  const middle = async (name: string): Promise<[number, number]> => {
    const b = (await page.locator(name).boundingBox())!;
    return [b.x + b.width / 2, b.y + b.height / 2];
  };
  const held = (name: string): Promise<boolean> => page.locator(name).evaluate((e) => e.classList.contains('held'));

  await openGame(page, `${server.url}?webgl`);
  check('no 3-second test on a phone', await page.isVisible('.panel.menu'));
  await keep('menu');
  await page.tap('.menu button:has-text("Settings")');
  await keep('settings');
  await page.locator('.settings button.main').tap();
  await page.tap('.menu button.main');
  await page.waitForSelector('.touch-pad', { state: 'visible' });
  const gas = await middle('.pedal.gas');
  const brake = await middle('.pedal.brake');
  await fingers('touchStart', [1, ...gas]);
  await page.waitForFunction(() => window.ridgeline.sim!.current.speed > 4, undefined, { timeout: 90_000 });
  check('Gas moves the bike', true);
  await fingers('touchStart', [1, ...gas], [2, 150, 250]);
  await fingers('touchMove', [1, ...gas], [2, 205, 250]);
  await page.waitForFunction(() => window.ridgeline.sim!.current.handlebar > 0.01 || window.ridgeline.sim!.current.lean > 0.02, undefined, { timeout: 60_000 });
  check('left thumb steers right while the gas stays on', await held('.pedal.gas'));
  await keep('riding');
  await fingers('touchMove', [1, ...brake], [2, 205, 250]);
  check('the thumb rolls from gas to brake', !(await held('.pedal.gas')) && (await held('.pedal.brake')));
  await fingers('touchEnd');
  check('letting go releases everything', !(await held('.pedal.brake')) && !(await held('.stick')));

  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(1200);
  const before = await page.evaluate(() => window.ridgeline.loop!.stepCount);
  await page.waitForTimeout(1500);
  check('upright, the game waits', (await page.evaluate(() => window.ridgeline.loop!.stepCount)) === before && await page.isVisible('.turn'));
  await keep('upright');
  await page.setViewportSize(wide);
  await page.waitForSelector('.touch-pad', { state: 'visible' });
  await page.locator('.tap.pause').tap();
  await page.waitForSelector('.panel.pause', { state: 'visible' });
  await page.waitForSelector('.touch-pad', { state: 'hidden' });
  check('Pause opens the menu and hides the pedals', true);
  await keep('pause');
  const overlaps = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth);
  check('nothing sticks out sideways', !overlaps);
  const render = await page.evaluate(() => ({ calls: window.ridgeline.render!.drawCalls, triangles: window.ridgeline.render!.triangles }));
  console.log(`     ${render.calls} draw calls, ${render.triangles} triangles at the start`);
  check('no errors in the browser', errors.length === 0, errors.join(' | '));
} finally {
  await browser.close();
  await server.close();
}
process.exit(failed ? 1 : 0);
