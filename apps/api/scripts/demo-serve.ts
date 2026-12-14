import { spawn, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { demoDatabaseTargets, prepareLocalDemo } from './demo-database.js';

/**
 * `pnpm demo`: one command from an empty demo database to a running, populated application.
 * Resets the disposable `*_demo` database (demo-reset.ts refuses anything else), seeds the two
 * users, starts the production build and fills it through the API. `--keep` starts the
 * application on the existing demo data instead.
 */
const keep = process.argv.includes('--keep');
const root = fileURLToPath(new URL('..', import.meta.url));
const port = process.env.DEMO_PORT ?? '3200';
const url = `http://localhost:${port}`;
const databaseUrl = process.env.DEMO_DATABASE_URL;

function script(file: string, args: string[], env: NodeJS.ProcessEnv): void {
  const result = spawnSync(process.execPath, ['--conditions=@wms/source', '--import', 'tsx', file, ...args], { cwd: root, env, stdio: 'inherit' });
  if (result.status !== 0) throw new Error(`${file} failed.`);
}

async function healthy(): Promise<boolean> {
  try {
    return (await fetch(`${url}/api/v1/health`)).ok;
  } catch {
    return false;
  }
}

async function main(): Promise<void> {
  if (!databaseUrl) throw new Error('DEMO_DATABASE_URL is required (see .env.example).');
  demoDatabaseTargets(process.env);
  if (!existsSync(`${root}/dist/src/server.js`)) throw new Error('Run `pnpm build` first.');
  if (await healthy()) throw new Error(`Something is already running at ${url}. Stop it or set DEMO_PORT.`);
  const env: NodeJS.ProcessEnv = { ...process.env, NODE_ENV: 'development', DATABASE_URL: databaseUrl, DATABASE_SSL: 'disable', PORT: port, APP_ORIGINS: url, TRUST_PROXY: '', DEMO_URL: url };
  await prepareLocalDemo(env, keep);
  const server = spawn(process.execPath, ['dist/src/server.js'], { cwd: root, env, stdio: 'inherit' });
  server.once('exit', (code) => process.exit(code ?? 1));
  for (const signal of ['SIGINT', 'SIGTERM'] as const) process.once(signal, () => server.kill(signal));
  try {
    for (let attempt = 0; !(await healthy()); attempt += 1) {
      if (attempt === 60) throw new Error('The application did not become healthy within 30 seconds.');
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
    if (!keep) script('scripts/demo.ts', ['setup'], env);
  } catch (error) {
    server.kill('SIGTERM');
    throw error;
  }
  console.info(`\nOpen ${url} and sign in as "${process.env.SEED_MANAGER_USERNAME ?? 'manager'}" or "${process.env.SEED_WORKER_USERNAME ?? 'worker'}" with the SEED_* passwords from .env. Ctrl-C stops it.`);
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
