import { randomUUID } from 'node:crypto';
import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { e2eOrigin, seededAccount } from './env.js';

/**
 * INV-CORE manager interface: master data setup (FR-001, FR-023, FR-024 / AT-24), optimistic
 * version conflicts, the read-only inventory views (FR-005) and server-side role enforcement.
 * The E2E database keeps data between runs, so every code is unique to this run.
 */

// The E2E database persists between runs: codes and zone names (unique per warehouse) carry RUN.
const RUN = Date.now().toString(36).toUpperCase();
const ORIGIN = e2eOrigin();

async function signIn(page: Page, role: 'manager' | 'worker') {
  const account = seededAccount(role);
  await page.goto('/login');
  await page.getByLabel('Username').fill(account.username);
  await page.getByLabel('Password').fill(account.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL(new RegExp(`/${role}$`));
}

async function warehouseIdOf(request: APIRequestContext): Promise<string> {
  const me = (await (await request.get('/api/v1/auth/me')).json()) as { memberships: { warehouseId: string }[] };
  const warehouseId = me.memberships[0]?.warehouseId;
  if (!warehouseId) throw new Error('signed-in user has no warehouse');
  return warehouseId;
}

/**
 * Simulates the user returning to the tab: TanStack Query refetches stale queries on
 * `visibilitychange`. Resolves once a GET whose path ends with `pathSuffix` has been answered.
 */
async function returnToTab(page: Page, pathSuffix: string) {
  const refetched = page.waitForResponse(
    (response) => response.request().method() === 'GET' && new URL(response.url()).pathname.endsWith(pathSuffix),
  );
  await page.evaluate(() => window.dispatchEvent(new Event('visibilitychange')));
  await refetched;
}

/** A business command sent with the browser session, as the SPA sends it (Origin + Idempotency-Key). */
function command(request: APIRequestContext, method: 'post' | 'put', path: string, data: object) {
  return request[method](path, { data, headers: { Origin: ORIGIN, 'Idempotency-Key': randomUUID() } });
}

test('manager configures a zone, a location with limits and spatial metadata, and a SKU, then views inventory', async ({ page }) => {
  const zoneCode = `Z${RUN}`;
  const locationCode = `L${RUN}`;
  const skuCode = `S${RUN}`;
  await signIn(page, 'manager');
  const nav = page.getByRole('navigation', { name: 'Manager navigation' });

  // Zone: create (code normalized to upper case) and rename.
  await nav.getByRole('link', { name: 'Zones' }).click();
  await expect(page.getByRole('heading', { name: 'Zones' })).toBeVisible();
  await page.getByRole('button', { name: 'New zone' }).click();
  await page.getByLabel('Code', { exact: true }).fill(zoneCode.toLowerCase());
  await page.getByLabel('Name', { exact: true }).fill(`Chilled room ${RUN}`);
  await page.getByRole('button', { name: 'Create zone' }).click();
  await expect(page.getByRole('row').filter({ hasText: zoneCode })).toContainText(`Chilled room ${RUN}`);
  await page.getByRole('button', { name: `Rename zone ${zoneCode}` }).click();
  await page.getByLabel(`New name for zone ${zoneCode}`).fill(`Chilled room A ${RUN}`);
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('row').filter({ hasText: zoneCode })).toContainText(`Chilled room A ${RUN}`);

  // Location: invalid input is caught before anything is sent.
  await nav.getByRole('link', { name: 'Locations' }).click();
  await page.getByRole('link', { name: 'New location' }).click();
  await page.getByLabel('Zone', { exact: true }).selectOption({ label: `${zoneCode} · Chilled room A ${RUN}` });
  await page.getByLabel('Code', { exact: true }).fill(locationCode);
  await page.getByLabel('Unit capacity').fill('12.5');
  await page.getByRole('button', { name: 'Create location' }).click();
  await expect(page.getByText('Enter a whole number of units')).toBeVisible();
  await expect(page).toHaveURL(/\/manager\/setup\/locations\/new$/);

  // Valid location with capability, capacity, weight limit and spatial metadata.
  await page.getByLabel('Unit capacity').fill('120');
  await page.getByLabel('Capabilities').fill('chilled');
  await page.getByLabel('Maximum weight (kg)').fill('250.5');
  await page.getByLabel('X (m)').fill('12.5');
  await page.getByLabel('Aisle').fill('A3');
  await page.getByRole('button', { name: 'Create location' }).click();
  await expect(page).toHaveURL(/\/manager\/setup\/locations$/);
  await page.getByLabel('Search locations').fill(locationCode);
  const locationRow = page.getByRole('row').filter({ hasText: locationCode });
  await expect(locationRow).toContainText('CHILLED');
  await expect(locationRow).toContainText('0 / 120');
  await expect(locationRow).toContainText('250.5 kg');

  // AT-24: spatial metadata round-trips through edit; blocking shows in the list.
  await locationRow.getByRole('link', { name: locationCode }).click();
  await expect(page.getByRole('heading', { name: `Location ${locationCode}` })).toBeVisible();
  await expect(page.getByLabel('X (m)')).toHaveValue('12.5');
  await expect(page.getByLabel('Aisle')).toHaveValue('A3');
  await expect(page.getByLabel('Maximum weight (kg)')).toHaveValue('250.5');
  await page.getByLabel('Level').fill('L2');
  await page.getByLabel('Blocked').check();
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page).toHaveURL(/\/manager\/setup\/locations$/);
  await page.getByLabel('Search locations').fill(locationCode);
  await expect(page.getByRole('row').filter({ hasText: locationCode })).toContainText('Blocked');

  // SKU with tracking, requirement, weight, cost and a scan identifier.
  await nav.getByRole('link', { name: 'SKUs' }).click();
  await page.getByRole('link', { name: 'New SKU' }).click();
  await page.getByLabel('Code', { exact: true }).fill(skuCode);
  await page.getByLabel('Name', { exact: true }).fill('Milk 1 L');
  await page.getByLabel('Required capabilities').fill('chilled');
  await page.getByLabel('Unit weight (kg)').fill('1.03');
  await page.getByLabel('Unit cost').fill('42.50');
  await page.getByLabel('Scan identifiers').fill(`89${RUN}`);
  await page.getByLabel('Batch tracked').check();
  await page.getByLabel('Expiry tracked').check();
  await page.getByRole('button', { name: 'Create SKU' }).click();
  await expect(page).toHaveURL(/\/manager\/setup\/skus$/);
  await page.getByLabel('Search SKUs').fill(`89${RUN}`);
  const skuRow = page.getByRole('row').filter({ hasText: skuCode });
  await expect(skuRow).toContainText('Milk 1 L');
  await expect(skuRow).toContainText('Batch');
  await expect(skuRow).toContainText('Expiry');
  await expect(skuRow).toContainText('1.03 kg');
  await expect(skuRow).toContainText('42.5');

  // Inventory is read-only: the new SKU has no stock and there is no way to edit quantities here.
  await nav.getByRole('link', { name: 'Inventory' }).click();
  await expect(page.getByRole('heading', { name: 'Inventory' })).toBeVisible();
  await expect(page.getByText(/Business date \d{4}-\d{2}-\d{2}/)).toBeVisible();
  const stockRow = page.getByRole('table', { name: 'Stock position by SKU' }).getByRole('row').filter({ hasText: skuCode });
  await expect(stockRow.getByRole('cell').nth(1)).toHaveText('0');
  await page.getByRole('tab', { name: 'Movements' }).click();
  await expect(page.getByRole('table', { name: 'Movements' })).toBeVisible();
  await page.getByRole('tab', { name: 'Balances' }).click();
  await expect(page.getByRole('table', { name: 'Balances' })).toBeVisible();
  await expect(page.getByRole('button', { name: /adjust|edit stock|set quantity/i })).toHaveCount(0);
});

