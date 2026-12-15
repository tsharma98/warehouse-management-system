import { randomUUID } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import { commandResponseSchema, replenishmentPlanSchema, replenishmentSettingsSchema } from '../../packages/contracts/src/index.js';
import { seededAccount, e2eOrigin } from './env.js';

async function command(page: Page, path: string, data: object): Promise<unknown> {
  const response = await page.request.post(path, { data, headers: { Origin: e2eOrigin(), 'Idempotency-Key': randomUUID() } });
  expect(response.ok(), await response.text()).toBe(true); return commandResponseSchema.parse(await response.json()).result;
}
test('INT-02 R04: planning feedback keeps unfulfilled shortages visible', async ({ page }) => {
  const account = seededAccount('manager'); await page.goto('/login');
  await page.getByLabel('Username').fill(account.username); await page.getByLabel('Password').fill(account.password);
  await page.getByRole('button', { name: 'Sign in' }).click(); await expect(page).toHaveURL(/\/manager$/);
  const me = await (await page.request.get('/api/v1/auth/me')).json() as { memberships: { warehouseId: string }[] };
  const base = `/api/v1/warehouses/${me.memberships[0]!.warehouseId}`;
  const run = randomUUID().slice(0, 8).toUpperCase();
  const zone = await command(page, `${base}/zones`, { code: `Z${run}`, name: `Review ${run}` }) as { id: string };
  const sku = await command(page, `${base}/skus`, { code: `S${run}`, name: 'Review shortage', batchTracked: false, expiryTracked: false, requiredCapabilities: [], unitWeightG: 1000, unitCost: null, identifiers: [] }) as { id: string };
  const location = await command(page, `${base}/locations`, { zoneId: zone.id, code: `P${run}`, type: 'STORAGE', blocked: false, capabilities: [], unitCapacity: 30, maxWeightG: null, spatial: { x: null, y: null, z: null, width: null, height: null, depth: null, aisle: null, rack: null, level: null } }) as { id: string; version: number };
  await command(page, `${base}/replenishment/locations/${location.id}/role`, { forwardPick: true, expectedVersion: location.version });
  await command(page, `${base}/replenishment/policies`, { skuId: sku.id, locationId: location.id, minQuantity: 5, maxQuantity: 20, enabled: true, thresholdEnabled: true, demandEnabled: true });
  const original = replenishmentSettingsSchema.parse(await (await page.request.get(`${base}/replenishment/settings`)).json());
  await command(page, `${base}/replenishment/settings`, { pickingStrategy: 'DEDICATED', expectedVersion: original.version });
  try {
  await page.goto('/manager/replenishment');
  await page.getByRole('button', { name: 'Create planned work', exact: true }).click();
  const notice = page.getByRole('status').filter({ hasText: /pick faces? still need/ });
  await expect(notice).toBeVisible();
  const plan = replenishmentPlanSchema.parse(await (await page.request.get(`${base}/replenishment/plan`)).json());
  expect(plan.policies.find(p => p.skuId === sku.id)).toMatchObject({ status: 'SHORTAGE', plannedUnits: 0, shortageUnits: 20 });
  await expect(page.getByText('Nothing to create: every pick face is covered or already has work on the way.', { exact: true })).toHaveCount(0);
  } finally {
    const current = replenishmentSettingsSchema.parse(await (await page.request.get(`${base}/replenishment/settings`)).json());
    await command(page, `${base}/replenishment/settings`, { pickingStrategy: original.pickingStrategy, expectedVersion: current.version });
  }
});
