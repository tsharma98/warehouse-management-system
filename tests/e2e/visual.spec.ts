import { randomUUID } from 'node:crypto';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { assigneeListSchema, balanceListSchema, commandResponseSchema, exceptionListSchema, inventorySummarySchema, locationListSchema, orderSchema, outboundDetailSchema } from '../../packages/contracts/src/index.js';
import { e2eOrigin, seededAccount } from './env.js';

/**
 * The visual views (VISUAL-WMS): floor plan, control tower, quantities of orders, and the worker's
 * result. Every figure is compared with the API, never with a number written here twice.
 */
const spatial = (aisle: string | null, rack: string | null) => ({ x: null, y: null, z: null, width: null, height: null, depth: null, aisle, rack, level: null });

async function signIn(page: Page, role: 'manager' | 'worker') {
  const account = seededAccount(role);
  await page.goto('/login');
  await page.getByLabel('Username').fill(account.username);
  await page.getByLabel('Password').fill(account.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL(new RegExp(`/${role}$`));
}
async function command(page: Page, path: string, body: object, method: 'post' | 'put' = 'post'): Promise<unknown> {
  const response = await page.request[method](path, { data: body, headers: { Origin: e2eOrigin(), 'Idempotency-Key': randomUUID() } });
  expect(response.ok(), await response.text()).toBe(true);
  return commandResponseSchema.parse(await response.json()).result;
}
const read = async (page: Page, path: string): Promise<unknown> => (await page.request.get(path)).json();

/** One zone: a storage place whose weight limit is tighter, an empty one, a blocked one, a dock and a packing place. */
async function fixture(page: Page) {
  await signIn(page, 'manager');
  const me = (await read(page, '/api/v1/auth/me')) as { user: { id: string }; memberships: { warehouseId: string }[] };
  const base = `/api/v1/warehouses/${me.memberships[0]!.warehouseId}`;
  const run = randomUUID().slice(0, 8).toUpperCase();
  const zone = (await command(page, `${base}/zones`, { code: `Z${run}`, name: `Visual ${run}` })) as { id: string; code: string };
  const location = async (prefix: string, type: string, values: object = {}) =>
    (await command(page, `${base}/locations`, { zoneId: zone.id, code: `${prefix}${run}`, type, blocked: false, capabilities: [], unitCapacity: 100, maxWeightG: null, spatial: spatial(null, null), ...values })) as { id: string; code: string };
  const store = await location('S1', 'STORAGE', { maxWeightG: 10_000, spatial: spatial('A', '1') });
  const free = await location('S2', 'STORAGE', { spatial: spatial('A', '2') });
  const blocked = await location('S3', 'STORAGE', { blocked: true, spatial: spatial('A', '3') });
  const dock = await location('R', 'RECEIVING');
  const pack = await location('P', 'PACKING');
  const sku = (await command(page, `${base}/skus`, { code: `V${run}`, name: `Visual ${run}`, batchTracked: false, expiryTracked: false, requiredCapabilities: [], unitWeightG: 1000, unitCost: '1', identifiers: [] })) as { id: string; code: string };
  const gain = (to: { id: string }, quantity: number) =>
    command(page, `${base}/inventory/adjustments/gain`, { skuId: sku.id, locationId: to.id, quantity, reason: 'Verified count', batchCode: null, expiryDate: null, receivedAt: null, discoveredAt: '2026-01-01T00:00:00.000Z' });
  return { base, run, userId: me.user.id, zone, store, free, blocked, dock, pack, sku, gain };
}
type Fixture = Awaited<ReturnType<typeof fixture>>;

const tile = (page: Page, code: string) => page.locator(`[data-tile="${code}"]`);
/** Reserves and releases an order, and returns its pick task. */
async function released(page: Page, f: Fixture, quantity: number, assigneeUserId: string) {
  const created = orderSchema.parse(await command(page, `${f.base}/orders`, { code: `O${f.run}`, lines: [{ skuId: f.sku.id, quantity }] }));
  const order = orderSchema.parse(await command(page, `${f.base}/orders/${created.id}/reserve`, { expectedVersion: created.version }));
  await command(page, `${f.base}/orders/${order.id}/release`, { expectedVersion: order.version, packingLocationId: f.pack.id, assigneeUserId });
  const outbound = async () => outboundDetailSchema.parse(await read(page, `${f.base}/orders/${order.id}/outbound`));
  return { id: order.id, outbound, pick: (await outbound()).tasks.find((task) => task.type === 'PICK')! };
}

test('the floor plan is used with the keyboard alone, and shows the tighter limit of a place', async ({ page }) => {
  const f = await fixture(page);
  await f.gain(f.store, 6);
  await page.goto(`/manager/floor-plan?zone=${f.zone.code}`);
  // 6 of 100 units, but 6 of 10 kg.
  await expect(tile(page, f.store.code)).toContainText('60% of weight');
  await expect(tile(page, f.free.code)).toContainText('Empty');
  await expect(tile(page, f.blocked.code)).toContainText('Blocked');
  await expect(page.getByText('Schematic: arranged by zone, aisle and rack. Not a measured drawing.')).toBeVisible();

  // Tab enters the zone at one tile, arrows move, Enter opens, Escape returns to the same tile.
  await page.getByRole('button', { name: 'Refresh', exact: true }).focus();
  for (let press = 0; press < 12 && !(await page.evaluate(() => document.activeElement?.hasAttribute('data-tile'))); press += 1) await page.keyboard.press('Tab');
  const entered = await page.evaluate(() => document.activeElement?.getAttribute('data-tile'));
  expect(entered).toBeTruthy();
  await tile(page, f.store.code).focus();
  await page.keyboard.press('ArrowRight');
  await expect(tile(page, f.free.code)).toBeFocused();
  await page.keyboard.press('ArrowLeft');
  await expect(tile(page, f.store.code)).toBeFocused();
  await page.keyboard.press('Enter');
  const drawer = page.getByRole('dialog', { name: f.store.code });
  await expect(drawer.getByRole('region', { name: 'Load and limits' })).toContainText('The weight limit is the tighter one: 60%.');
  await expect(drawer.getByRole('table', { name: `Stock at ${f.store.code}` }).getByRole('row').filter({ hasText: f.sku.code })).toContainText('6');
  await expect(page).toHaveURL(new RegExp(`location=${f.store.code}`));
  await page.keyboard.press('Escape');
  await expect(drawer).toHaveCount(0);
  await expect(tile(page, f.store.code)).toBeFocused();
});

test('figures on the floor plan and in inventory are those of the API', async ({ page }) => {
  const f = await fixture(page);
  await f.gain(f.store, 6);
  await f.gain(f.free, 5);
  const locations = locationListSchema.parse(await read(page, `${f.base}/locations?zoneId=${f.zone.id}&limit=200`)).items;
  const balances = balanceListSchema.parse(await read(page, `${f.base}/inventory/balances?skuId=${f.sku.id}`)).items;
  const total = balances.reduce((sum, balance) => sum + balance.quantity, 0);
  expect(total).toBe(11);

  await page.goto(`/manager/floor-plan?colour=product&sku=${f.sku.id}&zone=${f.zone.code}`);
  await expect(page.getByRole('status').filter({ hasText: f.sku.code })).toContainText(`${total} units of ${f.sku.code} in 2 locations.`);
  for (const balance of balances) await expect(tile(page, balance.locationCode)).toContainText(`${balance.quantity} units`);
  await expect(tile(page, f.blocked.code)).toContainText('Not here');

  await page.goto(`/manager/floor-plan?view=table&zone=${f.zone.code}`);
  const table = page.getByRole('table', { name: 'Locations on the floor plan' });
  await expect(table.getByRole('row')).toHaveCount(locations.length + 1);
  for (const location of locations) await expect(table.getByRole('row').filter({ hasText: location.code })).toContainText(`${location.load.effectiveUnits} / ${location.unitCapacity}`);

  await page.goto('/manager/inventory');
  const summary = inventorySummarySchema.parse(await read(page, `${f.base}/inventory/summary`));
  const row = page.getByRole('row').filter({ hasText: f.sku.code });
  await expect(row).toContainText(String(summary.skus.find((item) => item.skuId === f.sku.id)!.physical));
  await row.getByRole('link', { name: /Where is it/ }).click();
  await expect(page).toHaveURL(new RegExp(`floor-plan\\?.*sku=${f.sku.id}`));
});

test('the floor plan shows loading, a failed read with a retry, and an empty warehouse', async ({ page }) => {
  await fixture(page);
  const url = /\/api\/v1\/warehouses\/[^/]+\/locations\?/;
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  let fail = true;
  await page.route(url, async (route) => {
    await held;
    await (fail ? route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: { code: 'INTERNAL', message: 'Something went wrong.', requestId: 'test' } }) }) : route.continue());
  });
  await page.goto('/manager/floor-plan');
  await expect(page.getByRole('group', { name: 'Floor plan' })).toHaveCount(0);
  await expect(page.getByText('No zones yet')).toHaveCount(0);
  release();
  const retry = page.getByRole('button', { name: 'Try again' });
  await expect(retry).toBeVisible();
  fail = false;
  await retry.click();
  await expect(page.getByRole('group', { name: 'Floor plan' })).toBeVisible();
  await page.unroute(url);

  // Tasks missing: the plan stays, and says that its marks are incomplete.
  await page.route('**/tasks?*', (route) => route.abort('failed'));
  await page.reload();
  await expect(page.getByText('Tasks are unavailable right now, so their marks may be missing.')).toBeVisible();
  await expect(page.getByRole('group', { name: 'Floor plan' })).toBeVisible();
  await page.unroute('**/tasks?*');

  await page.route(/\/zones(\?|$)/, (route) => route.fulfill({ json: { items: [], total: 0, limit: 200, offset: 0 } }));
  await page.reload();
  await expect(page.getByText('No zones yet')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Set up zones' })).toBeVisible();
});

