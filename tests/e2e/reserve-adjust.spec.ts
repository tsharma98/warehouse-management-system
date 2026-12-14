import { randomUUID } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import { commandResponseSchema, orderSchema, balanceListSchema, inventorySummarySchema } from '../../packages/contracts/src/index.js';
import { seededAccount } from './env.js';
async function command(page: Page, method: 'post' | 'put', path: string, data: object) {
    const response = await page.request[method](path, { data, headers: { Origin: new URL(page.url()).origin, 'Idempotency-Key': randomUUID() } });
    expect(response.ok(), await response.text()).toBe(true);
    return commandResponseSchema.parse(await response.json()).result;
}
async function fixture(page: Page) {
    const account = seededAccount('manager');
    await page.goto('/login');
    await page.getByLabel('Username').fill(account.username);
    await page.getByLabel('Password').fill(account.password);
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page).toHaveURL(/\/manager$/);
    const me = await (await page.request.get('/api/v1/auth/me')).json() as {
        memberships: {
            warehouseId: string;
        }[];
    };
    const warehouseId = me.memberships[0]!.warehouseId;
    const base = `/api/v1/warehouses/${warehouseId}`;
    const code = randomUUID().slice(0, 8).toUpperCase();
    const zone = await command(page, 'post', base + '/zones', { code: 'Z' + code, name: 'Zone ' + code }) as {
        id: string;
    };
    const sku = await command(page, 'post', base + '/skus', { code: 'S' + code, name: 'SKU ' + code, batchTracked: false, expiryTracked: false, requiredCapabilities: [], unitWeightG: 1000, unitCost: '12.5', identifiers: [] }) as {
        id: string;
    };
    const location = await command(page, 'post', base + '/locations', { zoneId: zone.id, code: 'L' + code, type: 'STORAGE', blocked: false, capabilities: [], unitCapacity: 1000, maxWeightG: null, spatial: { x: null, y: null, z: null, width: null, height: null, depth: null, aisle: null, rack: null, level: null } }) as {
        id: string;
    };
    return { base, code, skuId: sku.id, locationId: location.id };
}
async function gainForm(page: Page, f: {
    skuId: string;
    locationId: string;
}, quantity: number) {
    await page.goto('/manager/adjustments');
    await page.getByRole('button', { name: 'New adjustment' }).click();
    await page.getByLabel('Adjustment type').selectOption('GAIN');
    await page.getByLabel('Adjustment SKU').selectOption(f.skuId);
    await page.getByLabel('Actual location').selectOption(f.locationId);
    await page.getByLabel('Actual discovery time').fill('2026-01-01T00:00');
    await page.getByLabel('Adjustment quantity').fill(String(quantity));
    await page.getByLabel('Adjustment reason').fill('Verified count');
}
test('manager gains, reserves repeated lines, records loss and replaces deficits with lineage', async ({ page }) => {
    const f = await fixture(page);
    await gainForm(page, f, 100);
    await page.getByRole('button', { name: 'Record adjustment' }).click();
    await expect(page.getByRole('status').filter({hasText:/^Adjustment recorded\.$/})).toBeVisible();
    await page.goto('/manager/orders');
    await page.getByRole('link', { name: 'New order' }).click();
    await page.getByLabel('Order code').fill('O' + f.code);
    await page.getByLabel('SKU 1', { exact: true }).selectOption(f.skuId);
    await page.getByLabel('Quantity 1', { exact: true }).fill('50');
    await page.getByRole('button', { name: 'Add line' }).click();
    await page.getByLabel('SKU 2', { exact: true }).selectOption(f.skuId);
    await page.getByLabel('Quantity 2', { exact: true }).fill('30');
    await page.getByRole('button', { name: 'Save order' }).click();
    // Saving opens the order: its status, lines and next actions are there.
    const status = page.getByTestId('order-status');
    await expect(page.getByRole('heading', { name: 'O' + f.code })).toBeVisible();
    await expect(status).toHaveText('Open');
    const orderUrl = page.url();
    await page.getByRole('button', { name: 'Allocate', exact: true }).click();
    await expect(status).toHaveText('Reserved');
    await page.goto('/manager/orders');
    await expect(page.getByRole('row').filter({ hasText: 'O' + f.code })).toContainText('Reserved');
    const balances = balanceListSchema.parse(await (await page.request.get(f.base + '/inventory/balances')).json());
    const balance = balances.items.find(b => b.skuId === f.skuId)!;
    await page.goto('/manager/adjustments');
    await page.getByRole('button', { name: 'New adjustment' }).click();
    await page.getByLabel('Verified balance').selectOption(balance.id);
    await page.getByLabel('Adjustment quantity').fill('30');
    await page.getByLabel('Adjustment reason').fill('Confirmed physical loss');
    await page.getByRole('button', { name: 'Record adjustment' }).click();
    await expect(page.getByRole('status').filter({hasText:/^Adjustment recorded\.$/})).toBeVisible();
    const summary = inventorySummarySchema.parse(await (await page.request.get(f.base + '/inventory/summary')).json());
    expect(summary.skus.find(s => s.skuId === f.skuId)).toMatchObject({ physical: 70, deficit: 10, available: 0 });
    await gainForm(page, f, 10);
    await page.getByRole('button', { name: 'Record adjustment' }).click();
    await expect(page.getByRole('status').filter({hasText:/^Adjustment recorded\.$/})).toBeVisible();
    await page.goto(orderUrl);
    // The loss hit one of the two lines; exactly its 10 units lack stock until they are replaced.
    const lines = page.getByRole('table', { name: 'Order lines' });
    const deficits = () => lines.getByRole('row').filter({ hasText: 'S' + f.code }).evaluateAll((rows, column) => rows.map((row) => Number((row as HTMLTableRowElement).cells[column]!.textContent)).sort((a, b) => a - b), 5);
    await expect(lines.getByRole('columnheader').nth(5)).toHaveText('Deficit');
    await expect.poll(deficits).toEqual([0, 10]);
    await page.getByRole('button', { name: 'Reallocate', exact: true }).click();
    await expect.poll(deficits).toEqual([0, 0]);
    await expect(page.getByTestId('order-hold')).toHaveCount(0);
    await page.getByText('Commitment lineage', { exact: true }).click();
    await expect(page.getByText(/replaces [a-f0-9-]{36}/)).toBeVisible();
});
test('stale order edit is refused and explicit reload permits a fresh edit', async ({ page }) => {
    const f = await fixture(page);
    const o = orderSchema.parse(await command(page, 'post', f.base + '/orders', { code: 'E' + f.code, lines: [{ skuId: f.skuId, quantity: 1 }] }));
    await page.goto('/manager/orders');
    const row = page.getByRole('row').filter({ hasText: o.code });
    await row.getByRole('link', { name: 'Edit', exact: true }).click();
    await expect(page.getByText('Editing version 1.', { exact: false })).toBeVisible();
    await command(page, 'put', f.base + `/orders/${o.id}/lines`, { expectedVersion: 1, lines: [{ skuId: f.skuId, quantity: 2 }] });
    await page.getByLabel('Quantity 1', { exact: true }).fill('3');
    await page.getByRole('button', { name: 'Save order' }).click();
    await expect(page.getByRole('alert')).toContainText('Order changed');
    await page.getByRole('alert').getByRole('button', { name: 'Reload' }).click();
    await expect(page.getByLabel('Quantity 1', { exact: true })).toHaveValue('2');
    await page.getByLabel('Quantity 1', { exact: true }).fill('3');
    await page.getByRole('button', { name: 'Save order' }).click();
    await expect(page.getByRole('heading', { name: o.code })).toBeVisible();
    await expect(page.getByTestId('order-status')).toHaveText('Open');
    expect(orderSchema.parse(await (await page.request.get(f.base + `/orders/${o.id}`)).json()).lines[0]?.quantity).toBe(3);
});
test('lost physical confirmation survives reload and retries the same operation once', async ({ page }) => {
    const f = await fixture(page);
    await gainForm(page, f, 7);
    await page.route('**/inventory/adjustments/gain', async (route) => { await route.fetch(); await route.abort(); });
    await page.getByRole('button', { name: 'Record adjustment' }).click();
    await expect(page.getByRole('alert')).toBeVisible();
    await page.unroute('**/inventory/adjustments/gain');
    await page.reload();
    const retry = page.getByRole('button', { name: 'Retry pending confirmation' });
    await expect(retry).toBeVisible();
    await retry.click();
    await expect(page.getByRole('status')).toHaveText('Pending confirmation resolved.');
    await expect(retry).toHaveCount(0);
    const summary = inventorySummarySchema.parse(await (await page.request.get(f.base + '/inventory/summary')).json());
    expect(summary.skus.find(s => s.skuId === f.skuId)?.physical).toBe(7);
});

