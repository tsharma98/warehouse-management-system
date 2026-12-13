import { defineConfig, devices } from '@playwright/test';
import { isolatedE2eUrl, loadRootEnv } from './env.js';

loadRootEnv();

const PORT = 3100;
const BASE_URL = `http://localhost:${PORT}`;

/**
 * Runs against the production build: Express serves the compiled SPA on the same origin.
 * Prerequisites: `pnpm build`, a running database, and the E2E_* / SEED_* variables.
 */
export default defineConfig({
  testDir: '.',
  testMatch: '*.spec.ts',
  outputDir: '../../test-results',
  fullyParallel: false,
  workers: 1,
  forbidOnly: Boolean(process.env.CI),
  reporter: process.env.CI ? [['list'], ['html', { open: 'never', outputFolder: '../../playwright-report' }]] : 'list',
  globalSetup: './global-setup.ts',
  use: { baseURL: BASE_URL, trace: 'retain-on-failure' },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: {
    command: 'pnpm --filter @wms/api start',
    url: `${BASE_URL}/api/v1/health`,
    reuseExistingServer: false,
    timeout: 60_000,
    env: {
      NODE_ENV: 'production',
      PORT: String(PORT),
      DATABASE_URL: isolatedE2eUrl('E2E_DATABASE_URL'),
      DATABASE_SSL: 'disable',
      APP_ORIGINS: BASE_URL,
      TRUST_PROXY: '',
    },
  },
});
