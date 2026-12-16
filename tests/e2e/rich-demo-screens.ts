// Captures the DATA-01 evidence screenshots from a running local demo populated by
// `pnpm demo:populate`. Usage (Node 24): node --env-file=.env tests/e2e/rich-demo-screens.ts
// The password comes from the environment and is never printed.
import { chromium, type Page } from '@playwright/test';

const base = (process.env.DEMO_URL ?? `http://localhost:${process.env.DEMO_PORT ?? '3200'}`).replace(/\/$/, '');
if (!/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(base)) throw new Error('Local demo only.');
const out = new URL('../../docs/evidence/rich-demo-data/', import.meta.url).pathname;
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });

async function session(username: string, password: string | undefined): Promise<Page> {
  if (!password) throw new Error('Set POPULATE_* or SEED_* passwords.');
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await page.goto(`${base}/login`);
  await page.fill('#username', username);
  await page.fill('#password', password);
  await page.getByRole('button', { name: /sign in/i }).click();
  await page.waitForURL((url) => !url.pathname.startsWith('/login'));
  return page;
}

async function shot(page: Page, path: string, name: string, wait = 1500): Promise<void> {
  await page.goto(`${base}${path}`);
  await page.waitForLoadState('networkidle');
  await page.waitForTimeout(wait);
  await page.screenshot({ path: `${out}${name}.png`, fullPage: false });
  console.info(`  ${name}.png  ${path}`);
}

const manager = await session('fc.manager1', process.env.POPULATE_MANAGER_PASSWORD || process.env.SEED_MANAGER_PASSWORD);
const pages: [string, string, number?][] = [
  ['/manager', '01-control-tower'],
  ['/manager/floor-plan', '02-floor-plan-2d'],
  ['/manager/floor-plan?view=3d', '03-floor-plan-3d', 5000],
  ['/manager/setup/locations', '04-locations'],
  ['/manager/setup/skus', '05-skus'],
  ['/manager/inventory', '06-inventory'],
  ['/manager/inbound', '07-inbound'],
  ['/manager/orders', '08-outbound-orders'],
  ['/manager/tasks', '09-tasks-workforce'],
  ['/manager/exceptions', '10-exceptions'],
  ['/manager/planning', '11-forecasting'],
  ['/manager/adjustments', '12-adjustments'],
];
for (const [path, name, wait] of pages) await shot(manager, path, name, wait);
await manager.goto(`${base}/manager/planning`);
await manager.waitForLoadState('networkidle');
await manager.getByLabel('Demand evidence').selectOption({ index: 1 });
await manager.waitForLoadState('networkidle');
await manager.waitForTimeout(2000);
await manager.screenshot({ path: `${out}11b-forecasting-synthetic.png` });
await manager.getByRole('link', { name: 'Demand', exact: true }).click();
await manager.waitForTimeout(1500);
await manager.screenshot({ path: `${out}11c-forecast-demand.png` });
console.info('  11b-forecasting-synthetic.png, 11c-forecast-demand.png');
const worker = await session('fc.worker19', process.env.POPULATE_WORKER_PASSWORD || process.env.SEED_WORKER_PASSWORD);
await shot(worker, '/worker', '13-worker-queue');
await browser.close();