test('the control tower names a stopped task once and never calls an unread source good news', async ({ page }) => {
  const f = await fixture(page);
  await command(page, `${f.base}/inbound-orders`, { code: `IN${f.run}`, expectedDate: '2026-12-20', receivingLocationId: f.dock.id, receiptAssigneeUserId: f.userId, lines: [{ skuId: f.sku.id, expectedQuantity: 10 }] });
  const { items } = (await read(page, `${f.base}/tasks?status=ACTIVE&limit=200`)) as { items: { id: string; sku: { code: string } | null }[] };
  const receipt = items.find((task) => task.sku?.code === f.sku.code)!;
  await command(page, `${f.base}/tasks/${receipt.id}/start`, {});
  await command(page, `${f.base}/tasks/${receipt.id}/report-exception`, { note: `Crushed ${f.run}`, observedQuantity: 4 });
  expect(exceptionListSchema.parse(await read(page, `${f.base}/exceptions?status=OPEN&limit=200`)).items.length).toBeGreaterThan(0);

  await page.goto('/manager');
  const list = page.getByRole('list', { name: 'Needs attention' });
  await expect(list.getByRole('listitem').first()).toBeVisible();
  // Several of a kind are one line; opened, it names every one of them.
  const closed = list.getByRole('button', { name: /^Show all/ });
  while ((await closed.count()) > 0) await closed.first().click();
  await expect(list.getByRole('link').filter({ hasText: f.sku.code })).toHaveCount(1);

  await page.route('**/exceptions?*', (route) => route.abort('failed'));
  await page.reload();
  await expect(page.getByText(/Not complete: .*exceptions.* could not be read\./i)).toBeVisible();
  await expect(page.getByText('Nothing waits for you.')).toHaveCount(0);
});

