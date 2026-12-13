import { defineConfig } from 'vitest/config';
import { loadRootEnv } from './tests/helpers/env.js';

loadRootEnv();

/**
 * Integration tests against a real, isolated PostgreSQL database (TEST_DATABASE_URL).
 * Files run serially in one worker; each test truncates and reseeds its data.
 */
export default defineConfig({
  ssr: { resolve: { conditions: ['@wms/source', 'module', 'node', 'development|production'] } },
  test: {
    include: ['tests/integration/**/*.int.test.ts'],
    environment: 'node',
    globalSetup: ['tests/helpers/global-setup.ts'],
    fileParallelism: false,
    maxWorkers: 1,
    testTimeout: 30_000,
    hookTimeout: 60_000,
  },
});
