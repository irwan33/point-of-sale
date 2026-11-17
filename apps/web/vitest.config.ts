import { fileURLToPath } from 'node:url';

import { defineConfig } from 'vitest/config';

export default defineConfig({
  esbuild: { jsx: 'automatic' },
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./', import.meta.url)),
    },
  },
  test: {
    environment: 'jsdom',
    include: ['lib/**/*.test.{ts,tsx}', 'app/**/*.test.tsx', 'components/**/*.test.tsx'],
    globals: false,
    setupFiles: ['./test/setup.ts'],
  },
});