test('the new views read one warehouse only, and a worker cannot open them', async ({ page, browser }) => {
  const f = await fixture(page);
  const warehouses = new Set<string>();
  page.on('request', (request) => {
    const warehouse = /\/warehouses\/([0-9a-f-]{36})/.exec(request.url())?.[1];
    if (warehouse) warehouses.add(warehouse);
  });
  for (const path of ['', '/floor-plan', '/inventory', '/tasks', '/planning']) {
    await page.goto(`/manager${path}`);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await page.waitForLoadState('networkidle');
  }
  expect([...warehouses]).toEqual([f.base.split('/').at(-1)]);
  expect((await page.request.get(`/api/v1/warehouses/${randomUUID()}/locations`)).ok()).toBe(false);

  const context = await browser.newContext({ baseURL: e2eOrigin() });
  const worker = await context.newPage();
  await signIn(worker, 'worker');
  await worker.goto('/manager/floor-plan');
  await expect(worker.getByRole('group', { name: 'Floor plan' })).toHaveCount(0);
  await expect(worker.getByRole('heading', { name: 'Floor plan' })).toHaveCount(0);
  expect((await worker.request.get(`${f.base}/locations`)).status()).toBe(403);
  await context.close();
});

test('a cancelled order accounts for every picked unit: returned, lost and still with the order', async ({ page }) => {
  const f = await fixture(page);
  await f.gain(f.store, 8);
  const order = await released(page, f, 8, f.userId);
  await command(page, `${f.base}/tasks/${order.pick.id}/start`, {});
  await command(page, `${f.base}/tasks/${order.pick.id}/confirm`, { type: 'PICK', quantity: 8, sourceLocationScan: f.store.code, destinationLocationScan: f.pack.code, skuScan: f.sku.code, batchScan: null });

  await page.goto(`/manager/orders/${order.id}`);
  const progress = page.getByRole('region', { name: 'Progress', exact: true });
  await expect(progress).toContainText('8 of 8 units picked.');
  const { version } = orderSchema.parse(await read(page, `${f.base}/orders/${order.id}`));
  await command(page, `${f.base}/orders/${order.id}/cancel`, { expectedVersion: version, reason: 'Customer cancelled' });

  const custodyId = (await order.outbound()).custody[0]!.balanceId;
  await command(page, `${f.base}/orders/${order.id}/recovery-tasks`, { balanceId: custodyId, quantity: 5, destinationLocationId: f.store.id, purpose: 'CANCEL', condition: 'ACCEPTED', assigneeUserId: f.userId, reason: 'Return to storage' });
  const recovery = (await order.outbound()).tasks.find((task) => task.type === 'RECOVERY')!;
  await command(page, `${f.base}/tasks/${recovery.id}/start`, {});
  await command(page, `${f.base}/tasks/${recovery.id}/confirm`, { type: 'RECOVERY', quantity: 5, sourceLocationScan: f.pack.code, destinationLocationScan: f.store.code, skuScan: f.sku.code, batchScan: null, condition: 'ACCEPTED', expiryDate: null });
  const custody = balanceListSchema.parse(await read(page, `${f.base}/inventory/balances?skuId=${f.sku.id}`)).items.find((balance) => balance.commitmentId)!;
  await command(page, `${f.base}/inventory/adjustments/loss`, { balanceId: custody.id, expectedVersion: custody.version, quantity: 2, reason: 'Verified: two units destroyed' });

  await page.reload();
  await expect(page.getByRole('list', { name: 'Order progress' })).toHaveCount(0);
  const account = page.getByRole('region').filter({ hasText: '8 units were picked. Where are they now?' });
  for (const [label, count] of [['Returned', 5], ['Recorded as lost', 2], ['Still with this order', 1]] as const) await expect(account.getByRole('listitem').filter({ hasText: label }).first()).toContainText(`${count}`);
  await expect(page.getByTestId('order-status')).toHaveText('Cancelling');
});

