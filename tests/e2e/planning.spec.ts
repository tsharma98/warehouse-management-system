import { randomUUID } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import { commandResponseSchema, planningReportSchema, planningSettingsSchema } from '../../packages/contracts/src/index.js';
import { seededAccount } from './env.js';
async function login(page: Page, role: 'manager' | 'worker' = 'manager') { const a = seededAccount(role); await page.goto('/login'); await page.getByLabel('Username').fill(a.username); await page.getByLabel('Password').fill(a.password); await page.getByRole('button', { name: 'Sign in' }).click(); await expect(page).toHaveURL(new RegExp(`/${role}$`)); const me = await (await page.request.get('/api/v1/auth/me')).json() as {
    memberships: {
        warehouseId: string;
    }[];
}; return `/api/v1/warehouses/${me.memberships[0]!.warehouseId}`; }
async function command(page: Page, path: string, data: object) { const r = await page.request.post(path, { data, headers: { Origin: new URL(page.url()).origin, 'Idempotency-Key': randomUUID() } }); expect(r.ok(), await r.text()).toBe(true); return commandResponseSchema.parse(await r.json()).result; }
function addDays(date: string, n: number) { const d = new Date(`${date}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }
test('manager configures assumptions and sees explainable forecast, workforce, finance and linked recommendations', async ({ page }) => {
    const base = await login(page), code = randomUUID().slice(0, 8).toUpperCase();
    const sku = await command(page, base + '/skus', { code: 'PLAN' + code, name: 'Planning SKU', batchTracked: false, expiryTracked: false, requiredCapabilities: [], unitWeightG: 1000, unitCost: '1.2345', identifiers: [] }) as {
        id: string;
    };
    const initial = planningReportSchema.parse(await (await page.request.get(base + '/planning/report')).json());
    const today = initial.businessDate, start = addDays(today, -7), end = addDays(today, -1);
    const history = await page.request.post(base + '/planning/synthetic-history', { data: { coverageStart: start, coverageEnd: end, rows: [{ date: start, skuId: sku.id, orderKey: 'EXAMPLE', units: 70 }] }, headers: { Origin: new URL(page.url()).origin, 'Idempotency-Key': randomUUID() } });
    expect(history.ok(), await history.text()).toBe(true);
    await command(page, base + '/orders', { code: 'PLAN-O' + code, lines: [{ skuId: sku.id, quantity: 20 }] });
    await page.getByRole('navigation', { name: 'Manager navigation' }).getByRole('link', { name: 'Intelligence & planning' }).click();
    await expect(page.getByRole('heading', { name: 'Warehouse Intelligence Centre' })).toBeVisible();
    await page.getByLabel('Seasonal / promotional uplift %').fill('20');
    await page.getByLabel('Real history coverage begins').fill(start);
    await page.getByLabel('Productive hours per worker per day').fill('8');
    await page.getByLabel('Available workers every day').fill('0');
    for (const label of ['Receiving units/hour', 'Putaway units/hour', 'Picking units/hour'])
        await page.getByLabel(label, { exact: true }).fill('10');
    await page.getByLabel('Packing orders/hour').fill('2');
    await page.getByLabel('Labour cost/hour').fill('1.2345');
    await page.getByRole('button', { name: 'Save planning settings' }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Planning settings saved.' })).toBeVisible();
    await page.getByLabel('Demand evidence').selectOption('SYNTHETIC');
    await expect(page.getByTestId('history-source')).toHaveText('Synthetic demo history');
    await expect(page.getByTestId('history-confidence')).toHaveText('Full coverage');
    const row = page.getByRole('table', { name: 'Demand forecast' }).getByRole('row').filter({ hasText: 'PLAN' + code });
    await expect(row.getByRole('cell').nth(2)).toHaveText('84');
    await expect(row.getByRole('cell').nth(6)).toHaveText('104');
    await expect(page.getByRole('table', { name: 'Workforce plan' }).getByRole('row').filter({ hasText: 'packing' }).getByRole('cell').nth(2)).toHaveText('2');
    await expect(page.getByRole('link', { name: 'Review inbound requirements.' }).first()).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Financial estimates · INR' })).toBeVisible();
    await expect(page.getByRole('img', { name: 'Available 0; demand plus backlog 104' })).toBeVisible();
    await page.screenshot({ path: '.local/plan-intel-desktop.png', fullPage: true });
});
test('stale planning form preserves input and refuses overwrite; missing history remains explicit', async ({ page }) => {
    const base = await login(page);
    await page.goto('/manager/planning');
    await expect(page.getByLabel('Planning days', { exact: true })).toBeVisible();
    const { version, ...s } = planningSettingsSchema.parse(await (await page.request.get(base + '/planning/settings')).json());
    await page.getByLabel('Seasonal / promotional uplift %').fill('30');
    await command(page, base + '/planning/settings', { ...s, expectedVersion: version, upliftPct: '10', historyStartDate: null });
    await page.getByRole('button', { name: 'Refresh calculations' }).click();
    await expect(page.getByText('Settings changed since this form loaded. Reload before saving.')).toBeVisible();
    await expect(page.getByLabel('Seasonal / promotional uplift %')).toHaveValue('30');
    await page.getByRole('button', { name: 'Save planning settings' }).click();
    await expect(page.getByRole('alert')).toContainText('Settings changed.');
    await expect(page.getByText('Forecast unavailable: establish contiguous historical coverage. Missing days are not zero.')).toBeVisible();
    await page.getByRole('button', { name: 'Reload settings' }).click();
    await expect(page.getByLabel('Seasonal / promotional uplift %')).toHaveValue('10.0000');
});
test('worker cannot read planning or financial endpoints or open the manager centre', async ({ page }) => { const base = await login(page, 'worker'); for (const p of ['/planning/report', '/intelligence/financials', '/intelligence/recommendations'])
    expect((await page.request.get(base + p)).status()).toBe(403); await page.goto('/manager/planning'); await expect(page.getByRole('heading', { name: 'Warehouse Intelligence Centre' })).toHaveCount(0); });
test('lost planning settings response survives reload and exact retry', async ({ page }) => {
    const base = await login(page);
    await page.goto('/manager/planning');
    await expect(page.getByLabel('Planning days', { exact: true })).toBeVisible();
    const before = planningSettingsSchema.parse(await (await page.request.get(base + '/planning/settings')).json());
    await page.getByLabel('Seasonal / promotional uplift %').fill('15');
    await page.route('**/planning/settings', async (route) => { if (route.request().method() === 'POST') {
        await route.fetch();
        await route.abort();
    }
    else
        await route.continue(); });
    await page.getByRole('button', { name: 'Save planning settings' }).click();
    await expect(page.getByRole('alert')).toContainText('Cannot reach the server.');
    await expect(page.getByRole('button', { name: 'Retry pending settings' })).toBeVisible();
    await page.unroute('**/planning/settings');
    await page.reload();
    await expect(page.getByRole('button', { name: 'Save planning settings' })).toBeDisabled();
    await page.getByRole('button', { name: 'Retry pending settings' }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Planning settings saved.' })).toBeVisible();
    const after = planningSettingsSchema.parse(await (await page.request.get(base + '/planning/settings')).json());
    expect(after.version).toBe(before.version + 1);
    expect(after.upliftPct).toBe('15.0000');
});
