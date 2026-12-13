import { defineConfig } from 'vitest/config';

/** Unit tests: no database. Workspace packages resolve to their TypeScript sources. */
export default defineConfig({
  ssr: { resolve: { conditions: ['@wms/source', 'module', 'node', 'development|production'] } },
  test: {
    include: ['tests/unit/**/*.test.ts'],
    environment: 'node',
  },
});
