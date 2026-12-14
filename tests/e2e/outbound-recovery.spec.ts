import { randomUUID } from 'node:crypto';
import { expect, test, type Page, type APIRequestContext, type Route } from '@playwright/test';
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
    await expect(page.getByTestId('order-status')).toHaveText('Released');
    return { base, orderId: o.id, workerId: worker.userId, sku, store, pack, stage };
}
async function tasks(page: Page, f: Awaited<ReturnType<typeof fixture>>, type: string) { const d = outboundDetailSchema.parse(await (await page.request.get(`${f.base}/orders/${f.orderId}/outbound`)).json()); return d.tasks.filter(t => t.type === type && ['OPEN', 'IN_PROGRESS', 'EXCEPTION'].includes(t.status)); }
async function waitTasks(page: Page, f: Awaited<ReturnType<typeof fixture>>, type: string) { await expect.poll(async () => (await tasks(page, f, type)).length).toBeGreaterThan(0); return tasks(page, f, type); }
const ORDER_STATUS = { OPEN: 'Open', RESERVED: 'Reserved', RELEASED: 'Released', CANCELLING: 'Cancelling', CANCELLED: 'Cancelled', DISPATCHED: 'Dispatched' } as const;
const TASK_STATUS: Record<string, string> = { OPEN: 'Not started', IN_PROGRESS: 'In progress', EXCEPTION: 'Waiting for manager', COMPLETED: 'Completed', CANCELLED: 'Cancelled' };
async function refresh(page: Page, f: Awaited<ReturnType<typeof fixture>>, expectedCustody: number) {
    const orderReply = page.waitForResponse(response => response.request().method() === 'GET' && new URL(response.url()).pathname === `${f.base}/orders/${f.orderId}`);
    const outboundReply = page.waitForResponse(response => response.request().method() === 'GET' && new URL(response.url()).pathname === `${f.base}/orders/${f.orderId}/outbound`);
    const button = page.getByRole('button', { name: 'Refresh order', exact: true });
    await button.click();
    const [orderResponse, outboundResponse] = await Promise.all([orderReply, outboundReply]);
    expect(orderResponse.ok()).toBe(true);
    expect(outboundResponse.ok()).toBe(true);
    const order = orderSchema.parse(await orderResponse.json());
    const outbound = outboundDetailSchema.parse(await outboundResponse.json());
    expect(order.lines[0]).toMatchObject({ quantity: 8, storage: 8 - expectedCustody, custody: expectedCustody, deficit: 0 });
    await expect(button).toHaveAttribute('aria-busy', 'false');
    // The rendered page must show the refreshed records, not only have received them.
    await expect(page.getByTestId('order-status')).toHaveText(ORDER_STATUS[order.lifecycle]);
    const lineRows = page.getByRole('table', { name: 'Order lines' }).locator('tbody tr');
    await expect(lineRows).toHaveCount(order.lines.length);
    for (const [index, line] of order.lines.entries()) {
        // SKU, ordered, reserved in storage, picked, dispatched, deficit, invalid backing.
        await expect(lineRows.nth(index).getByRole('cell')).toHaveText([line.skuCode, ...[line.quantity, line.storage, line.custody, line.dispatched, line.deficit, line.invalidBacking].map(String)]);
    }
    const taskRows = page.getByRole('table', { name: 'Order tasks' }).locator('tbody tr');
    await expect(taskRows).toHaveCount(outbound.tasks.length);
    for (const [index, task] of outbound.tasks.entries()) {
        if (task.type !== 'PICK' || !(task.status in TASK_STATUS)) continue;
        await expect(taskRows.nth(index).getByRole('cell').nth(0)).toHaveText('Pick');
        await expect(taskRows.nth(index).getByRole('cell').nth(1)).toHaveText(TASK_STATUS[task.status]!);
        await expect(taskRows.nth(index).getByRole('cell').nth(2)).toHaveText(String(task.remaining));
    }
    await page.getByLabel('Execution assignee').selectOption(f.workerId);
}
async function start(page: Page, id: string) { await page.goto(`/worker/tasks/${id}`); await page.getByRole('button', { name: 'Start task', exact: true }).click(); await expect(page.getByRole('form', { name: 'Confirm task' }).or(page.getByRole('form', { name: 'Verify package' }))).toBeVisible(); }
async function move(page: Page, sku: string, source: string, destination: string, quantity: number) { await page.getByLabel('Scan source location').fill(source); await page.getByLabel('Scan item (SKU or barcode)').fill(sku); await page.getByLabel('Scan destination location').fill(destination); await page.getByLabel('Actual quantity').fill(String(quantity)); }
async function scanPackage(page: Page, f: Awaited<ReturnType<typeof fixture>>, manager: Page) { const d = outboundDetailSchema.parse(await (await manager.request.get(`${f.base}/orders/${f.orderId}/outbound`)).json()); await page.getByLabel('Scan package', { exact: true }).fill(d.package!.code); await page.getByLabel('Scan package location').fill(d.custody[0]!.locationCode); for (const [i, b] of d.custody.entries()) {
    await page.getByLabel(`Scan package item ${i + 1}`, { exact: true }).fill(b.skuCode);
    await page.getByLabel(`Counted quantity ${i + 1}`, { exact: true }).fill(String(b.quantity));
} }
test('real inbound stock → worker partial pick → pack → stage → dispatch with lost-response reload recovery', async ({ page, browser }) => {
    test.setTimeout(120000);
    const f = await fixture(page), context = await browser.newContext({ baseURL: e2eOrigin(), viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }), worker = await context.newPage();
    try {
        await login(worker, 'worker');
        const [pick] = await tasks(page, f, 'PICK');
        await start(worker, pick!.id);
        await move(worker, f.sku.code, f.store.code, f.pack.code, 3);
        await worker.getByRole('button', { name: 'Confirm', exact: true }).click();
        await expect(worker.getByTestId('remaining')).toHaveText('5');
        await move(worker, f.sku.code, f.store.code, f.pack.code, 5);
        await worker.getByRole('button', { name: 'Confirm', exact: true }).click();
        await expect(worker.getByTestId('remaining')).toHaveText('0');
        await refresh(page, f, 8);
        await page.getByRole('button', { name: 'Create packing task', exact: true }).click();
        const [pack] = await waitTasks(page, f, 'PACK');
        await start(worker, pack!.id);
        await scanPackage(worker, f, page);
        await worker.getByRole('button', { name: 'Confirm pack', exact: true }).click();
        await expect(worker.getByTestId('remaining')).toHaveText('0');
        await page.getByLabel('Staging location').selectOption(f.stage.id);
        await page.getByRole('button', { name: 'Create staging tasks', exact: true }).click();
        for (const t of await waitTasks(page, f, 'STAGE')) {
            await start(worker, t.id);
            await move(worker, f.sku.code, f.pack.code, f.stage.code, t.remaining);
            const d = outboundDetailSchema.parse(await (await page.request.get(`${f.base}/orders/${f.orderId}/outbound`)).json());
            await worker.getByLabel('Scan package', { exact: true }).fill(d.package!.code);
            await worker.getByRole('button', { name: 'Confirm', exact: true }).click();
            await expect(worker.getByTestId('remaining')).toHaveText('0');
        }
        await page.getByRole('button', { name: 'Create dispatch task', exact: true }).click();
        const [dispatch] = await waitTasks(page, f, 'DISPATCH');
        await start(worker, dispatch!.id);
        await scanPackage(worker, f, page);
        let lost = false;
        await worker.route(`**/tasks/${dispatch!.id}/confirm`, async (route) => { const response = await route.fetch(); expect(response.ok()).toBe(true); lost = true; await route.abort('failed'); });
        await worker.getByRole('button', { name: 'Confirm dispatch', exact: true }).click();
        await expect.poll(() => lost).toBe(true);
        await expect(worker.getByRole('button', { name: 'Retry same request' })).toBeVisible();
        await worker.unroute(`**/tasks/${dispatch!.id}/confirm`);
        await worker.reload();
        await worker.getByRole('button', { name: 'Retry same request' }).click();
        await expect(worker.getByTestId('remaining')).toHaveText('0');
        await page.reload();
        await expect(page.getByTestId('order-status')).toHaveText('Dispatched');
        const o = orderSchema.parse(await (await page.request.get(`${f.base}/orders/${f.orderId}`)).json());
        expect(o.lines[0]).toMatchObject({ dispatched: 8, custody: 0, storage: 0 });
    }
    finally {
        await context.close();
    }
});
test('cancellation after partial pick requires worker stop acknowledgement, manager verification and scanned recovery', async ({ page, browser }) => {
    test.setTimeout(120000);
    const f = await fixture(page), context = await browser.newContext({ baseURL: e2eOrigin(), viewport: { width: 390, height: 844 } }), worker = await context.newPage();
    try {
        await login(worker, 'worker');
        const [pick] = await tasks(page, f, 'PICK');
        await start(worker, pick!.id);
        await move(worker, f.sku.code, f.store.code, f.pack.code, 3);
        await worker.getByRole('button', { name: 'Confirm', exact: true }).click();
        await expect(worker.getByTestId('remaining')).toHaveText('5');
        await refresh(page, f, 3);
        const pickRow = page.getByRole('table', { name: 'Order tasks' }).getByRole('row').filter({ hasText: 'Pick' });
        await expect(pickRow).toHaveCount(1);
        await expect(pickRow).toContainText('In progress');
        await expect(pickRow.getByRole('cell').nth(2)).toHaveText('5');
        await page.getByLabel('Cancellation reason').fill('Verified customer cancellation');
        await page.getByRole('button', { name: 'Request cancellation', exact: true }).click();
        await expect(page.getByTestId('order-status')).toHaveText('Cancelling');
        await worker.reload();
        await worker.getByRole('button', { name: 'Acknowledge stop: no unrecorded movement', exact: true }).click();
        await expect(worker.getByRole('button', { name: 'Acknowledge stop: no unrecorded movement', exact: true })).toHaveCount(0);
        await page.getByText('Verify stopped work or a found short-pick remainder', { exact: true }).click();
        await page.getByLabel('Exception task').selectOption(pick!.id);
        await page.getByLabel('Scan verified source or package location').fill(f.store.code);
        await page.getByLabel('Scan verified item').fill(f.sku.code);
        await page.getByLabel('Verified source count').fill('7');
        await page.getByLabel('Reconciliation reason').fill('Counted the source with the worker');
        await page.getByLabel('I verified that no unrecorded movement occurred').check();
        await page.getByRole('button', { name: 'Reconcile task remainder', exact: true }).click();
        await expect.poll(async () => (await tasks(page, f, 'PICK')).length).toBe(0);
        await page.getByText('Direct verified physical recovery', { exact: true }).click();
        const d = outboundDetailSchema.parse(await (await page.request.get(`${f.base}/orders/${f.orderId}/outbound`)).json());
        await page.getByLabel('Custody to recover').selectOption(d.custody[0]!.balanceId);
        await page.getByLabel('Recovery quantity').fill('3');
        await page.getByLabel('Recovery destination').selectOption(f.store.id);
        await page.getByLabel('Recovery purpose').selectOption('CANCEL');
        await page.getByLabel('Directed condition').selectOption('ACCEPTED');
        await page.getByLabel('Recovery assignee').selectOption(f.workerId);
        await page.getByLabel('Recovery reason').fill('Return the cancelled goods to storage');
        await page.getByRole('button', { name: 'Create recovery task', exact: true }).click();
        const [rec] = await waitTasks(page, f, 'RECOVERY');
        await start(worker, rec!.id);
        await move(worker, f.sku.code, f.pack.code, f.store.code, 3);
        await worker.getByLabel('Verified condition').selectOption('ACCEPTED');
        await worker.getByRole('button', { name: 'Confirm', exact: true }).click();
        await expect(worker.getByTestId('remaining')).toHaveText('0');
        await page.reload();
        await expect(page.getByTestId('order-status')).toHaveText('Cancelled');
        expect((orderSchema.parse(await (await page.request.get(`${f.base}/orders/${f.orderId}`)).json())).commitments[0]!.r).toBe(8);
    }
    finally {
        await context.close();
    }
});
test('a held pick is never shown as recorded and the worker can still report it; the manager sees and audits it', async ({ page, browser }) => {
    test.setTimeout(120000);
    const f = await fixture(page), context = await browser.newContext({ baseURL: e2eOrigin(), viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }), worker = await context.newPage();
    try {
        await login(worker, 'worker');
        const [pick] = await tasks(page, f, 'PICK');
        await start(worker, pick!.id);
        const location = await (await page.request.get(`${f.base}/locations/${f.store.id}`)).json() as { version: number; type: string; capabilities: string[]; unitCapacity: number; maxWeightG: number | null; spatial: object };
        const { version, type, capabilities, unitCapacity, maxWeightG, spatial } = location;
        const blocked = await page.request.put(`${f.base}/locations/${f.store.id}`, { data: { expectedVersion: version, active: true, blocked: true, type, capabilities, unitCapacity, maxWeightG, spatial }, headers: { Origin: e2eOrigin(), 'Idempotency-Key': randomUUID() } });
        expect(blocked.ok(), await blocked.text()).toBe(true);
        await move(worker, f.sku.code, f.store.code, f.pack.code, 3);
        await worker.getByRole('button', { name: 'Confirm', exact: true }).click();
        await expect(worker.getByRole('alert')).toContainText(`Not recorded: Pick 3 units to ${f.pack.code}.`);
        await expect(worker.getByText(/: recorded\./)).toHaveCount(0);
        await expect(worker.getByTestId('remaining')).toHaveText('8');
        await worker.getByLabel('What did you find?').fill('Source aisle is blocked; nothing moved');
        await worker.getByRole('button', { name: 'Report problem', exact: true }).click();
        await expect(worker.getByText('Stopped pending manager verification.')).toBeVisible();

        await page.goto('/manager');
        await expect(page.getByRole('link', { name: 'Orders on hold' })).toBeVisible();
        await page.getByRole('link', { name: 'Open exceptions' }).click();
        await expect(page.getByText('Source aisle is blocked; nothing moved').first()).toBeVisible();
        await page.goto(`/manager/orders?order=${f.orderId}`);
        await page.getByRole('button', { name: 'Create packing task', exact: true }).click();
        await expect(page.getByRole('alert')).toContainText('Create packing task: not done. The order is on hold');
        await page.getByRole('link', { name: 'Audit trail' }).click();
        await expect(page.getByRole('table', { name: 'Audit trail' })).toContainText('Source aisle is blocked; nothing moved');
        expect((await worker.request.get(`${f.base}/audit`)).status()).toBe(403);
    }
    finally {
        await context.close();
    }
});
test('a manager withdraws a misdirected recovery task from the task list', async ({ page, browser }) => {
    test.setTimeout(120000);
    const f = await fixture(page), context = await browser.newContext({ baseURL: e2eOrigin(), viewport: { width: 390, height: 844 } }), worker = await context.newPage();
    try {
        await login(worker, 'worker');
        const [pick] = await tasks(page, f, 'PICK');
        await start(worker, pick!.id);
        await move(worker, f.sku.code, f.store.code, f.pack.code, 8);
        await worker.getByRole('button', { name: 'Confirm', exact: true }).click();
        await expect(worker.getByTestId('remaining')).toHaveText('0');
        // Hold real refreshed replies behind a barrier. The old static-heading helper returned
        // early here; the fixed helper must wait before any version-dependent cancellation.
        const gate = Promise.withResolvers<void>();
        let repliesReady = 0, refreshFinished = false;
        const pattern = new RegExp(`/orders/${f.orderId}(/outbound)?$`);
        await page.route(pattern, async (route: Route) => {
            const response = await route.fetch();
            repliesReady += 1;
            await gate.promise;
            await route.fulfill({ response });
        });
        const pendingRefresh = refresh(page, f, 8).then(() => { refreshFinished = true; });
        try {
            await expect.poll(() => repliesReady).toBe(2);
            expect(refreshFinished).toBe(false);
        } finally {
            gate.resolve();
            await pendingRefresh;
            await page.unroute(pattern);
        }
        await page.getByLabel('Cancellation reason').fill('Customer cancelled');
        await page.getByRole('button', { name: 'Request cancellation', exact: true }).click();
        await expect(page.getByTestId('order-status')).toHaveText('Cancelling');
        const order = outboundDetailSchema.parse(await (await page.request.get(`${f.base}/orders/${f.orderId}/outbound`)).json());
        await cmd(page.request, `${f.base}/orders/${f.orderId}/recovery-tasks`, { balanceId: order.custody[0]!.balanceId, quantity: 8, destinationLocationId: f.stage.id, purpose: 'CANCEL', condition: 'RESTRICTED', assigneeUserId: f.workerId, reason: 'Wrong destination' });
        const [recovery] = await waitTasks(page, f, 'RECOVERY');
        await page.goto('/manager/tasks');
        await page.getByLabel('Type', { exact: true }).selectOption('RECOVERY');
        const row = page.locator(`[data-task="${recovery!.id}"]`);
        await expect(row.getByRole('link', { name: /^O/ })).toBeVisible();
        await row.getByRole('button', { name: 'Cancel…' }).click();
        await row.getByLabel('Reason').fill('Wrong destination');
        await row.getByRole('button', { name: 'Cancel task' }).click();
        await expect.poll(async () => (await tasks(page, f, 'RECOVERY')).length).toBe(0);
    }
    finally {
        await context.close();
    }
});