/** Whole message on the screen, and not below the fixed header. */
async function expectOnScreen(message: Locator) {
  await expect(message).toBeVisible();
  await expect(message).toBeInViewport({ ratio: 1 });
  // After a reload the message moves once, when the task has been read: between the two it has no position.
  await expect.poll(async () => (await message.boundingBox())?.y ?? -1).toBeGreaterThanOrEqual(56);
}

for (const viewport of [{ width: 390, height: 844 }, { width: 360, height: 640 }]) {
  test(`every result of Confirm is on the worker's screen at ${viewport.width} × ${viewport.height}`, async ({ page, browser }) => {
    const f = await fixture(page);
    await f.gain(f.store, 8);
    const workerId = assigneeListSchema.parse(await read(page, `${f.base}/tasks/assignees`)).items.find((person) => person.role === 'WORKER')!.userId;
    const { pick } = await released(page, f, 8, workerId);
    const context = await browser.newContext({ baseURL: e2eOrigin(), viewport });
    const worker = await context.newPage();
    await signIn(worker, 'worker');
    await worker.goto(`/worker/tasks/${pick.id}`);
    await worker.getByRole('button', { name: 'Start task' }).click();
    const form = worker.getByRole('form', { name: 'Confirm task' });
    const source = form.getByLabel('Scan source location');
    const destination = form.getByLabel('Scan destination location');
    const confirm = async (quantity: number, to = f.pack.code) => {
      await source.fill(f.store.code);
      await form.getByLabel('Scan item (SKU or barcode)').fill(f.sku.code);
      await destination.fill(to);
      await form.getByLabel('Actual quantity').fill(String(quantity));
      await form.getByRole('button', { name: 'Confirm', exact: true }).click();
    };
    const url = `**/tasks/${pick.id}/confirm`;

    // Refused, twice in a row: the reason is on the screen, and the refused entry is marked and has the focus.
    for (const wrong of [f.free.code, f.dock.code]) {
      await confirm(1, wrong);
      await expectOnScreen(worker.getByRole('alert').filter({ hasText: 'The scanned location is not the expected location.' }));
      await expect(destination).toBeFocused();
      await expect(destination).toHaveAttribute('aria-invalid', 'true');
      await expect(source).toHaveAttribute('aria-invalid', 'false');
    }
    await destination.fill(f.pack.code);
    await expect(destination).toHaveAttribute('aria-invalid', 'false');

    // On its way, then recorded: the next scan can start at once.
    let release = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    await worker.route(url, async (route) => {
      await held;
      await route.continue();
    });
    await confirm(2);
    await expectOnScreen(worker.getByRole('alert').filter({ hasText: `Sending: Pick 2 units to ${f.pack.code}…` }));
    release();
    await expectOnScreen(worker.getByRole('status').filter({ hasText: `Pick 2 units to ${f.pack.code}: recorded.` }));
    await expect(worker.getByTestId('remaining')).toHaveText('6');
    await expect(source).toBeFocused();
    await expectOnScreen(worker.getByRole('status').filter({ hasText: 'recorded.' }));
    await worker.unroute(url);

    // No answer: also after a reload.
    await worker.route(url, async (route) => {
      await route.fetch();
      await route.abort('connectionreset');
    });
    await confirm(1);
    const unknown = worker.getByRole('alert').filter({ hasText: `Not confirmed yet: Pick 1 unit to ${f.pack.code}` });
    await expectOnScreen(unknown);
    await worker.reload();
    await expectOnScreen(unknown);
    await worker.unroute(url);
    await worker.getByRole('button', { name: 'Check status' }).click();
    await expectOnScreen(worker.getByRole('status').filter({ hasText: 'Pick 1 unit' }));
    await expect(worker.getByTestId('remaining')).toHaveText('5');

    if (viewport.width === 360) {
      // Completed: the form is gone, the result stays.
      await confirm(5);
      await expectOnScreen(worker.getByRole('status').filter({ hasText: 'Task completed.' }));
      await expect(form).toHaveCount(0);
    } else {
      // A hold moved nothing, and says so.
      const { version, type, capabilities, unitCapacity, maxWeightG, spatial: position } = (await read(page, `${f.base}/locations/${f.store.id}`)) as { version: number; type: string; capabilities: string[]; unitCapacity: number; maxWeightG: number | null; spatial: object };
      await command(page, `${f.base}/locations/${f.store.id}`, { expectedVersion: version, active: true, blocked: true, type, capabilities, unitCapacity, maxWeightG, spatial: position }, 'put');
      await confirm(1);
      await expectOnScreen(worker.getByRole('alert').filter({ hasText: `Not recorded: Pick 1 unit to ${f.pack.code}.` }));
      await expect(worker.getByTestId('remaining')).toHaveText('5');
    }
    await context.close();
  });
}