test('manager corrects an accountable physical violation and closes its verified exception',async({page})=>{
  const f=await fixture(page);
  await gainForm(page,f,1001);
  await page.getByRole('button',{name:'Record adjustment'}).click();
  await expect(page.getByRole('status')).toHaveText('Recorded; physical reconciliation is required.');
  const balances=balanceListSchema.parse(await (await page.request.get(f.base+'/inventory/balances')).json());
  const balance=balances.items.find(b=>b.skuId===f.skuId)!;
  expect(balance.condition).toBe('RESTRICTED');
  await page.getByRole('button',{name:'New adjustment'}).click();
  await page.getByLabel('Adjustment type').selectOption('LOSS');
  await page.getByLabel('Verified balance').selectOption(balance.id);
  await page.getByLabel('Adjustment quantity').fill('1000');
  await page.getByLabel('Adjustment reason').fill('Verified removal to correct physical violation');
  await page.getByRole('button',{name:'Record adjustment'}).click();
  await expect(page.getByRole('status').filter({hasText:/^Adjustment recorded\.$/})).toBeVisible();
  const form=page.locator('form').filter({has:page.getByRole('button',{name:'Confirm verified source quantity'})}).filter({hasText:'S'+f.code});
  await form.getByRole('button',{name:'Use latest recorded balance'}).click();
  await form.getByLabel('Verified source count').fill('1');
  await form.getByLabel('Reconciliation reason').fill('Actual source verified');
  await form.getByRole('button',{name:'Confirm verified source quantity'}).click();
  await expect(form).toHaveCount(0);
  const summary=inventorySummarySchema.parse(await (await page.request.get(f.base+'/inventory/summary')).json());
  expect(summary.skus.find(s=>s.skuId===f.skuId)).toMatchObject({physical:1,restricted:1,available:0});
});
