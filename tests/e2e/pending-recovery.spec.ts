import { randomUUID } from 'node:crypto';
import { expect, test, type BrowserContext, type Locator, type Page } from '@playwright/test';
import { balanceListSchema, commandResponseSchema, exceptionListSchema, exceptionSchema, inboundOrderSummarySchema, movementListSchema, orderSchema, outboundDetailSchema, type Order } from '../../packages/contracts/src/index.js';
import { e2eOrigin, secondManager, seededAccount } from './env.js';

/**
 * A manager command whose answer is lost must be settled, never repeated as a new one. Each test
 * lets the server commit and then drops the response. Regression tests for the independent UX
 * review (UX-01 to UX-04), built on its reproducers.
 */
const SPATIAL = { x: null, y: null, z: null, width: null, height: null, depth: null, aisle: null, rack: null, level: null };

async function command(page: Page, path: string, body: object): Promise<unknown> {
  const response = await page.request.post(path, { data: body, headers: { Origin: e2eOrigin(), 'Idempotency-Key': randomUUID() } });
  expect(response.ok(), await response.text()).toBe(true);
  return commandResponseSchema.parse(await response.json()).result;
}
const read = async (page: Page, path: string): Promise<unknown> => (await page.request.get(path)).json();

async function fixture(page: Page) {
  const account = seededAccount('manager');
  await page.goto('/login');
  await page.getByLabel('Username').fill(account.username);
  await page.getByLabel('Password').fill(account.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL(/\/manager$/);
  const me = (await read(page, '/api/v1/auth/me')) as { user: { id: string }; memberships: { warehouseId: string }[] };
  const base = `/api/v1/warehouses/${me.memberships[0]!.warehouseId}`;
  const run = randomUUID().slice(0, 8).toUpperCase();
  const zone = (await command(page, `${base}/zones`, { code: `Z${run}`, name: `Recovery ${run}` })) as { id: string };
  const location = async (type: string) =>
    (await command(page, `${base}/locations`, { zoneId: zone.id, code: `${type}${run}`, type, blocked: false, capabilities: [], unitCapacity: 200, maxWeightG: null, spatial: SPATIAL })) as { id: string; code: string };
  const [dock, store, pack] = [await location('RECEIVING'), await location('STORAGE'), await location('PACKING')];
  const sku = (await command(page, `${base}/skus`, { code: `PR${run}`, name: `Recovery ${run}`, batchTracked: false, expiryTracked: false, requiredCapabilities: [], unitWeightG: 1000, unitCost: '1', identifiers: [] })) as { id: string; code: string };
  return { base, run, userId: me.user.id, dock, store, pack, sku };
}
type Fixture = Awaited<ReturnType<typeof fixture>>;

const expectation = async (page: Page, f: Fixture) =>
  inboundOrderSummarySchema.parse(await command(page, `${f.base}/inbound-orders`, { code: `IN${f.run}`, expectedDate: '2026-12-20', receivingLocationId: f.dock.id, receiptAssigneeUserId: f.userId, lines: [{ skuId: f.sku.id, expectedQuantity: 10 }] }));
const gain = (page: Page, f: Fixture, quantity: number) =>
  command(page, `${f.base}/inventory/adjustments/gain`, { skuId: f.sku.id, locationId: f.store.id, quantity, reason: 'Verified count', batchCode: null, expiryDate: null, receivedAt: null, discoveredAt: '2026-01-01T00:00:00.000Z' });
const orderOf = async (page: Page, f: Fixture, id: string) => orderSchema.parse(await read(page, `${f.base}/orders/${id}`));
const createOrder = async (page: Page, f: Fixture, quantity: number) => orderSchema.parse(await command(page, `${f.base}/orders`, { code: `O${f.run}`, lines: [{ skuId: f.sku.id, quantity }] }));
const reserve = async (page: Page, f: Fixture, order: Order) => orderSchema.parse(await command(page, `${f.base}/orders/${order.id}/reserve`, { expectedVersion: order.version }));
const exceptions = async (page: Page, f: Fixture, inboundOrderId: string) => exceptionListSchema.parse(await read(page, `${f.base}/exceptions?inboundOrderId=${inboundOrderId}`)).items;

/** Commits every matching command but drops its answer until `restore`; records what the browser sent. */
async function loseAnswers(page: Page, pattern: string) {
  const sent: { key: string | undefined; body: string | null }[] = [];
  let lost = true;
  await page.route(pattern, async (route) => {
    sent.push({ key: route.request().headers()['idempotency-key'], body: route.request().postData() });
    if (!lost) return route.continue();
    expect((await route.fetch()).ok()).toBe(true);
    await route.abort('connectionreset');
  });
  return { sent, restore: () => void (lost = false) };
}
const banner = (page: Page, label: string) => page.getByRole('alert').filter({ hasText: `Not confirmed yet: ${label}` });
/** The banner text also changes while a retry is on its way, so first wait until no command is saved any more. */
async function expectSettled(page: Page, pending: Locator) {
  await expect.poll(() => page.evaluate(() => Object.keys(localStorage).filter((key) => key.startsWith('wms.pending-command')))).toEqual([]);
  await expect(pending).toHaveCount(0);
}
/** The retry must be the very same request: same key, same payload. */
function expectSameRequestTwice(sent: { key: string | undefined; body: string | null }[]) {
  expect(sent).toHaveLength(2);
  expect(sent[0]!.key).toBeTruthy();
  expect(sent[1]).toEqual(sent[0]);
}

for (const path of ['the same page', 'navigation', 'reload'] as const) {
  test(`five unexpected units stay five after a lost answer: ${path}`, async ({ page }) => {
    const f = await fixture(page);
    const inbound = await expectation(page, f);
    const { sent, restore } = await loseAnswers(page, '**/unexpected-goods');
    await page.goto(`/manager/inbound/${inbound.id}`);
    await page.getByRole('button', { name: 'Report unexpected goods…' }).click();
    const drawer = page.getByRole('dialog', { name: 'Unexpected goods', exact: true });
    await drawer.getByLabel('What happened?').selectOption('UNIDENTIFIED');
    await drawer.getByLabel('Quantity', { exact: true }).fill('5');
    await drawer.getByLabel('Description', { exact: true }).fill('Five units physically found');
    await drawer.getByRole('button', { name: 'Report unexpected goods', exact: true }).click();

    const pending = banner(page, `Report 5 unexpected units on ${inbound.code}`);
    await expect(pending).toBeVisible();
    await expect(drawer).toHaveCount(0);
    if (path === 'navigation') {
      await page.getByRole('link', { name: 'Inventory', exact: true }).click();
      await expect(page.getByRole('heading', { name: 'Inventory', level: 1 })).toBeVisible();
      await page.getByRole('link', { name: 'Inbound', exact: true }).first().click();
      await page.getByRole('link', { name: inbound.code, exact: true }).click();
    }
    if (path === 'reload') await page.reload();

    // No changed or second report can be started, here or where the same goods are handled next.
    await expect(pending).toBeVisible();
    await expect(page.getByRole('button', { name: 'Report unexpected goods…' })).toBeDisabled();
    await expect(page.getByRole('button', { name: 'Close expectation…' })).toBeDisabled();
    expect(sent).toHaveLength(1);

    restore();
    await pending.getByRole('button', { name: 'Retry same request' }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Report 5 unexpected units' })).toContainText('recorded.');
    await expect(pending).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Report unexpected goods…' })).toBeEnabled();
    expectSameRequestTwice(sent);
    const found = await exceptions(page, f, inbound.id);
    expect(found).toHaveLength(1);
    expect(found[0]!.unidentified).toMatchObject({ quantity: 5, remaining: 5 });
  });
}

test('identification and removal are settled once, and a pending one blocks both pages', async ({ page }) => {
  const f = await fixture(page);
  const inbound = await expectation(page, f);
  const reported = exceptionSchema.parse(await command(page, `${f.base}/inbound-orders/${inbound.id}/unexpected-goods`, { disposition: 'UNIDENTIFIED', quantity: 5, identifiers: [], description: 'Five units physically found' }));
  await page.goto(`/manager/inbound/${inbound.id}`);
  const card = page.locator(`[data-exception="${reported.id}"]`);

  // Identify 2 of 5: the answer is lost, the outcome is looked up instead of repeated.
  const identify = await loseAnswers(page, '**/identify');
  await card.getByRole('button', { name: 'Identify units…' }).click();
  const identifying = page.getByRole('dialog', { name: 'Identify units' });
  await identifying.getByLabel('SKU').selectOption(f.sku.id);
  await identifying.getByLabel('Quantity').fill('2');
  await identifying.getByRole('button', { name: 'Identify (stays restricted)' }).click();
  const pendingIdentify = banner(page, `Identify 2 units on ${inbound.code}`);
  await expect(pendingIdentify).toBeVisible();

  // The exception list shows the same goods: it must show the same unresolved command.
  await page.goto('/manager/exceptions');
  await expect(pendingIdentify).toBeVisible();
  await expect(card.getByRole('button', { name: 'Identify units…' })).toBeDisabled();
  await expect(card.getByRole('button', { name: 'Remove units…' })).toBeDisabled();
  await pendingIdentify.getByRole('button', { name: 'Check status' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Identify 2 units' })).toContainText('recorded.');
  expect(identify.sent).toHaveLength(1);
  expect((await exceptions(page, f, inbound.id)).find((item) => item.id === reported.id)!.unidentified).toMatchObject({ identified: 2, removed: 0, remaining: 3 });

  // Remove 1 of the remaining 3: reload, then retry exactly that request.
  const removal = await loseAnswers(page, '**/remove-unidentified');
  await card.getByRole('button', { name: 'Remove units…' }).click();
  const removing = page.getByRole('dialog', { name: 'Remove unidentified units' });
  await removing.getByLabel(/^Quantity/).fill('1');
  await removing.getByLabel(/^Reason/).fill('Returned to the carrier');
  await removing.getByRole('button', { name: 'Remove unidentified units' }).click();
  const pendingRemoval = banner(page, `Remove unidentified units on ${inbound.code}`);
  await expect(pendingRemoval).toBeVisible();
  await page.reload();
  await expect(card.getByRole('button', { name: 'Remove units…' })).toBeDisabled();
  removal.restore();
  await pendingRemoval.getByRole('button', { name: 'Retry same request' }).click();
  await expectSettled(page, pendingRemoval);
  expectSameRequestTwice(removal.sent);
  expect((await exceptions(page, f, inbound.id)).find((item) => item.id === reported.id)!.unidentified).toMatchObject({ identified: 2, removed: 1, remaining: 2 });
});

test('restricted goods removed with a lost answer leave once, from either page', async ({ page }) => {
  const f = await fixture(page);
  const inbound = await expectation(page, f);
  await command(page, `${f.base}/inbound-orders/${inbound.id}/unexpected-goods`, { disposition: 'ACCEPTED', quantity: 7, skuScan: f.sku.code, batchCode: null, expiryDate: null, note: null });
  await page.goto(`/manager/inbound/${inbound.id}`);
  const removal = await loseAnswers(page, '**/inbound/balances/*/remove');
  await page.getByRole('table', { name: 'Received goods' }).getByRole('button', { name: 'Remove…' }).click();
  const drawer = page.getByRole('dialog', { name: 'Remove goods' });
  await drawer.getByLabel(/^Units removed/).fill('3');
  await drawer.getByLabel('Reason').fill('Returned to the supplier');
  await drawer.getByRole('button', { name: 'Record removal' }).click();
  const pending = banner(page, `Remove ${f.sku.code}`);
  await expect(pending).toBeVisible();
  await expect(page.getByRole('table', { name: 'Received goods' }).getByRole('button', { name: 'Remove…' })).toBeDisabled();

  await page.goto('/manager/exceptions');
  const card = page.getByRole('listitem').filter({ hasText: inbound.code });
  await expect(card.getByRole('button', { name: 'Remove goods…' })).toBeDisabled();
  removal.restore();
  await pending.getByRole('button', { name: 'Retry same request' }).click();
  await expectSettled(page, pending);
  await expect(card.getByRole('button', { name: 'Remove goods…' })).toBeEnabled();
  expectSameRequestTwice(removal.sent);
  const balances = balanceListSchema.parse(await read(page, `${f.base}/inventory/balances?skuId=${f.sku.id}`)).items;
  expect(balances.reduce((sum, balance) => sum + balance.quantity, 0)).toBe(4);
});

test('a second tab opened before the loss shows the pending command instead of sending another', async ({ page, context }) => {
  const f = await fixture(page);
  const inbound = await expectation(page, f);
  const other = await context.newPage();
  for (const tab of [page, other]) await tab.goto(`/manager/inbound/${inbound.id}`);
  await loseAnswers(page, '**/unexpected-goods');
  const otherTab = await loseAnswers(other, '**/unexpected-goods');
  const report = async (tab: Page, quantity: string) => {
    await tab.getByRole('button', { name: 'Report unexpected goods…' }).click();
    const drawer = tab.getByRole('dialog', { name: 'Unexpected goods', exact: true });
    await drawer.getByLabel('What happened?').selectOption('UNIDENTIFIED');
    await drawer.getByLabel('Quantity', { exact: true }).fill(quantity);
    await drawer.getByLabel('Description', { exact: true }).fill('Units physically found');
    await drawer.getByRole('button', { name: 'Report unexpected goods', exact: true }).click();
  };
  await report(page, '5');
  await expect(banner(page, 'Report 5 unexpected units')).toBeVisible();
  await report(other, '6');
  await expect(banner(other, 'Report 5 unexpected units')).toBeVisible();
  expect(otherTab.sent).toHaveLength(0);
  expect(await exceptions(page, f, inbound.id)).toHaveLength(1);
});

test('a refused command keeps its drawer open with the reason and leaves nothing pending', async ({ page }) => {
  const f = await fixture(page);
  const inbound = await expectation(page, f);
  await page.goto(`/manager/inbound/${inbound.id}`);
  await page.getByRole('button', { name: 'Report unexpected goods…' }).click();
  const drawer = page.getByRole('dialog', { name: 'Unexpected goods', exact: true });
  await drawer.getByLabel('Quantity', { exact: true }).fill('5');
  await drawer.getByLabel('Scan item').fill(`NOSUCH${f.run}`);
  await drawer.getByRole('button', { name: 'Report unexpected goods', exact: true }).click();
  await expect(drawer.getByRole('alert')).toBeVisible();
  await expect(drawer.getByLabel('Quantity', { exact: true })).toHaveValue('5');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Report unexpected goods…' })).toBeEnabled();
  expect(await exceptions(page, f, inbound.id)).toHaveLength(0);
});

test('an unresolved order command blocks header and fulfilment actions in both directions', async ({ page }) => {
  const f = await fixture(page);
  await gain(page, f, 8);
  const order = await reserve(page, f, await createOrder(page, f, 8));
  await page.goto(`/manager/orders/${order.id}`);
  const button = (name: string) => page.getByRole('button', { name, exact: true });

  // Header command pending: nothing in fulfilment may be sent.
  const revalidate = await loseAnswers(page, '**/revalidate');
  await page.getByLabel('Packing location', { exact: true }).selectOption(f.pack.id);
  await page.getByLabel('Cancellation reason').fill('Customer changed their mind');
  await expect(button('Release order')).toBeEnabled();
  await button('Revalidate').click();
  const pendingCheck = banner(page, 'Revalidate reservation');
  await expect(pendingCheck).toBeVisible();
  await page.reload();
  await expect(pendingCheck).toBeVisible();
  await page.getByLabel('Packing location', { exact: true }).selectOption(f.pack.id);
  await page.getByLabel('Cancellation reason').fill('Customer changed their mind');
  for (const name of ['Revalidate', 'Reallocate', 'Release order', 'Request cancellation']) await expect(button(name)).toBeDisabled();
  revalidate.restore();
  await pendingCheck.getByRole('button', { name: 'Retry same request' }).click();
  await expectSettled(page, pendingCheck);
  expectSameRequestTwice(revalidate.sent);
  expect((await orderOf(page, f, order.id)).version).toBe(order.version + 1);

  // Fulfilment command pending: the header waits too.
  const release = await loseAnswers(page, '**/release');
  await button('Release order').click();
  const pendingRelease = banner(page, 'Release order');
  await expect(pendingRelease).toBeVisible();
  await page.reload();
  await expect(pendingRelease).toBeVisible();
  for (const name of ['Revalidate', 'Create packing task', 'Replace backing and regenerate picks']) await expect(button(name)).toBeDisabled();
  release.restore();
  await pendingRelease.getByRole('button', { name: 'Retry same request' }).click();
  await expectSettled(page, pendingRelease);
  await expect(button('Revalidate')).toBeEnabled();
  expectSameRequestTwice(release.sent);
  const outbound = outboundDetailSchema.parse(await read(page, `${f.base}/orders/${order.id}/outbound`));
  expect(outbound.tasks.filter((task) => task.type === 'PICK')).toHaveLength(1);
});

test('an allocation lost in the order list is settled on the order, not repeated', async ({ page }) => {
  const f = await fixture(page);
  await gain(page, f, 8);
  const order = await createOrder(page, f, 5);
  const allocation = await loseAnswers(page, '**/reserve');
  await page.goto(`/manager/orders?q=${order.code}`);
  const row = page.getByRole('row').filter({ hasText: order.code });
  await row.getByRole('button', { name: 'Allocate' }).click();
  await expect(row.getByRole('alert')).toContainText('Not confirmed yet: Allocate order');
  await expect(row.getByRole('button', { name: 'Allocate' })).toBeDisabled();
  await row.getByRole('link', { name: 'Settle it on the order' }).click();

  const pending = banner(page, 'Allocate order');
  await expect(pending).toBeVisible();
  await expect(page.getByRole('button', { name: 'Revalidate', exact: true })).toBeDisabled();
  allocation.restore();
  await pending.getByRole('button', { name: 'Retry same request' }).click();
  await expectSettled(page, pending);
  await expect(page.getByTestId('order-status')).toHaveText('Reserved');
  expectSameRequestTwice(allocation.sent);
  expect((await orderOf(page, f, order.id)).lines[0]).toMatchObject({ quantity: 5, storage: 5 });
});

/** Releases, picks everything and cancels: 8 units are in the order's custody at packing. */
async function pickedThenCancelled(page: Page, f: Fixture) {
  await gain(page, f, 8);
  const order = await reserve(page, f, await createOrder(page, f, 8));
  await command(page, `${f.base}/orders/${order.id}/release`, { expectedVersion: order.version, packingLocationId: f.pack.id, assigneeUserId: f.userId });
  const outbound = async () => outboundDetailSchema.parse(await read(page, `${f.base}/orders/${order.id}/outbound`));
  const pick = (await outbound()).tasks.find((task) => task.type === 'PICK')!;
  await command(page, `${f.base}/tasks/${pick.id}/start`, {});
  await command(page, `${f.base}/tasks/${pick.id}/confirm`, { type: 'PICK', quantity: 8, sourceLocationScan: f.store.code, destinationLocationScan: f.pack.code, skuScan: f.sku.code, batchScan: null });
  await command(page, `${f.base}/orders/${order.id}/cancel`, { expectedVersion: (await orderOf(page, f, order.id)).version, reason: 'Customer cancelled' });
  return { orderId: order.id, custodyId: (await outbound()).custody[0]!.balanceId, outbound };
}

for (const ending of ['loss', 'scanned return'] as const) {
  test(`a cancelled order does not claim how picked goods ended: ${ending}`, async ({ page }) => {
    const f = await fixture(page);
    const { orderId, custodyId, outbound } = await pickedThenCancelled(page, f);
    if (ending === 'loss') {
      const custody = balanceListSchema.parse(await read(page, `${f.base}/inventory/balances?skuId=${f.sku.id}`)).items.find((balance) => balance.id === custodyId)!;
      await command(page, `${f.base}/inventory/adjustments/loss`, { balanceId: custody.id, expectedVersion: custody.version, quantity: 8, reason: 'Verified: all eight units destroyed' });
    } else {
      await command(page, `${f.base}/orders/${orderId}/recovery-tasks`, { balanceId: custodyId, quantity: 8, destinationLocationId: f.store.id, purpose: 'CANCEL', condition: 'ACCEPTED', assigneeUserId: f.userId, reason: 'Return to storage' });
      const recovery = (await outbound()).tasks.find((task) => task.type === 'RECOVERY')!;
      await command(page, `${f.base}/tasks/${recovery.id}/start`, {});
      await command(page, `${f.base}/tasks/${recovery.id}/confirm`, { type: 'RECOVERY', quantity: 8, sourceLocationScan: f.pack.code, destinationLocationScan: f.store.code, skuScan: f.sku.code, batchScan: null, condition: 'ACCEPTED', expiryDate: null });
    }
    expect((await orderOf(page, f, orderId)).lifecycle).toBe('CANCELLED');
    const movements = movementListSchema.parse(await read(page, `${f.base}/inventory/movements?skuId=${f.sku.id}`)).items;
    expect(movements.filter((movement) => movement.type === 'RECOVERY')).toHaveLength(ending === 'loss' ? 0 : 1);

    await page.goto(`/manager/orders/${orderId}`);
    await expect(page.getByText('Nothing was dispatched, and the order holds no stock any more.')).toBeVisible();
    await expect(page.getByText(/verified back|were returned|was returned/)).toHaveCount(0);
  });
}

test('inventory tabs and their panel reference each other', async ({ page }) => {
  await fixture(page);
  await page.goto('/manager/inventory');
  await expect(page.getByRole('tabpanel', { name: 'Stock position' })).toBeVisible();
  await page.getByRole('tab', { name: 'Stock position' }).press('ArrowRight');
  const tab = page.getByRole('tab', { name: 'Balances' });
  await expect(tab).toBeFocused();
  await expect(page.getByRole('tabpanel', { name: 'Balances' })).toHaveAttribute('id', (await tab.getAttribute('aria-controls'))!);
});

/**
 * Regression tests for the final release revalidation (RV-01 to RV-04): what may settle an
 * unresolved command, and what may not.
 */
const recorded = (page: Page) => page.getByRole('status').filter({ hasText: 'recorded.' });
const physical = async (page: Page, f: Fixture) => balanceListSchema.parse(await read(page, `${f.base}/inventory/balances?skuId=${f.sku.id}`)).items.reduce((sum, balance) => sum + balance.quantity, 0);

/** Accepted extra units: stock grows at once, so a repeated report shows as false inventory. */
async function reportAccepted(page: Page, f: Fixture, quantity: number) {
  await page.getByRole('button', { name: 'Report unexpected goods…' }).click();
  const drawer = page.getByRole('dialog', { name: 'Unexpected goods', exact: true });
  await drawer.getByLabel('What happened?').selectOption('ACCEPTED');
  await drawer.getByLabel('Quantity', { exact: true }).fill(String(quantity));
  await drawer.getByLabel('Scan item').fill(f.sku.code);
  await drawer.getByRole('button', { name: 'Report unexpected goods', exact: true }).click();
}
async function loseReport(page: Page, f: Fixture, quantity: number) {
  const inbound = await expectation(page, f);
  const net = await loseAnswers(page, '**/unexpected-goods');
  await page.goto(`/manager/inbound/${inbound.id}`);
  await reportAccepted(page, f, quantity);
  await expect(banner(page, `Report ${quantity} unexpected units`)).toBeVisible();
  return { ...net, url: `/manager/inbound/${inbound.id}` };
}
/** What another tab of the same browser does: the session cookie is shared. */
async function switchUser(context: BrowserContext, account: { username: string; password: string } | null) {
  const headers = { Origin: e2eOrigin() };
  expect((await context.request.post('/api/v1/auth/logout', { headers })).ok()).toBe(true);
  if (account) expect((await context.request.post('/api/v1/auth/login', { data: account, headers })).ok()).toBe(true);
}

test('RV-01: a retry refused before the key lookup keeps the command, and it is recorded once', async ({ page }) => {
  const f = await fixture(page);
  const { sent, restore } = await loseReport(page, f, 5);
  const pending = banner(page, 'Report 5 unexpected units');
  const refuse = (status: number, code: string) =>
    page.route('**/unexpected-goods', (route) => route.fulfill({ status, json: { error: { code, message: `Refused: ${code}` }, requestId: 'test' } }), { times: 1 });
  for (const [status, code] of [[401, 'UNAUTHENTICATED'], [403, 'FORBIDDEN'], [403, 'ORIGIN_REJECTED'], [404, 'NOT_FOUND'], [400, 'VALIDATION_FAILED']] as const) {
    await refuse(status, code);
    await pending.getByRole('button', { name: 'Retry same request' }).click();
    await expect(pending).toContainText(`Refused: ${code}`);
    await expect(page.getByRole('button', { name: 'Report unexpected goods…' })).toBeDisabled();
  }
  await page.reload();
  restore();
  await pending.getByRole('button', { name: 'Retry same request' }).click();
  await expect(recorded(page)).toBeVisible();
  expectSameRequestTwice(sent);
  expect(await physical(page, f)).toBe(5);
});

test('RV-01: a command survives an ended session and is settled after signing in again', async ({ page, context }) => {
  const f = await fixture(page);
  const { sent, restore, url } = await loseReport(page, f, 5);
  await switchUser(context, null);
  restore();
  await banner(page, 'Report 5 unexpected units').getByRole('button', { name: 'Retry same request' }).click();
  await expect(page.getByRole('button', { name: 'Sign in' })).toBeVisible();
  expect(sent).toHaveLength(1);

  const account = seededAccount('manager');
  await page.getByLabel('Username').fill(account.username);
  await page.getByLabel('Password').fill(account.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL(/\/manager/);
  await page.goto(url);
  await expect(page.getByRole('button', { name: 'Report unexpected goods…' })).toBeDisabled();
  await banner(page, 'Report 5 unexpected units').getByRole('button', { name: 'Retry same request' }).click();
  await expect(recorded(page)).toBeVisible();
  expectSameRequestTwice(sent);
  expect(await physical(page, f)).toBe(5);
});

for (const action of ['Retry same request', 'Check status'] as const) {
  test(`RV-02: a saved command is never used as another manager: ${action}`, async ({ page, context }) => {
    const f = await fixture(page);
    const { sent, restore, url } = await loseReport(page, f, 5);
    const pending = banner(page, 'Report 5 unexpected units');
    await switchUser(context, secondManager());
    restore();
    await pending.getByRole('button', { name: action }).click();
    // The page now belongs to the second manager, who has nothing pending and can work.
    await expect(page.getByRole('button', { name: 'Report unexpected goods…' })).toBeEnabled();
    await expect(pending).toHaveCount(0);
    expect(sent).toHaveLength(1);
    expect(await physical(page, f)).toBe(5);

    // The author finds it unresolved and settles it.
    await switchUser(context, seededAccount('manager'));
    await page.goto(url);
    await pending.getByRole('button', { name: 'Retry same request' }).click();
    await expect(recorded(page)).toBeVisible();
    expectSameRequestTwice(sent);
    expect(await physical(page, f)).toBe(5);
  });
}

test('RV-02: a new command from a tab that still shows the previous manager is not sent', async ({ page, context }) => {
  const f = await fixture(page);
  const inbound = await expectation(page, f);
  const { sent } = await loseAnswers(page, '**/unexpected-goods');
  await page.goto(`/manager/inbound/${inbound.id}`);
  await expect(page.getByRole('button', { name: 'Report unexpected goods…' })).toBeEnabled();
  await switchUser(context, secondManager());
  await reportAccepted(page, f, 5);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Report unexpected goods…' })).toBeEnabled();
  expect(sent).toHaveLength(0);
  expect(await physical(page, f)).toBe(0);
});

for (const action of ['Check status', 'Retry same request'] as const) {
  test(`RV-03: settling an old command in one tab keeps the newer one of another tab: ${action}`, async ({ page, context }) => {
    const f = await fixture(page);
    const { sent, restore, url } = await loseReport(page, f, 5);
    const other = await context.newPage();
    await other.goto(url);
    await expect(banner(other, 'Report 5 unexpected units')).toBeVisible();

    // This tab settles the old report; its next one is lost.
    await page.bringToFront();
    restore();
    await banner(page, 'Report 5 unexpected units').getByRole('button', { name: 'Retry same request' }).click();
    await expect(recorded(page)).toBeVisible();
    const { restore: restoreNewer } = await loseAnswers(page, '**/unexpected-goods');
    await reportAccepted(page, f, 3);
    await expect(banner(page, 'Report 3 unexpected units')).toBeVisible();

    await other.bringToFront();
    await banner(other, 'Report 5 unexpected units').getByRole('button', { name: action }).click();
    if (action === 'Check status') await expect(recorded(other)).toBeVisible();
    else await expect(banner(other, 'Report 3 unexpected units')).toContainText('was already settled in another tab');

    await page.bringToFront();
    await page.reload();
    await expect(page.getByRole('button', { name: 'Report unexpected goods…' })).toBeDisabled();
    restoreNewer();
    await banner(page, 'Report 3 unexpected units').getByRole('button', { name: 'Retry same request' }).click();
    await expect(recorded(page)).toBeVisible();
    expectSameRequestTwice(sent);
    expect(await physical(page, f)).toBe(8);
  });
}

test('RV-04: a gain whose answer was lost cannot be entered again in another tab', async ({ page, context }) => {
  const f = await fixture(page);
  const fill = async (tab: Page, quantity: number) => {
    const dialog = tab.getByRole('dialog', { name: 'New adjustment' });
    await dialog.getByLabel('Adjustment type').selectOption('GAIN');
    await dialog.getByLabel('Adjustment SKU').selectOption(f.sku.id);
    await dialog.getByLabel('Actual location').selectOption(f.store.id);
    await dialog.getByLabel('Actual discovery time').fill('2026-01-01T10:00');
    await dialog.getByLabel('Adjustment quantity').fill(String(quantity));
    await dialog.getByLabel('Adjustment reason').fill('Eight units found');
  };
  const open = async (tab: Page) => {
    await tab.goto('/manager/adjustments');
    await tab.getByRole('button', { name: 'New adjustment' }).click();
  };
  // One tab has its form open before the loss, another is opened afterwards.
  const early = await context.newPage();
  await open(early);
  await fill(early, 9);
  await page.bringToFront();
  const { sent, restore } = await loseAnswers(page, '**/inventory/adjustments/gain');
  await open(page);
  await fill(page, 8);
  await page.getByRole('button', { name: 'Record adjustment' }).click();
  await expect(banner(page, 'Physical gain of 8 units')).toBeVisible();

  const late = await context.newPage();
  await late.goto('/manager/adjustments');
  await expect(banner(late, 'Physical gain of 8 units')).toBeVisible();
  await expect(late.getByRole('button', { name: 'New adjustment' })).toBeDisabled();
  await early.bringToFront();
  await early.getByRole('button', { name: 'Record adjustment' }).click();
  await expect(banner(early, 'Physical gain of 8 units')).toBeVisible();
  expect(await physical(page, f)).toBe(8);

  await page.bringToFront();
  restore();
  await page.getByRole('button', { name: 'Retry pending confirmation' }).click();
  await expect(page.getByRole('status')).toHaveText('Pending confirmation resolved.');
  expectSameRequestTwice(sent);
  expect(await physical(page, f)).toBe(8);
});