/** The warehouse's own date is what the server says, whatever this device's clock and time zone are. */
for (const timezoneId of ['Asia/Kolkata', 'UTC', 'America/Los_Angeles']) {
  test(`a new delivery proposes the warehouse date on a device in ${timezoneId}`, async ({ browser }) => {
    const context = await browser.newContext({ baseURL: e2eOrigin(), timezoneId });
    const page = await context.newPage();
    const f = await fixture(page);
    const summaryUrl = `${f.base}/inventory/summary`;
    const summary = inventorySummarySchema.parse(await read(page, summaryUrl));
    const date = page.getByLabel('Expected date');
    await page.goto('/manager/inbound/new');
    await expect(date).toHaveValue(summary.businessDate);

    // 03:11 on 15 December in India. The date was the 14th in UTC and in Los Angeles.
    let businessDate = '2026-12-15';
    await page.route(`**${summaryUrl}`, (route) => route.fulfill({ json: { ...summary, businessDate } }));
    await page.clock.setFixedTime(new Date('2026-12-14T21:41:00Z'));
    await page.reload();
    await expect(date).toHaveValue('2026-12-15');
    await expect(page.getByText('Today in the warehouse: 2026-12-15')).toBeVisible();
    // Midnight passes while the form is open: the proposal follows, a date that was chosen does not.
    businessDate = '2026-12-16';
    await page.reload();
    await expect(date).toHaveValue('2026-12-16');
    await date.fill('2026-12-24');
    await expect(page.getByText('Today in the warehouse: 2026-12-16')).toBeVisible();
    await expect(date).toHaveValue('2026-12-24');
    await context.close();
  });
}