test('a stale edit keeps the input through a background refresh, is refused, and reloading shows the other change', async ({ page }) => {
  await signIn(page, 'manager');
  const warehouseId = await warehouseIdOf(page.request);
  const base = `/api/v1/warehouses/${warehouseId}`;
  const zone = await command(page.request, 'post', `${base}/zones`, { code: `Y${RUN}`, name: `Ambient ${RUN}` });
  expect(zone.status()).toBe(201);
  const zoneId = ((await zone.json()) as { result: { id: string } }).result.id;
  const spatial = { x: null, y: null, z: null, width: null, height: null, depth: null, aisle: null, rack: null, level: null };
  const created = await command(page.request, 'post', `${base}/locations`, {
    zoneId,
    code: `C${RUN}`,
    type: 'STORAGE',
    blocked: false,
    capabilities: [],
    unitCapacity: 50,
    maxWeightG: null,
    spatial,
  });
  expect(created.status()).toBe(201);
  const locationId = ((await created.json()) as { result: { id: string } }).result.id;

  await page.goto(`/manager/setup/locations/${locationId}`);
  await expect(page.getByLabel('Unit capacity')).toHaveValue('50');
  await page.getByLabel('Unit capacity').fill('60');
  // Another manager blocks the location meanwhile.
  const concurrent = await command(page.request, 'put', `${base}/locations/${locationId}`, {
    type: 'STORAGE',
    active: true,
    blocked: true,
    capabilities: [],
    unitCapacity: 50,
    maxWeightG: null,
    spatial,
    expectedVersion: 1,
  });
  expect(concurrent.status()).toBe(200);

  // A background refresh sees the newer version: the edit in progress and its version are kept.
  await returnToTab(page, `/locations/${locationId}`);
  await expect(page.getByRole('status').filter({ hasText: 'newer version' })).toBeVisible();
  await expect(page.getByLabel('Unit capacity')).toHaveValue('60');
  await expect(page.getByLabel('Blocked')).not.toBeChecked();
  await page.getByRole('button', { name: 'Save changes' }).click();
  const alert = page.getByRole('alert');
  await expect(alert).toContainText('Reload to see the latest version');
  await alert.getByRole('button', { name: 'Reload' }).click();
  await expect(page.getByLabel('Blocked')).toBeChecked();
  await expect(page.getByLabel('Unit capacity')).toHaveValue('50');
  await page.getByLabel('Unit capacity').fill('60');
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page).toHaveURL(/\/manager\/setup\/locations$/);
});

