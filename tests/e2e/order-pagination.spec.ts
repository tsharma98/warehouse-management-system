import { randomUUID } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import { commandResponseSchema, orderListSchema, orderSchema, outboundDetailSchema, type Order } from '../../packages/contracts/src/index.js';
import { e2eOrigin, seededAccount } from './env.js';

/**
 * FRV-03 in the manager interface: every order stays reachable when there are more orders than one
 * page, and the figures come from the server's totals. The oldest orders carry the hold and the
 * cancellation, both recorded by real commands, so a list cut at 50 or 200 rows would miss them.
 */

const FILLER = 203;
const TOTAL = FILLER + 2;
const PAGE = 50;

async function signIn(page: Page, role: 'manager' | 'worker'): Promise<string> {
  const account = seededAccount(role);
  await page.goto('/login');
  await page.getByLabel('Username').fill(account.username);
  await page.getByLabel('Password').fill(account.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL(new RegExp(`/${role}$`));
  const me = (await (await page.request.get('/api/v1/auth/me')).json()) as { memberships: { warehouseId: string }[] };
  return `/api/v1/warehouses/${me.memberships[0]!.warehouseId}`;
}

async function command(page: Page, path: string, data: object): Promise<unknown> {
  const response = await page.request.post(path, { data, headers: { Origin: e2eOrigin(), 'Idempotency-Key': randomUUID() } });
  expect(response.ok(), await response.text()).toBe(true);
  return commandResponseSchema.parse(await response.json()).result;
}

interface Fixture {
  base: string;
  run: string;
  cancelling: Order;
  held: Order;
  newest: Order;
}

/** Oldest first: one order being cancelled, one on hold for lack of stock, then 203 open ones. */
async function createOrders(page: Page): Promise<Fixture> {
  const base = await signIn(page, 'manager');
  const me = (await (await page.request.get('/api/v1/auth/me')).json()) as { user: { id: string } };
  const run = randomUUID().slice(0, 8).toUpperCase();
  const spatial = { x: null, y: null, z: null, width: null, height: null, depth: null, aisle: null, rack: null, level: null };
  const id = async (path: string, data: object) => ((await command(page, `${base}${path}`, data)) as { id: string }).id;
  const zoneId = await id('/zones', { code: `PZ${run}`, name: `Paging ${run}` });
  const location = (type: string) => id('/locations', { zoneId, code: `P${type[0]}${run}`, type, blocked: false, capabilities: [], unitCapacity: 100, maxWeightG: null, spatial });
  const storage = await location('STORAGE');
  const packing = await location('PACKING');
  const skuId = await id('/skus', { code: `PK${run}`, name: `Paging ${run}`, batchTracked: false, expiryTracked: false, requiredCapabilities: [], unitWeightG: 1000, unitCost: '1', identifiers: [] });
  await command(page, `${base}/inventory/adjustments/gain`, { skuId, locationId: storage, quantity: 5, batchCode: null, expiryDate: null, receivedAt: null, discoveredAt: '2026-01-01T00:00:00.000Z', reason: 'Paging fixture' });
  const order = async (code: string, quantity: number) => orderSchema.parse(await command(page, `${base}/orders`, { code, lines: [{ skuId, quantity }] }));
  const reserve = async (item: Order) => orderSchema.parse(await command(page, `${base}/orders/${item.id}/reserve`, { expectedVersion: item.version }));

  const reserved = await reserve(await order(`${run}-CANCELLING`, 5));
  await command(page, `${base}/orders/${reserved.id}/release`, { expectedVersion: reserved.version, packingLocationId: packing, assigneeUserId: me.user.id });
  const outbound = outboundDetailSchema.parse(await (await page.request.get(`${base}/orders/${reserved.id}/outbound`)).json());
  await command(page, `${base}/tasks/${outbound.tasks.find((task) => task.type === 'PICK')!.id}/start`, {});
  const started = orderSchema.parse(await (await page.request.get(`${base}/orders/${reserved.id}`)).json());
  await command(page, `${base}/orders/${reserved.id}/cancel`, { expectedVersion: started.version, reason: 'Customer cancelled' });
  const cancelling = orderSchema.parse(await (await page.request.get(`${base}/orders/${reserved.id}`)).json());
  expect(cancelling.lifecycle).toBe('CANCELLING');

  const held = await reserve(await order(`${run}-HELD`, 99));
  expect(held.lifecycle).toBe('OPEN');
  expect(held.holdReason).toBeTruthy();

  let newest = held;
  for (let n = 1; n <= FILLER; n += 1) newest = await order(`${run}-${String(n).padStart(3, '0')}`, 1);
  return { base, run, cancelling, held, newest };
}

const rows = (page: Page) => page.getByRole('table', { name: 'Orders', exact: true }).locator('tbody tr');
const codes = (page: Page) => rows(page).locator('td:first-child a').allTextContents();
const range = (page: Page, from: number, to: number, total: number) => expect(page.getByText(`${from}–${to} of ${total}`, { exact: true })).toBeVisible();
const total = async (page: Page, base: string, query: string) => orderListSchema.parse(await (await page.request.get(`${base}/orders?limit=1&${query}`)).json()).page.total;

test('a manager reaches every one of more than 200 orders by paging, filtering and links', async ({ page, browser }) => {
  test.setTimeout(180_000);
  const f = await createOrders(page);
  const previous = page.getByRole('button', { name: 'Previous', exact: true });
  const next = page.getByRole('button', { name: 'Next', exact: true });
  const search = page.getByLabel('Search order code');

  await test.step('pages cover every order once, newest first, with range and total', async () => {
    await page.goto('/manager/orders');
    // Lower case on purpose: codes are matched without regard to case.
    await search.fill(f.run.toLowerCase());
    await range(page, 1, PAGE, TOTAL);
    await expect(previous).toBeDisabled();
    const seen = await codes(page);
    expect(seen[0]).toBe(f.newest.code);
    for (let from = PAGE + 1; from <= TOTAL; from += PAGE) {
      await next.click();
      await range(page, from, Math.min(from + PAGE - 1, TOTAL), TOTAL);
      seen.push(...(await codes(page)));
    }
    await expect(next).toBeDisabled();
    expect(new Set(seen).size).toBe(TOTAL);
    expect(seen).toHaveLength(TOTAL);
    expect(seen.slice(-2)).toEqual([f.held.code, f.cancelling.code]);
    await previous.click();
    await range(page, 151, 200, TOTAL);
  });

  await test.step('an order opens on its own page and Back returns to the same rows', async () => {
    await next.click();
    await range(page, 201, TOTAL, TOTAL);
    await page.getByRole('link', { name: f.cancelling.code }).click();
    await expect(page.getByRole('heading', { level: 1, name: f.cancelling.code })).toBeVisible();
    await expect(page.getByTestId('order-status')).toHaveText('Cancelling');
    await page.goBack();
    await range(page, 201, TOTAL, TOTAL);
    await expect(search).toHaveValue(f.run.toLowerCase());
    await page.reload();
    await range(page, 201, TOTAL, TOTAL);
  });

  await test.step('changing a filter returns to the first page and finds old held and cancelling orders', async () => {
    await page.getByLabel('Hold', { exact: true }).selectOption('true');
    await expect(rows(page)).toHaveCount(2);
    expect(await codes(page)).toEqual([f.held.code, f.cancelling.code]);
    await expect(page).not.toHaveURL(/offset/);
    await page.getByRole('tab', { name: 'Cancelling' }).click();
    await expect(rows(page)).toHaveCount(1);
    await expect(rows(page)).toContainText(f.cancelling.code);
    await page.getByRole('tab', { name: 'Open', exact: true }).click();
    await expect(rows(page)).toContainText(f.held.code);
    await expect(rows(page)).toHaveCount(1);
    await page.getByLabel('Hold', { exact: true }).selectOption('false');
    await range(page, 1, PAGE, FILLER);
    await page.getByRole('tab', { name: 'Dispatched' }).click();
    await expect(page.getByText('No order matches these filters')).toBeVisible();
    await page.getByRole('tab', { name: 'All', exact: true }).click();
    await page.getByLabel('Hold', { exact: true }).selectOption('');
    await range(page, 1, PAGE, TOTAL);
    // The wildcard characters of the database are ordinary text here.
    await search.fill(`${f.run}%`);
    await expect(page.getByText('No order matches these filters')).toBeVisible();
  });

  await test.step('a page past the end offers the last page', async () => {
    await page.goto(`/manager/orders?q=${f.run}&offset=5000`);
    await page.getByRole('button', { name: 'Go to the last page' }).click();
    await range(page, 201, TOTAL, TOTAL);
  });

  await test.step('a command on an old order keeps its place in the list and its own page', async () => {
    const allocate = page.getByRole('row').filter({ hasText: f.held.code }).getByRole('button', { name: 'Allocate' });
    const request = page.waitForRequest((item) => item.method() === 'POST' && item.url().endsWith(`/orders/${f.held.id}/reserve`));
    await allocate.click();
    expect((await request).postDataJSON()).toEqual({ expectedVersion: f.held.version });
    await expect(page.getByRole('status').filter({ hasText: `${f.held.code} is on hold` })).toBeVisible();
    await range(page, 201, TOTAL, TOTAL);
  });

  await test.step('links to an old order ignore the page and the filters', async () => {
    await page.goto(`/manager/orders?order=${f.held.id}&lifecycle=DISPATCHED&offset=50`);
    await expect(page).toHaveURL(new RegExp(`/manager/orders/${f.held.id}$`));
    await expect(page.getByTestId('order-hold')).toHaveText(f.held.holdReason!);
    await page.getByRole('link', { name: 'Change history of this order' }).click();
    await expect(page.getByText(`Only ${f.held.code}`)).toBeVisible();
  });

  await test.step('the overview counts all orders, and its hold figure opens exactly those', async () => {
    const held = await total(page, f.base, 'held=true');
    const open = await total(page, f.base, 'lifecycle=OPEN');
    expect(open).toBeGreaterThan(200);
    await page.goto('/manager');
    const stat = page.getByRole('link', { name: 'Orders on hold' });
    await expect(page.locator('dl > div').filter({ has: stat }).locator('dd').first()).toContainText(String(held));
    await expect(page.getByRole('list', { name: 'Orders by stage' }).getByRole('listitem').filter({ hasText: 'Open' })).toContainText(String(open));
    await stat.click();
    await expect(page.getByLabel('Hold', { exact: true })).toHaveValue('true');
    await expect(rows(page)).toHaveCount(Math.min(held, PAGE));
    expect(await codes(page)).toEqual(expect.arrayContaining([f.held.code, f.cancelling.code]));
  });

  await test.step('a worker cannot read the list', async () => {
    const context = await browser.newContext({ baseURL: e2eOrigin() });
    try {
      const worker = await context.newPage();
      await signIn(worker, 'worker');
      expect((await worker.request.get(`${f.base}/orders?limit=1`)).status()).toBe(403);
      await worker.goto('/manager/orders');
      await expect(worker).toHaveURL(/\/worker$/);
    } finally {
      await context.close();
    }
  });
});

test('pages change one at a time, and fast typing is applied as typed', async ({ page }) => {
  const base = await signIn(page, 'manager');
  const count = await total(page, base, '');
  test.skip(count <= 2 * PAGE, 'needs the orders of the test above');
  await page.goto('/manager/orders');
  await range(page, 1, PAGE, count);
  const gate = Promise.withResolvers<void>();
  const requested: string[] = [];
  await page.route(/\/orders\?.*offset=/, async (route) => {
    requested.push(new URL(route.request().url()).search);
    await gate.promise;
    await route.continue();
  });
  const next = page.getByRole('button', { name: 'Next', exact: true });
  await next.click();
  await expect(page.getByRole('table', { name: 'Orders', exact: true })).toHaveAttribute('aria-busy', 'true');
  await next.click();
  await next.click();
  // The earlier rows stay on screen with their own range until the new page arrives.
  await range(page, 1, PAGE, count);
  gate.resolve();
  await range(page, PAGE + 1, 2 * PAGE, count);
  await page.unroute(/\/orders\?.*offset=/);
  expect(requested).toEqual([`?limit=${PAGE}&offset=${PAGE}`]);

  const search = page.getByLabel('Search order code');
  await search.pressSequentially('NO-SUCH-ORDER', { delay: 90 });
  await expect(page.getByText('No order matches these filters')).toBeVisible();
  await expect(search).toHaveValue('NO-SUCH-ORDER');
  // Leaving the filters through the menu also clears the search box.
  await page.getByRole('link', { name: 'Orders', exact: true }).click();
  await range(page, 1, PAGE, count);
  await expect(search).toHaveValue('');
});
