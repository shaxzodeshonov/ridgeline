import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const src = resolve(import.meta.dirname, '../src');
const IMPORT = /(?:from\s*|import\s*\(?\s*)['"]([^'"]+)['"]/g;

/** Follows imports from `file` and returns the first chain that reaches Three.js. */
function chainToThree(file: string, seen = new Set<string>()): string[] | null {
  if (seen.has(file)) return null;
  seen.add(file);
  for (const [, target] of readFileSync(file, 'utf8').matchAll(IMPORT)) {
    if (target === 'three' || target!.startsWith('three/')) return [file, target!];
    if (!target!.startsWith('.') || !target!.endsWith('.ts')) continue;
    const chain = chainToThree(resolve(dirname(file), target!), seen);
    if (chain) return [file, ...chain];
  }
  return null;
}

const pureFiles = [
  ...readdirSync(join(src, 'bike'), { recursive: true, encoding: 'utf8' })
    .filter((name) => name.endsWith('.ts')).map((name) => join(src, 'bike', name)),
  ...['height.ts', 'trail.ts', 'surfaces.ts', 'testField.ts', 'mountain.ts', 'noise.ts', 'objects.ts'].map((name) => join(src, 'world', name)),
  join(src, 'debug/autopilot.ts'),
  join(src, 'debug/trailPilot.ts'),
  join(src, 'weather/weather.ts'),
  join(src, 'core/loop.ts'),
].filter((file) => existsSync(file));

describe('physics runs without Three.js', () => {
  it('finds the physics files', () => {
    expect(pureFiles.length).toBeGreaterThanOrEqual(10);
  });

  it.each(pureFiles)('%s', (file) => {
    expect(chainToThree(file)).toBeNull();
  });

  it('the check itself catches an indirect import', () => {
    const dir = mkdtempSync(join(tmpdir(), 'ridgeline-'));
    try {
      writeFileSync(join(dir, 'a.ts'), `import { b } from './b.ts';`);
      writeFileSync(join(dir, 'b.ts'), `export * from 'three/webgpu';`);
      expect(chainToThree(join(dir, 'a.ts'))).toHaveLength(3);
    } finally {
      rmSync(dir, { recursive: true });
    }
  });
});
