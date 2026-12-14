import { randomUUID } from 'node:crypto';
import { expect, test, type Page, type APIRequestContext } from '@playwright/test';
import { commandResponseSchema, orderSchema, outboundDetailSchema, taskSchema, confirmTaskResultSchema, inboundOrderDetailSchema, inboundOrderSummarySchema, assigneeListSchema } from '../../packages/contracts/src/index.js';
import { seededAccount, e2eOrigin } from './env.js';
async function login(page: Page, role: 'manager' | 'worker') { const a = seededAccount(role); await page.goto('/login'); await page.getByLabel('Username').fill(a.username); await page.getByLabel('Password').fill(a.password); await page.getByRole('button', { name: 'Sign in' }).click(); await expect(page).toHaveURL(new RegExp(`/${role}$`)); }
async function cmd(request: APIRequestContext, path: string, body: object) { const r = await request.post(path, { data: body, headers: { Origin: e2eOrigin(), 'Idempotency-Key': randomUUID() } }); expect(r.ok(), await r.text()).toBe(true); return commandResponseSchema.parse(await r.json()).result; }
async function fixture(page: Page) {
    await login(page, 'manager');
    const me = await (await page.request.get('/api/v1/auth/me')).json() as {
        memberships: {
            warehouseId: string;
        }[];
        user: {
            id: string;
        };
    };
    const base = `/api/v1/warehouses/${me.memberships[0]!.warehouseId}`, run = randomUUID().slice(0, 8).toUpperCase();
    const assignees = assigneeListSchema.parse(await (await page.request.get(`${base}/tasks/assignees`)).json()), worker = assignees.items.find(a => a.role === 'WORKER')!;
    const zone = await cmd(page.request, `${base}/zones`, { code: `Z${run}`, name: `Outbound ${run}` }) as {
        id: string;
    };
    const spatial = { x: null, y: null, z: null, width: null, height: null, depth: null, aisle: null, rack: null, level: null };
    async function location(type: string, code: string) { return await cmd(page.request, `${base}/locations`, { zoneId: zone.id, code, type, blocked: false, capabilities: [], unitCapacity: 100, maxWeightG: null, spatial }) as {
        id: string;
        code: string;
    }; }
    const dock = await location('RECEIVING', `R${run}`), store = await location('STORAGE', `S${run}`), pack = await location('PACKING', `P${run}`), stage = await location('STAGING', `T${run}`);
    const sku = await cmd(page.request, `${base}/skus`, { code: `SKU${run}`, name: `SKU ${run}`, batchTracked: false, expiryTracked: false, requiredCapabilities: [], unitWeightG: 1000, unitCost: '1', identifiers: [] }) as {
        id: string;
        code: string;
    };
    // All operational stock enters via actual production inbound commands.
    const inbound = inboundOrderSummarySchema.parse(await cmd(page.request, `${base}/inbound-orders`, { code: `IN${run}`, expectedDate: '2026-12-15', receivingLocationId: dock.id, receiptAssigneeUserId: me.user.id, lines: [{ skuId: sku.id, expectedQuantity: 10 }] }));
    const d = inboundOrderDetailSchema.parse(await (await page.request.get(`${base}/inbound-orders/${inbound.id}`)).json()), receipt = d.lines[0]!.receiptTaskId;
    await cmd(page.request, `${base}/tasks/${receipt}/start`, {});
    const received = confirmTaskResultSchema.parse(await cmd(page.request, `${base}/tasks/${receipt}/confirm`, { type: 'RECEIPT', quantity: 10, locationScan: dock.code, skuScan: sku.code, batchCode: null, expiryDate: null }));
    const balances = await (await page.request.get(`${base}/inventory/balances?lotId=${received.lotId}`)).json() as {
        items: {
            id: string;
            condition: string;
        }[];
    };
    const qc = taskSchema.parse(await cmd(page.request, `${base}/inbound/qc-tasks`, { sourceBalanceId: balances.items[0]!.id, quantity: 10, assigneeUserId: me.user.id }));
    await cmd(page.request, `${base}/tasks/${qc.id}/start`, {});
    await cmd(page.request, `${base}/tasks/${qc.id}/confirm`, { type: 'QC', accepted: 10, held: 0, rejected: 0, locationScan: dock.code, skuScan: sku.code, batchScan: null });
    const accepted = (await (await page.request.get(`${base}/inventory/balances?lotId=${received.lotId}`)).json() as {
        items: {
            id: string;
            condition: string;
        }[];
    }).items.find(b => b.condition === 'ACCEPTED')!;
    const put = taskSchema.parse(await cmd(page.request, `${base}/inbound/putaway-tasks`, { sourceBalanceId: accepted.id, quantity: 10, destinationLocationId: store.id, assigneeUserId: me.user.id }));
    await cmd(page.request, `${base}/tasks/${put.id}/start`, {});
    await cmd(page.request, `${base}/tasks/${put.id}/confirm`, { type: 'PUTAWAY', quantity: 10, sourceLocationScan: dock.code, destinationLocationScan: store.code, skuScan: sku.code, batchScan: null });
    let o = orderSchema.parse(await cmd(page.request, `${base}/orders`, { code: `O${run}`, lines: [{ skuId: sku.id, quantity: 8 }] }));
    o = orderSchema.parse(await cmd(page.request, `${base}/orders/${o.id}/reserve`, { expectedVersion: o.version }));
    await page.goto(`/manager/orders?order=${o.id}`);
    await page.getByLabel('Execution assignee').selectOption(worker.userId);
    await page.getByLabel('Packing location').selectOption(pack.id);
    await page.getByRole('button', { name: 'Release order', exact: true }).click();
    await expect(page.getByRole('region', { name: 'Outbound operations' })).toContainText('RELEASED');
    return { base, orderId: o.id, workerId: worker.userId, sku, store, pack, stage };
}
async function tasks(page: Page, f: Awaited<ReturnType<typeof fixture>>, type: string) { const d = outboundDetailSchema.parse(await (await page.request.get(`${f.base}/orders/${f.orderId}/outbound`)).json()); return d.tasks.filter(t => t.type === type && ['OPEN', 'IN_PROGRESS', 'EXCEPTION'].includes(t.status)); }
async function waitTasks(page: Page, f: Awaited<ReturnType<typeof fixture>>, type: string) { await expect.poll(async () => (await tasks(page, f, type)).length).toBeGreaterThan(0); return tasks(page, f, type); }
async function start(page: Page, id: string) { await page.goto(`/worker/tasks/${id}`); await page.getByRole('button', { name: 'Start task', exact: true }).click(); await expect(page.getByRole('form', { name: 'Confirm task' }).or(page.getByRole('form', { name: 'Verify package' }))).toBeVisible(); }
async function move(page: Page, sku: string, source: string, destination: string, quantity: number) { await page.getByLabel('Scan source location').fill(source); await page.getByLabel('Scan item (SKU or barcode)').fill(sku); await page.getByLabel('Scan destination location').fill(destination); await page.getByLabel('Actual quantity').fill(String(quantity)); }

