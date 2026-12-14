import { healthResponseSchema, meResponseSchema, planningReportSchema } from '@wms/contracts';

/**
 * Deployment smoke test: `SMOKE_URL=https://<app-host> pnpm smoke`. Uses the SEED_* accounts, only
 * signs in, reads and signs out, so it is safe against a hosted environment. Any failure exits 1.
 */
const base = (process.env.SMOKE_URL ?? '').replace(/\/$/, '');
const origin = base ? new URL(base).origin : '';
let failures = 0;

function report(label: string, ok: boolean, detail = ''): void {
  if (!ok) failures += 1;
  console.info(`${ok ? 'PASS' : 'FAIL'}  ${label}${ok || !detail ? '' : ` (${detail})`}`);
}

const login = (username: string, password: string, from = origin) =>
  fetch(`${base}/api/v1/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: from }, body: JSON.stringify({ username, password }) });

function env(name: string, fallback?: string): string {
  const value = process.env[name]?.trim() || fallback;
  if (!value) throw new Error(`${name} is required.`);
  return value;
}

async function main(): Promise<void> {
  if (!base) throw new Error('SMOKE_URL is required, for example https://wms.example.com.');
  const https = origin.startsWith('https:');

  const health = await fetch(`${base}/api/v1/health`);
  report('health endpoint reaches the database', health.status === 200 && healthResponseSchema.safeParse(await health.json()).success, `HTTP ${health.status}`);
  for (const path of ['/', '/manager/planning']) {
    const page = await fetch(`${base}${path}`);
    report(`web app served at ${path}`, page.status === 200 && (await page.text()).includes('<div id="root">'), `HTTP ${page.status}`);
    if (path === '/') report('security headers', page.headers.has('content-security-policy') && page.headers.get('x-content-type-options') === 'nosniff');
  }
  const unknown = await fetch(`${base}/api/v1/nothing-here`);
  report('unknown API route is a JSON 404', unknown.status === 404 && (unknown.headers.get('content-type') ?? '').includes('json'), `HTTP ${unknown.status}`);
  report('anonymous request is refused', (await fetch(`${base}/api/v1/auth/me`)).status === 401);

  const manager = [env('SEED_MANAGER_USERNAME', 'manager'), env('SEED_MANAGER_PASSWORD')] as const;
  const worker = [env('SEED_WORKER_USERNAME', 'worker'), env('SEED_WORKER_PASSWORD')] as const;
  report('sign-in from another origin is refused', (await login(...manager, 'https://attacker.example')).status === 403);

  for (const [role, credentials, planning] of [['manager', manager, 200], ['worker', worker, 403]] as const) {
    const response = await login(...credentials);
    const cookie = response.headers.getSetCookie()[0] ?? '';
    report(`${role} signs in`, response.status === 200, `HTTP ${response.status}`);
    report(`${role} cookie is HttpOnly, SameSite=Lax${https ? ' and Secure' : ''}`, /httponly/i.test(cookie) && /samesite=lax/i.test(cookie) && (!https || /;\s*secure/i.test(cookie)));
    const headers = { Cookie: cookie.split(';')[0]! };
    const me = meResponseSchema.safeParse(await (await fetch(`${base}/api/v1/auth/me`, { headers })).json());
    const warehouseId = me.data?.memberships[0]?.warehouseId;
    report(`${role} has a warehouse`, warehouseId !== undefined);
    const plan = await fetch(`${base}/api/v1/warehouses/${warehouseId}/planning/report`, { headers });
    report(`${role} planning access is ${planning}`, plan.status === planning && (planning !== 200 || planningReportSchema.safeParse(await plan.json()).success), `HTTP ${plan.status}`);
    await fetch(`${base}/api/v1/auth/logout`, { method: 'POST', headers: { ...headers, Origin: origin } });
    report(`${role} session ends at sign-out`, (await fetch(`${base}/api/v1/auth/me`, { headers })).status === 401);
  }
  if (failures > 0) throw new Error(`${failures} smoke check(s) failed.`);
  console.info('Smoke test passed.');
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
