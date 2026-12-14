import { defineConfig } from '@playwright/test';
import base from './playwright.config.js';
const port = process.env.RESERVE_ADJUST_E2E_PORT ?? '33209';
const origin = `http://localhost:${port}`;
const server = base.webServer;
if (!server || Array.isArray(server))
    throw new Error('Expected one E2E server');
export default defineConfig({ ...base, testMatch: 'reserve-adjust.spec.ts', use: { ...base.use, baseURL: origin }, webServer: { ...server, url: `${origin}/api/v1/health`, env: { ...server.env, PORT: port, APP_ORIGINS: origin } } });
