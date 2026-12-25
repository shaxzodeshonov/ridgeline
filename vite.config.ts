import { defineConfig } from 'vitest/config';

export default defineConfig({
  build: {
    target: 'es2023',
    // three.webgpu and the physics engine are two large modules; the real download budget is checked per phase.
    chunkSizeWarningLimit: 5500,
  },
  test: { include: ['tests/**/*.test.ts'], environment: 'node' },
});