for (const recovery of ['Check status', 'Retry same request'] as const) {
  test(`review: lost HELD pick response stays held after reload via ${recovery}`, async ({ page, browser }) => {
    const f = await fixture(page);
    const context = await browser.newContext({ baseURL: e2eOrigin(), viewport: { width: 390, height: 844 } });
    const worker = await context.newPage();
    try {
      await login(worker, 'worker');
      const [pick] = await waitTasks(page, f, 'PICK');
      await start(worker, pick!.id);
      const location = await (await page.request.get(`${f.base}/locations/${f.store.id}`)).json() as { version: number; type: string; capabilities: string[]; unitCapacity: number; maxWeightG: number | null; spatial: object };
      const { version, type, capabilities, unitCapacity, maxWeightG, spatial } = location;
      const blocked = await page.request.put(`${f.base}/locations/${f.store.id}`, { data: { expectedVersion: version, active: true, blocked: true, type, capabilities, unitCapacity, maxWeightG, spatial }, headers: { Origin: e2eOrigin(), 'Idempotency-Key': randomUUID() } });
      expect(blocked.ok()).toBe(true);
      const url = `**/tasks/${pick!.id}/confirm`;
      await worker.route(url, async route => {
        const response = await route.fetch();
        expect(commandResponseSchema.parse(await response.json()).outcome).toBe('HELD');
        await route.abort('failed');
      });
      await move(worker, f.sku.code, f.store.code, f.pack.code, 3);
      await worker.getByRole('button', { name: 'Confirm', exact: true }).click();
      await expect(worker.getByText(/No answer was received/)).toBeVisible();
      await worker.unroute(url);
      await worker.reload();
      await worker.getByRole('button', { name: recovery, exact: true }).click();
      await expect(worker.getByRole('alert')).toContainText(`Not recorded: Pick 3 units to ${f.pack.code}.`);
      await expect(worker.getByText(/: recorded\./)).toHaveCount(0);
      await expect(worker.getByTestId('remaining')).toHaveText('8');
      await worker.getByLabel('What did you find?').fill('Independent held recovery probe: nothing moved');
      await worker.getByRole('button', { name: 'Report problem', exact: true }).click();
      await expect(worker.getByText('Stopped pending manager verification.')).toBeVisible();
      const detail = outboundDetailSchema.parse(await (await page.request.get(`${f.base}/orders/${f.orderId}/outbound`)).json());
      expect(detail.custody).toHaveLength(0);
      expect(detail.tasks.find(t => t.id === pick!.id)!.status).toBe('EXCEPTION');
    } finally { await context.close(); }
  });
}
