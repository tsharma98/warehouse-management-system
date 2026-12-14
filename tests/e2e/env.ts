import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const ROOT_ENV_FILE = fileURLToPath(new URL('../../.env', import.meta.url));
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);

/** Loads the repository-root .env when present; variables already set (e.g. by CI) win. */
export function loadRootEnv(): void {
  if (existsSync(ROOT_ENV_FILE)) process.loadEnvFile(ROOT_ENV_FILE);
}

/** E2E data is reset by migrations and seeding: only a local database ending in _e2e is allowed. */
export function isolatedE2eUrl(variable: 'E2E_DATABASE_URL' | 'E2E_MIGRATION_DATABASE_URL'): string {
  const value = process.env[variable];
  if (!value) throw new Error(`${variable} is required for end-to-end tests (see .env.example).`);
  const url = new URL(value);
  const database = decodeURIComponent(url.pathname.slice(1));
  if (!database.endsWith('_e2e')) throw new Error(`${variable} must name a database ending in _e2e (got "${database}").`);
  if (!LOCAL_HOSTS.has(url.hostname)) throw new Error(`${variable} must point at a local host (got "${url.hostname}").`);
  return value;
}

export function seededAccount(role: 'manager' | 'worker'): { username: string; password: string } {
  const prefix = role === 'manager' ? 'SEED_MANAGER' : 'SEED_WORKER';
  const password = process.env[`${prefix}_PASSWORD`];
  if (!password) throw new Error(`${prefix}_PASSWORD is required for end-to-end tests.`);
  return { username: process.env[`${prefix}_USERNAME`] || role, password };
}

/** Another manager of the seeded warehouse, with the first one's password. Only the browser test setup creates it. */
export function secondManager(): { username: string; password: string } {
  return { username: 'second-manager', password: seededAccount('manager').password };
}

/** Origin of the E2E server: port E2E_PORT (default 3100), so separate worktrees can run side by side. */
export function e2eOrigin(): string {
  return `http://localhost:${process.env.E2E_PORT || '3100'}`;
}