test('a new delivery proposes no date when the warehouse date could not be read', async ({ page }) => {
  await fixture(page);
  await page.route('**/inventory/summary', (route) => route.fulfill({ status: 400, json: { error: { code: 'VALIDATION', message: 'No.', requestId: 'test' } } }));
  await page.goto('/manager/inbound/new');
  await expect(page.getByText('The date of the warehouse could not be read. Enter the date yourself.')).toBeVisible();
  await expect(page.getByLabel('Expected date')).toHaveValue('');
});

/** A delivery of 10: 4 accepted at the dock, 1 in storage, 5 picked for an order. */
async function partlyPicked(page: Page, f: Fixture) {
  const assigneeUserId = f.userId;
  const work = async (id: string, body: object) => {
    await command(page, `${f.base}/tasks/${id}/start`, {});
    return command(page, `${f.base}/tasks/${id}/confirm`, body);
  };
  const delivery = (await command(page, `${f.base}/inbound-orders`, { code: `IN${f.run}`, expectedDate: '2026-12-20', receivingLocationId: f.dock.id, receiptAssigneeUserId: assigneeUserId, lines: [{ skuId: f.sku.id, expectedQuantity: 10 }] })) as { id: string };
  const { lines } = (await read(page, `${f.base}/inbound-orders/${delivery.id}`)) as { lines: { receiptTaskId: string }[] };
  const { lotId } = (await work(lines[0]!.receiptTaskId, { type: 'RECEIPT', quantity: 10, locationScan: f.dock.code, skuScan: f.sku.code, batchCode: null, expiryDate: null })) as { lotId: string };
  const atDock = async (condition: string) => balanceListSchema.parse(await read(page, `${f.base}/inventory/balances?lotId=${lotId}`)).items.find((balance) => balance.condition === condition)!.id;
  const qc = (await command(page, `${f.base}/inbound/qc-tasks`, { sourceBalanceId: await atDock('PENDING_QC'), quantity: 10, assigneeUserId })) as { id: string };
  await work(qc.id, { type: 'QC', accepted: 10, held: 0, rejected: 0, locationScan: f.dock.code, skuScan: f.sku.code, batchScan: null });
  const put = (await command(page, `${f.base}/inbound/putaway-tasks`, { sourceBalanceId: await atDock('ACCEPTED'), quantity: 6, destinationLocationId: f.store.id, assigneeUserId })) as { id: string };
  await work(put.id, { type: 'PUTAWAY', quantity: 6, sourceLocationScan: f.dock.code, destinationLocationScan: f.store.code, skuScan: f.sku.code, batchScan: null });
  const { pick } = await released(page, f, 5, assigneeUserId);
  await work(pick.id, { type: 'PICK', quantity: 5, sourceLocationScan: f.store.code, destinationLocationScan: f.pack.code, skuScan: f.sku.code, batchScan: null });
  return delivery.id;
}

