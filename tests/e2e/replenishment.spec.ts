import { randomUUID } from 'node:crypto';
import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import {
  assigneeListSchema,
  commandResponseSchema,
  confirmTaskResultSchema,
  inboundOrderDetailSchema,
  inboundOrderSummarySchema,
  orderSchema,
  replenishmentSettingsSchema,
  taskSchema,
} from '../../packages/contracts/src/index.js';
import { e2eOrigin, seededAccount } from './env.js';

/**
 * Experimental replenishment (REP-05), in the browser against the production build. Stock enters
 * through the real inbound workflow; the manager configures dedicated picking on the Replenishment
 * page; a worker replenishes the pick face by scanning; the waiting order is then reserved. The
 * warehouse is switched back to direct picking afterwards, so other specs see the assessment default.
 */
async function login(page: Page, role: 'manager' | 'worker') {
  const account = seededAccount(role);
  await page.goto('/login');
  await page.getByLabel('Username').fill(account.username);
  await page.getByLabel('Password').fill(account.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL(new RegExp(`/${role}$`));
}
async function cmd(request: APIRequestContext, path: string, body: object) {
  const response = await request.post(path, { data: body, headers: { Origin: e2eOrigin(), 'Idempotency-Key': randomUUID() } });
  expect(response.ok(), await response.text()).toBe(true);
  return commandResponseSchema.parse(await response.json());
}

async function fixture(page: Page) {
  await login(page, 'manager');
  const me = (await (await page.request.get('/api/v1/auth/me')).json()) as { memberships: { warehouseId: string }[]; user: { id: string } };
  const base = `/api/v1/warehouses/${me.memberships[0]!.warehouseId}`;
  const run = randomUUID().slice(0, 6).toUpperCase();
  const result = async <T>(path: string, body: object) => (await cmd(page.request, `${base}${path}`, body)).result as T;
  const zone = await result<{ id: string }>('/zones', { code: `RZ${run}`, name: `Replenishment ${run}` });
  const spatial = { x: null, y: null, z: null, width: null, height: null, depth: null, aisle: null, rack: null, level: null };
  const location = (type: string, code: string) =>
    result<{ id: string; code: string }>('/locations', { zoneId: zone.id, code, type, blocked: false, capabilities: [], unitCapacity: 100, maxWeightG: null, spatial });
  const dock = await location('RECEIVING', `RD${run}`);
  const reserve = await location('STORAGE', `RV${run}`);
  const face = await location('STORAGE', `RF${run}`);
  const sku = await result<{ id: string; code: string }>('/skus', { code: `RS${run}`, name: `Replenished ${run}`, batchTracked: false, expiryTracked: false, requiredCapabilities: [], unitWeightG: 1000, unitCost: '1', identifiers: [] });

  // 40 units into reserve storage through receipt, QC and putaway.
  const inbound = inboundOrderSummarySchema.parse(await result('/inbound-orders', { code: `RI${run}`, expectedDate: '2026-12-15', receivingLocationId: dock.id, receiptAssigneeUserId: me.user.id, lines: [{ skuId: sku.id, expectedQuantity: 40 }] }));
  const receipt = inboundOrderDetailSchema.parse(await (await page.request.get(`${base}/inbound-orders/${inbound.id}`)).json()).lines[0]!.receiptTaskId;
  await result(`/tasks/${receipt}/start`, {});
  const received = confirmTaskResultSchema.parse(await result(`/tasks/${receipt}/confirm`, { type: 'RECEIPT', quantity: 40, locationScan: dock.code, skuScan: sku.code, batchCode: null, expiryDate: null }));
  const balances = async () => ((await (await page.request.get(`${base}/inventory/balances?lotId=${received.lotId}`)).json()) as { items: { id: string; condition: string }[] }).items;
  const qc = taskSchema.parse(await result('/inbound/qc-tasks', { sourceBalanceId: (await balances())[0]!.id, quantity: 40, assigneeUserId: me.user.id }));
  await result(`/tasks/${qc.id}/start`, {});
  await result(`/tasks/${qc.id}/confirm`, { type: 'QC', accepted: 40, held: 0, rejected: 0, locationScan: dock.code, skuScan: sku.code, batchScan: null });
  const accepted = (await balances()).find((balance) => balance.condition === 'ACCEPTED')!;
  const put = taskSchema.parse(await result('/inbound/putaway-tasks', { sourceBalanceId: accepted.id, quantity: 40, destinationLocationId: reserve.id, assigneeUserId: me.user.id }));
  await result(`/tasks/${put.id}/start`, {});
  await result(`/tasks/${put.id}/confirm`, { type: 'PUTAWAY', quantity: 40, sourceLocationScan: dock.code, destinationLocationScan: reserve.code, skuScan: sku.code, batchScan: null });
  const worker = assigneeListSchema.parse(await (await page.request.get(`${base}/tasks/assignees`)).json()).items.find((a) => a.role === 'WORKER')!;
  return { base, run, reserve, face, sku, worker, result };
}

async function useDirectPicking(page: Page, base: string) {
  const settings = replenishmentSettingsSchema.parse(await (await page.request.get(`${base}/replenishment/settings`)).json());
  if (settings.pickingStrategy !== 'DIRECT') await cmd(page.request, `${base}/replenishment/settings`, { pickingStrategy: 'DIRECT', expectedVersion: settings.version });
}

test('manager configures a pick face, plans work, a worker replenishes it by scanning, and the waiting order is reserved', async ({ page, browser }) => {
  const f = await fixture(page);
  try {
    await page.getByRole('navigation', { name: 'Manager navigation' }).getByRole('link', { name: 'Replenishment' }).click();
    await expect(page.getByRole('heading', { name: 'Replenishment', level: 1 })).toBeVisible();

    // Wait for the overview before reading the current strategy (the shared E2E database can be slow).
    const strategy = page.getByRole('region', { name: 'Picking strategy' });
    const toDedicated = strategy.getByRole('button', { name: 'Switch to dedicated picking' });
    const toDirect = strategy.getByRole('button', { name: 'Switch to direct picking' });
    await expect(toDedicated.or(toDirect)).toBeVisible();
    if (await toDedicated.isVisible()) await toDedicated.click();
    await expect(toDirect).toBeVisible();

    const roles = page.getByRole('table', { name: 'Storage roles' });
    await roles.getByRole('row').filter({ hasText: f.face.code }).getByRole('button', { name: 'Make pick face' }).click();
    await expect(roles.getByRole('row').filter({ hasText: f.face.code }).getByText('Pick face', { exact: true })).toBeVisible();

    await page.getByRole('button', { name: 'Add policy…' }).click();
    const dialog = page.getByRole('dialog', { name: 'Add a replenishment policy' });
    await dialog.getByLabel('Pick face').selectOption({ label: `${f.face.code} (RZ${f.run}, 100 units)` });
    await dialog.getByLabel('SKU').selectOption(f.sku.id);
    await dialog.getByLabel('Minimum units').fill('5');
    await dialog.getByLabel('Maximum units').fill('30');
    await dialog.getByRole('button', { name: 'Add policy' }).click();
    await expect(page.getByRole('table', { name: 'Replenishment policies' }).getByRole('row').filter({ hasText: f.sku.code })).toBeVisible();

    // The live plan explains the need before anything exists; creating work claims, never moves.
    const planRow = page.getByRole('table', { name: 'Replenishment plan by pick face' }).getByRole('row').filter({ hasText: f.face.code });
    await expect(planRow.getByText('Work to create')).toBeVisible();
    await expect(planRow.getByText(`30 of 30 from ${f.reserve.code}`)).toBeVisible();
    await page.getByRole('button', { name: 'Create planned work' }).click();
    await expect(page.getByRole('status').filter({ hasText: '1 replenishment task created, unassigned.' })).toBeVisible();

    // An order for 20 cannot be reserved from an empty pick face: it waits for the work in progress.
    let order = orderSchema.parse(await f.result('/orders', { code: `RO${f.run}`, lines: [{ skuId: f.sku.id, quantity: 20 }] }));
    const held = await cmd(page.request, `${f.base}/orders/${order.id}/reserve`, { expectedVersion: order.version });
    expect(held.outcome).toBe('HELD');
    await page.getByRole('button', { name: 'Refresh', exact: true }).click();
    await expect(page.getByRole('table', { name: 'Orders waiting for replenishment' }).getByRole('row').filter({ hasText: `RO${f.run}` })).toContainText('Waiting for replenishment');

    const work = page.getByRole('table', { name: 'Replenishment tasks' }).getByRole('row').filter({ hasText: f.sku.code });
    await expect(work).toContainText(`${f.reserve.code} → ${f.face.code}`);
    await work.getByRole('combobox').selectOption(f.worker.userId);
    await expect(work).toContainText(f.worker.displayName);
    await page.screenshot({ path: '.local/replenishment-manager.png', fullPage: true });

    const taskId = (await work.getAttribute('data-task'))!;
    const context = await browser.newContext({ baseURL: e2eOrigin(), viewport: { width: 390, height: 844 } });
    try {
      const phone = await context.newPage();
      await login(phone, 'worker');
      await phone.goto(`/worker/tasks/${taskId}`);
      await expect(phone.getByText('Below minimum', { exact: true })).toBeVisible();
      await phone.getByRole('button', { name: 'Start task', exact: true }).click();
      await phone.getByLabel('Scan source location').fill(f.reserve.code);
      await phone.getByLabel('Scan item (SKU or barcode)').fill(f.sku.code);
      await phone.getByLabel('Scan destination location').fill(f.face.code);
      await phone.getByLabel('Actual quantity').fill('30');
      await phone.getByRole('button', { name: 'Confirm', exact: true }).click();
      await expect.poll(async () => taskSchema.parse(await (await phone.request.get(`${f.base}/tasks/${taskId}`)).json()).status).toBe('COMPLETED');
      await phone.screenshot({ path: '.local/replenishment-worker.png', fullPage: true });
    } finally {
      await context.close();
    }

    order = orderSchema.parse(await (await page.request.get(`${f.base}/orders/${order.id}`)).json());
    expect(order).toMatchObject({ lifecycle: 'RESERVED', holdReason: null });
    await page.getByRole('button', { name: 'Refresh', exact: true }).click();
    await expect(page.getByRole('table', { name: 'Orders waiting for replenishment' }).getByRole('row').filter({ hasText: `RO${f.run}` })).toHaveCount(0);
  } finally {
    await useDirectPicking(page, f.base);
  }
});

test('a worker cannot read or change replenishment configuration', async ({ page }) => {
  await login(page, 'worker');
  const me = (await (await page.request.get('/api/v1/auth/me')).json()) as { memberships: { warehouseId: string }[] };
  const base = `/api/v1/warehouses/${me.memberships[0]!.warehouseId}`;
  expect((await page.request.get(`${base}/replenishment`)).status()).toBe(403);
  const refused = await page.request.post(`${base}/replenishment/settings`, { data: { pickingStrategy: 'DEDICATED', expectedVersion: 1 }, headers: { Origin: e2eOrigin(), 'Idempotency-Key': randomUUID() } });
  expect(refused.status()).toBe(403);
  await page.goto('/manager/replenishment');
  await expect(page.getByRole('heading', { name: 'Replenishment', level: 1 })).toHaveCount(0);
});
