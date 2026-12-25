import { defineConfig } from 'vitest/config';

export default defineConfig({
  build: {
    target: 'es2023',
    // three.webgpu is one large module; the real download budget is checked per phase.
    chunkSizeWarningLimit: 1500,
  },
  test: { include: ['tests/**/*.test.ts'], environment: 'node' },
});
