import { randomUUID } from 'node:crypto';
import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { inventorySummarySchema, zoneListSchema } from '../../packages/contracts/src/index.js';
import { e2eOrigin, seededAccount } from './env.js';

/**
 * Interaction guarantees of the manager interface that the operational specs do not cover: drawers
 * (keyboard, focus, request key after a lost answer), stock figures, audit readability, phone layout.
 */

const RUN = Date.now().toString(36).toUpperCase();

async function signIn(page: Page): Promise<string> {
  const account = seededAccount('manager');
  await page.goto('/login');
  await page.getByLabel('Username').fill(account.username);
  await page.getByLabel('Password').fill(account.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL(/\/manager$/);
  const me = (await (await page.request.get('/api/v1/auth/me')).json()) as { memberships: { warehouseId: string }[] };
  return `/api/v1/warehouses/${me.memberships[0]!.warehouseId}`;
}

async function command<T>(request: APIRequestContext, method: 'post' | 'put', path: string, data: object): Promise<T> {
  const response = await request[method](path, { data, headers: { Origin: e2eOrigin(), 'Idempotency-Key': randomUUID() } });
  expect(response.ok(), await response.text()).toBe(true);
  return ((await response.json()) as { result: T }).result;
}

test('a drawer closed after a lost answer reuses the same request key, so the command applies once', async ({ page }) => {
  const base = await signIn(page);
  const code = `K${RUN}`;
  const keys: (string | undefined)[] = [];
  let drop = true;
  await page.route('**/zones', async (route) => {
    if (route.request().method() !== 'POST') return route.continue();
    keys.push(route.request().headers()['idempotency-key']);
    if (!drop) return route.continue();
    await route.fetch();
    await route.abort('connectionreset');
  });
  await page.goto('/manager/setup/zones');
  const opener = page.getByRole('button', { name: 'New zone' });
  const drawer = page.getByRole('dialog', { name: 'New zone' });
  const submit = async () => {
    await drawer.getByLabel('Code', { exact: true }).fill(code);
    await drawer.getByLabel('Name', { exact: true }).fill(`Retried ${RUN}`);
    await drawer.getByRole('button', { name: 'Create zone' }).click();
  };

  await opener.click();
  await submit();
  await expect(drawer.getByRole('alert')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(drawer).toHaveCount(0);

  drop = false;
  await opener.click();
  await submit();
  await expect(drawer).toHaveCount(0);
  await expect(page.getByRole('row').filter({ hasText: code })).toHaveCount(1);
  expect(keys).toHaveLength(2);
  expect(keys[0]).toBeTruthy();
  expect(keys[1]).toBe(keys[0]);
  const zones = zoneListSchema.parse(await (await page.request.get(`${base}/zones`)).json());
  expect(zones.items.filter((zone) => zone.code === code)).toHaveLength(1);
});

test('a drawer keeps keyboard focus inside, closes on Escape and returns focus to its opener', async ({ page }) => {
  await signIn(page);
  await page.goto('/manager/adjustments');
  const opener = page.getByRole('button', { name: 'New adjustment' });
  await opener.focus();
  await page.keyboard.press('Enter');
  const drawer = page.getByRole('dialog', { name: 'New adjustment' });
  await expect(drawer).toBeVisible();
  for (let i = 0; i < 20; i += 1) {
    await page.keyboard.press('Tab');
    // Focus may leave for the browser's own controls (body), never for the page behind the drawer.
    expect(await page.evaluate(() => document.activeElement === document.body || document.activeElement?.closest('dialog') !== null)).toBe(true);
  }
  await page.keyboard.press('Escape');
  await expect(drawer).toHaveCount(0);
  await expect(opener).toBeFocused();
});

test('the overview separates physical, available and reserved stock from unidentified custody', async ({ page }) => {
  const base = await signIn(page);
  const summary = inventorySummarySchema.parse(await (await page.request.get(`${base}/inventory/summary`)).json());
  const total = (key: 'physical' | 'available' | 'reserved') => summary.skus.reduce((sum, sku) => sum + sku[key], 0);
  const figure = (label: string) => page.locator('dl > div').filter({ has: page.getByText(label, { exact: true }) }).locator('dd > span').first();
  await expect(figure('Physical inventory')).toHaveText(String(total('physical')));
  await expect(figure('Available stock')).toHaveText(String(total('available')));
  await expect(figure('Reserved stock')).toHaveText(String(total('reserved')));
  await expect(figure('Unidentified custody')).toHaveText(String(summary.unidentified.units));
});

test('a count on the overview opens the list of exactly those records', async ({ page }) => {
  await signIn(page);
  await page.getByRole('link', { name: 'Tasks waiting for a manager' }).click();
  await expect(page.getByLabel('Status', { exact: true })).toHaveValue('EXCEPTION');
  await page.goto('/manager');
  await page.getByRole('link', { name: 'Orders on hold' }).click();
  // The exact records and totals are checked in order-pagination.spec.ts.
  await expect(page).toHaveURL(/\/manager\/orders\?held=true$/);
  await expect(page.getByLabel('Hold', { exact: true })).toHaveValue('true');
});

test('the audit trail shows the old and the new value, with the raw record on demand', async ({ page }) => {
  const base = await signIn(page);
  const zone = await command<{ id: string }>(page.request, 'post', `${base}/zones`, { code: `U${RUN}`, name: `Before ${RUN}` });
  await command(page.request, 'put', `${base}/zones/${zone.id}`, { name: `After ${RUN}`, expectedVersion: 1 });
  await page.goto(`/manager/audit?entityId=${zone.id}`);
  const row = page.getByRole('table', { name: 'Audit trail' }).getByRole('row').filter({ hasText: `After ${RUN}` });
  await expect(row).toHaveCount(1);
  await expect(row.locator('del')).toHaveText(`Before ${RUN}`);
  await expect(row.locator('ins').filter({ hasText: `After ${RUN}` })).toBeVisible();
  await expect(row.locator('pre')).toBeHidden();
  await row.getByText('Technical details').click();
  await expect(row.locator('pre')).toContainText(zone.id);
});

test('on a phone the manager menu opens as a drawer and no page scrolls sideways', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await signIn(page);
  await page.getByRole('button', { name: 'Open menu' }).click();
  await page.getByRole('dialog').getByRole('link', { name: 'Orders', exact: true }).click();
  await expect(page).toHaveURL(/\/manager\/orders$/);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  for (const path of ['', '/floor-plan', '/floor-plan?view=table', '/inbound', '/orders', '/orders/new', '/tasks', '/my-tasks', '/exceptions', '/inventory', '/adjustments', '/planning', '/setup/locations', '/setup/zones', '/setup/skus', '/audit']) {
    await page.goto(`/manager${path}`);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expect(page.getByText('Loading…')).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth), path || '/manager').toBeLessThanOrEqual(390);
  }
});