test('a delivery shows goods picked for an order as picked, and offers putaway only for the rest', async ({ page }) => {
  const f = await fixture(page);
  await page.goto(`/manager/inbound/${await partlyPicked(page, f)}`);
  const states = page.getByRole('region', { name: 'Received units by state' });
  for (const [label, count] of [['Accepted, outside storage', 4], ['In storage', 1], ['Picked for an order', 5]] as const) await expect(states.getByRole('listitem').filter({ hasText: label })).toContainText(String(count));
  const goods = page.getByRole('table', { name: 'Received goods' });
  const picked = goods.getByRole('row').filter({ hasText: f.pack.code });
  await expect(picked).toContainText('Picked for an order');
  await expect(picked.getByRole('button')).toHaveCount(0);
  await expect(goods.getByRole('row').filter({ hasText: f.dock.code }).getByRole('button', { name: 'Put away…' })).toBeVisible();

  // Without the stock record nobody knows which of them are picked: nothing is claimed or offered.
  await page.route('**/inventory/balances?*', (route) => route.fulfill({ status: 400, json: { error: { code: 'VALIDATION', message: 'No.', requestId: 'test' } } }));
  await page.reload();
  await expect(page.getByText(/It is not known which goods outside storage are already picked/)).toBeVisible();
  await expect(states.getByRole('listitem').filter({ hasText: 'Outside storage, state not known' })).toContainText('9');
  await expect(goods.getByRole('button', { name: 'Put away…' })).toHaveCount(0);
  await page.unroute('**/inventory/balances?*');
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(goods.getByRole('button', { name: 'Put away…' })).toHaveCount(1);
});

