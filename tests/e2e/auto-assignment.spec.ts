import { randomUUID } from 'node:crypto';
import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { assignmentOverviewSchema, commandResponseSchema, taskSchema } from '../../packages/contracts/src/index.js';
import { e2eOrigin, seededAccount } from './env.js';

async function signIn(page: Page, role: 'manager' | 'worker') {
  const account = seededAccount(role); await page.goto('/login');
  await page.getByLabel('Username').fill(account.username); await page.getByLabel('Password').fill(account.password);
  await page.getByRole('button', { name: 'Sign in' }).click(); await expect(page).toHaveURL(new RegExp(`/${role}$`));
}
async function post(request: APIRequestContext, path: string, data: object): Promise<unknown> {
  const r = await request.post(path, { data, headers: { Origin: e2eOrigin(), 'Idempotency-Key': randomUUID() } });
  expect(r.ok(), await r.text()).toBe(true); return commandResponseSchema.parse(await r.json()).result;
}
async function fixture(page: Page) {
  await signIn(page, 'manager');
  const me = await (await page.request.get('/api/v1/auth/me')).json() as { memberships: { warehouseId: string }[] };
  const base = `/api/v1/warehouses/${me.memberships[0]!.warehouseId}`;
  const overview = async () => assignmentOverviewSchema.parse(await (await page.request.get(`${base}/assignment`)).json());
  // Always restore manual mode and availability because the regression suite shares its database.
  const reset = async () => {
    const data = await overview();
    await post(page.request, `${base}/assignment/settings`, { mode: 'MANUAL', expectedVersion: data.settings.version, reason: 'Browser test cleanup' });
    for (const m of (await overview()).members) if (m.available) await post(page.request, `${base}/assignment/members/${m.userId}/availability`, { available: false, expectedVersion: m.version, reason: 'Browser test cleanup' });
  };
  await reset();
  const run = randomUUID().slice(0, 8).toUpperCase();
  const zone = await post(page.request, `${base}/zones`, { code: `AZ${run}`, name: `Assignment ${run}` }) as { id: string };
  const sku = await post(page.request, `${base}/skus`, { code: `AS${run}`, name: `Auto assignment ${run}`, batchTracked: false, expiryTracked: false, requiredCapabilities: [], unitWeightG: 100, unitCost: null, identifiers: [] }) as { id: string; code: string };
  const dock = await post(page.request, `${base}/locations`, { code: `AR${run}`, zoneId: zone.id, type: 'RECEIVING', blocked: false, capabilities: [], unitCapacity: 100, maxWeightG: null, spatial: { x: null, y: null, z: null, width: null, height: null, depth: null, aisle: null, rack: null, level: null } }) as { id: string };
  const receipt = async () => {
    const order = await post(page.request, `${base}/inbound-orders`, { code: `AI${randomUUID().slice(0, 8)}`, expectedDate: '2026-12-16', receivingLocationId: dock.id, lines: [{ skuId: sku.id, expectedQuantity: 2 }], receiptAssigneeUserId: null }) as { id: string };
    const detail = await (await page.request.get(`${base}/inbound-orders/${order.id}`)).json() as { lines: { receiptTaskId: string }[] };
    return detail.lines[0]!.receiptTaskId;
  };
  return { base, overview, reset, receipt, sku };
}

test('manager enables automatic mode, sees unassigned reasons, makes a worker available and overrides assignment', async ({ page, browser }) => {
  const f = await fixture(page);
  try {
    const id = await f.receipt();
    await page.goto('/manager/tasks');
    const panel = page.getByRole('region', { name: 'Task assignment', exact: true });
    await expect(panel.getByLabel('Assignment mode')).toHaveValue('MANUAL');
    await panel.getByLabel('Assignment change reason').fill('Start the staffed shift');
    await panel.getByLabel('Assignment mode').selectOption('AUTOMATIC');
    await expect(panel.getByLabel('Assignment mode')).toHaveValue('AUTOMATIC');
    const queued = panel.getByRole('list', { name: 'Unassigned task reasons' }).getByRole('listitem').filter({ hasText: id.slice(0, 8) });
    await expect(queued).toContainText('No active warehouse member');
    await panel.getByLabel('Available for automatic assignment: Demo Worker').click();
    await expect(panel.getByLabel('Available for automatic assignment: Demo Worker')).toHaveAttribute('aria-pressed', 'true');
    await expect(queued).toHaveCount(0);
    await panel.getByText('Recent automatic decisions', { exact: true }).click();
    await expect(panel.getByRole('list', { name: 'Automatic assignment explanations' })).toContainText('Fewest active tasks');
    await page.getByLabel(`Assignee of RECEIPT task ${f.sku.code}`).selectOption({ label: 'Demo Manager (manager)' });
    await expect.poll(async () => taskSchema.parse(await (await page.request.get(`${f.base}/tasks/${id}`)).json()).assignee?.displayName).toBe('Demo Manager');
    // Restore to the worker through the existing manual override, then exercise the unchanged worker flow.
    await page.getByLabel(`Assignee of RECEIPT task ${f.sku.code}`).selectOption({ label: 'Demo Worker' });
    const context = await browser.newContext({ baseURL: e2eOrigin(), viewport: { width: 390, height: 844 } });
    try {
      const worker = await context.newPage(); await signIn(worker, 'worker');
      await worker.getByRole('list', { name: 'My tasks' }).getByRole('link').filter({ hasText: f.sku.code }).first().click();
      await worker.getByRole('button', { name: 'Start task' }).click();
      await expect(worker.getByRole('form', { name: 'Confirm task' })).toBeVisible();
      const forbidden = await worker.request.get(`${f.base}/assignment`); expect(forbidden.status()).toBe(403);
    } finally { await context.close(); }
  } finally { await f.reset(); }
});

test('manual mode can explicitly allocate with the manager action without enabling automatic mode', async ({ page }) => {
  const f = await fixture(page);
  try {
    const data = await f.overview(); const member = data.members.find(m => m.displayName === 'Demo Worker')!;
    await post(page.request, `${f.base}/assignment/members/${member.userId}/availability`, { available: true, expectedVersion: member.version, reason: 'Available for requested allocation' });
    const id = await f.receipt();
    await page.goto('/manager/tasks');
    const panel = page.getByRole('region', { name: 'Task assignment', exact: true });
    await panel.getByLabel('Assignment change reason').fill('Distribute current queue');
    await panel.getByRole('button', { name: 'Allocate unassigned tasks' }).click();
    await expect(panel.getByRole('status')).toContainText('Allocation evaluated');
    await expect.poll(async () => taskSchema.parse(await (await page.request.get(`${f.base}/tasks/${id}`)).json()).assignee?.userId).toBe(member.userId);
    await expect(panel.getByLabel('Assignment mode')).toHaveValue('MANUAL');
  } finally { await f.reset(); }
});