test('a zone rename started before a concurrent rename is refused, not saved over it', async ({ page }) => {
  await signIn(page, 'manager');
  const warehouseId = await warehouseIdOf(page.request);
  const base = `/api/v1/warehouses/${warehouseId}`;
  const created = await command(page.request, 'post', `${base}/zones`, { code: `R${RUN}`, name: `Racking ${RUN}` });
  expect(created.status()).toBe(201);
  const zoneId = ((await created.json()) as { result: { id: string } }).result.id;

  await page.goto('/manager/setup/zones');
  await page.getByRole('button', { name: `Rename zone R${RUN}` }).click();
  await page.getByLabel(`New name for zone R${RUN}`).fill(`Mine ${RUN}`);
  const theirs = await command(page.request, 'put', `${base}/zones/${zoneId}`, { name: `Theirs ${RUN}`, expectedVersion: 1 });
  expect(theirs.status()).toBe(200);
  await returnToTab(page, '/zones');

  await page.getByRole('button', { name: 'Save' }).click();
  const alert = page.getByRole('alert');
  await expect(alert).toContainText('Reload to see the latest version');
  await alert.getByRole('button', { name: 'Reload' }).click();
  await expect(page.getByRole('row').filter({ hasText: `R${RUN}` })).toContainText(`Theirs ${RUN}`);
});

test('a worker can neither open manager setup nor call its commands or inventory reads', async ({ page }) => {
  await signIn(page, 'worker');
  await page.goto('/manager/setup/locations');
  await expect(page).toHaveURL(/\/worker$/);
  const warehouseId = await warehouseIdOf(page.request);
  const base = `/api/v1/warehouses/${warehouseId}`;
  expect((await command(page.request, 'post', `${base}/zones`, { code: `W${RUN}`, name: `Worker zone ${RUN}` })).status()).toBe(403);
  expect((await page.request.get(`${base}/locations`)).status()).toBe(403);
  expect((await page.request.get(`${base}/inventory/summary`)).status()).toBe(403);
  expect((await page.request.get(`${base}/inventory/movements`)).status()).toBe(403);
});