// Last: it leaves more than 200 locations behind.
test('a warehouse with more than 200 locations: every place can be chosen, and the control tower stays short', async ({ page }) => {
  test.slow();
  const f = await fixture(page);
  const places: { id: string; code: string }[] = [];
  for (let index = 1; index <= 205; index += 1)
    places.push((await command(page, `${f.base}/locations`, { zoneId: f.zone.id, code: `A${f.run}${String(index).padStart(3, '0')}`, type: 'STORAGE', blocked: false, capabilities: [], unitCapacity: 1, maxWeightG: null, spatial: spatial('B', null) })) as { id: string; code: string });
  for (const place of places) await f.gain(place, 1);
  // The server lists by code: these come after the first page.
  const late = async (prefix: string, type: string) =>
    (await command(page, `${f.base}/locations`, { zoneId: f.zone.id, code: `ZZ${prefix}${f.run}`, type, blocked: false, capabilities: [], unitCapacity: 1000, maxWeightG: null, spatial: spatial(null, null) })) as { id: string; code: string };
  const packing = await late('P', 'PACKING');
  const staging = await late('S', 'STAGING');
  const storage = await late('T', 'STORAGE');
  await f.gain(storage, 7);
  const firstPage = locationListSchema.parse(await read(page, `${f.base}/locations?active=true&limit=200`));
  expect(firstPage.page.total).toBeGreaterThan(200);
  for (const place of [packing, staging, storage]) expect(firstPage.items.map((item) => item.id)).not.toContain(place.id);

  const created = orderSchema.parse(await command(page, `${f.base}/orders`, { code: `O${f.run}`, lines: [{ skuId: f.sku.id, quantity: 2 }] }));
  await command(page, `${f.base}/orders/${created.id}/reserve`, { expectedVersion: created.version });
  await page.goto(`/manager/orders/${created.id}`);
  await page.getByLabel('Packing location').selectOption(packing.code);
  await page.getByRole('button', { name: 'Release order', exact: true }).click();
  await expect(page.getByTestId('order-status')).toHaveText('Released');
  await expect(page.getByRole('region', { name: 'Package' })).toContainText(packing.code);
  await page.getByLabel('Staging location').selectOption(staging.code);
  await expect(page.getByRole('button', { name: 'Create staging tasks' })).toBeEnabled();
  await page.getByText('Direct verified physical recovery').click();
  await page.getByLabel('Recovery destination').selectOption(`${storage.code} · Storage`);

  const stock = balanceListSchema.parse(await read(page, `${f.base}/inventory/balances?locationId=${storage.id}`)).items[0]!;
  await page.goto('/manager/adjustments');
  await page.getByRole('button', { name: 'New adjustment' }).click();
  await page.getByLabel('Verified balance').selectOption(stock.id);
  await page.getByLabel('Adjustment quantity').fill('3');
  await page.getByLabel('Adjustment reason').fill('Verified count');
  await page.getByRole('button', { name: 'Record adjustment' }).click();
  await expect(page.getByRole('status').filter({ hasText: /^Adjustment recorded\.$/ })).toBeVisible();
  expect(balanceListSchema.parse(await read(page, `${f.base}/inventory/balances?locationId=${storage.id}`)).items[0]!.quantity).toBe(4);

  // 205 full places: one line in the list that opens to all, one card for the zone, and the way to the plan.
  await page.goto('/manager');
  const near = page.getByRole('listitem').filter({ hasText: 'places at 85 to 100% of a limit' });
  await near.getByRole('button', { name: /^Show all/ }).click();
  await expect(page.getByRole('list', { name: 'places at 85 to 100% of a limit' }).getByRole('link').filter({ hasText: f.run })).toHaveCount(205);
  await near.getByRole('button', { name: /^Hide/ }).click();
  await expect(page.locator('[data-tile]')).toHaveCount(0);
  const zones = page.getByRole('list', { name: 'Zones' });
  expect(await zones.locator('> li').count()).toBeLessThanOrEqual(12);
  const more = page.getByRole('button', { name: /^Show \d+ more zones?$/ });
  if (await more.count()) await more.click();
  const locations = locationListSchema.parse(await read(page, `${f.base}/locations?zoneId=${f.zone.id}&limit=200`));
  const card = zones.locator('> li').filter({ hasText: `Visual ${f.run}` });
  await expect(card).toContainText(`${locations.page.total} locations`);
  // Zone quantities are units; utilization is shown per location, never as a zone percentage.
  await expect(card.getByRole('definition').first()).toContainText('units stored');
  await expect(card).toContainText('Location utilization');
  await expect(card).not.toContainText(/\d+% of the zone/);
  await card.getByRole('link', { name: `Visual ${f.run}` }).click();
  await expect(page).toHaveURL(new RegExp(`floor-plan\\?zone=${f.zone.code}`));
});
