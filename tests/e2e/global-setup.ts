import { execFileSync } from 'node:child_process';
import { isolatedE2eUrl, loadRootEnv, secondManager } from './env.js';

/** Brings the isolated E2E database to the latest schema and (re)seeds the synthetic demo users. */
export default function globalSetup(): void {
  loadRootEnv();
  const env = {
    ...process.env,
    MIGRATION_DATABASE_URL: isolatedE2eUrl('E2E_MIGRATION_DATABASE_URL'),
    DATABASE_URL: isolatedE2eUrl('E2E_DATABASE_URL'),
    DATABASE_SSL: 'disable',
  };
  execFileSync('pnpm', ['--silent', '--filter', '@wms/api', 'db:migrate'], { env, stdio: 'inherit' });
  execFileSync('pnpm', ['--silent', '--filter', '@wms/api', 'db:seed'], { env, stdio: 'inherit' });
  // A second manager of the same warehouse, for tests where two people share one browser.
  execFileSync('pnpm', ['--silent', '--filter', '@wms/api', 'db:seed'], { env: { ...env, SEED_MANAGER_USERNAME: secondManager().username }, stdio: 'inherit' });
}
