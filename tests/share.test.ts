import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const page = readFileSync('index.html', 'utf8');
const tag = (name: string): string => new RegExp(`<meta (?:property|name)="${name}" content="([^"]+)"`).exec(page)?.[1] ?? '';

/** Width and height from the JPEG's own header. */
function jpegSize(data: Buffer): [number, number] {
  let at = 2;
  while (at < data.length) {
    const kind = data[at + 1]!;
    if (kind >= 0xc0 && kind <= 0xc2) return [data.readUInt16BE(at + 7), data.readUInt16BE(at + 5)];
    at += 2 + data.readUInt16BE(at + 2);
  }
  throw new Error('No size found.');
}

describe('shared links', () => {
  it('name a picture that exists, with its true size', () => {
    const image = new URL(tag('og:image'));
    expect(image.protocol).toBe('https:');
    const data = readFileSync(`public${image.pathname}`);
    expect(jpegSize(data)).toEqual([Number(tag('og:image:width')), Number(tag('og:image:height'))]);
    // Some apps skip big pictures.
    expect(data.length).toBeLessThan(300_000);
  });

  it('have a title, a text and the large card', () => {
    expect(tag('og:title')).toContain('Ridgeline');
    expect(tag('og:description').length).toBeGreaterThan(20);
    expect(tag('twitter:card')).toBe('summary_large_image');
  });
});
