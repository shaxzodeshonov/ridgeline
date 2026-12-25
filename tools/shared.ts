import { chromium, type Browser, type Page } from '@playwright/test';
import { build, preview } from 'vite';

export const VIEWPORT = { width: 1920, height: 1080 };

/** Builds the game and serves it, so tools test what players get. */
export async function serveBuild(name: string): Promise<{ url: string; close: () => Promise<void> }> {
  // Separate folders let shot and perf run without overwriting each other.
  const outDir = `node_modules/.cache/ridgeline-${name}`;
  await build({ logLevel: 'warn', build: { outDir, emptyOutDir: true } });
  const server = await preview({ logLevel: 'warn', build: { outDir }, preview: { port: 0, host: '127.0.0.1' } });
  const url = server.resolvedUrls?.local[0];
  if (!url) throw new Error('The preview server did not report an address.');
  return { url, close: () => server.close() };
}

/** Uses the installed Chrome. Shots stay hidden; perf needs a real window. */
export function launchChrome(headless: boolean): Promise<Browser> {
  return chromium.launch({
    channel: 'chrome',
    headless,
    args: [
      '--enable-unsafe-webgpu',
      '--force_high_performance_gpu',
      '--disable-backgrounding-occluded-windows',
      '--disable-renderer-backgrounding',
    ],
  });
}

/** Loads a page and waits for the game, turning any page error into a failure. */
export async function openGame(page: Page, url: string): Promise<void> {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  await page.goto(url);
  await page.waitForFunction(() => window.ridgeline?.ready || window.ridgeline?.error, undefined, { timeout: 180_000 });
  const error = await page.evaluate(() => window.ridgeline.error);
  if (error) errors.push(error);
  if (errors.length > 0) throw new Error(`${url}\n  ${errors.join('\n  ')}`);
}
