import { randomUUID } from 'node:crypto';
import { expect, test, type APIRequestContext, type Browser, type Page } from '@playwright/test';
import { e2eOrigin, seededAccount } from './env.js';

/**
 * INBOUND through the interfaces (FR-002–FR-004, FR-012; AT-01 inbound part, AT-02, AT-17, AT-20):
 * the manager records an expectation on desktop, the worker receives on a phone-sized screen by
 * scanning, a confirmation whose response is lost survives a reload and is recovered without
 * being applied twice, then QC and a directed putaway (ambient refused, chilled accepted).
 * The E2E database keeps data between runs, so every code carries RUN.
 */

const RUN = Date.now().toString(36).toUpperCase();
const ORIGIN = e2eOrigin();
const PHONE = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true };

async function signIn(page: Page, role: 'manager' | 'worker') {
  const account = seededAccount(role);
  await page.goto('/login');
  await page.getByLabel('Username').fill(account.username);
  await page.getByLabel('Password').fill(account.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL(new RegExp(`/${role}$`));
}

async function warehouseIdOf(request: APIRequestContext): Promise<string> {
  const me = (await (await request.get('/api/v1/auth/me')).json()) as { memberships: { warehouseId: string }[] };
  const warehouseId = me.memberships[0]?.warehouseId;
  if (!warehouseId) throw new Error('signed-in user has no warehouse');
  return warehouseId;
}

async function post<T>(request: APIRequestContext, path: string, data: object): Promise<T> {
  const response = await request.post(path, { data, headers: { Origin: ORIGIN, 'Idempotency-Key': randomUUID() } });
  if (!response.ok()) throw new Error(`${path}: ${response.status()} ${await response.text()}`);
  return ((await response.json()) as { result: T }).result;
}

async function workerPage(browser: Browser): Promise<Page> {
  const context = await browser.newContext({ ...PHONE, baseURL: ORIGIN });
  const page = await context.newPage();
  await signIn(page, 'worker');
  return page;
}

/** Opens the worker's task whose card mentions `text`. */
async function openTask(page: Page, text: string) {
  await page.goto('/worker');
  await page.getByRole('list', { name: 'My tasks' }).getByRole('link').filter({ hasText: text }).first().click();
  await expect(page.getByRole('region', { name: 'Task' })).toBeVisible();
}

test('inbound: expectation → scanned receipt with a lost response recovered after reload → QC → directed putaway', async ({ page, browser }) => {
  test.setTimeout(120_000);
  const milk = `MILK${RUN}`;
  const barcode = `89${RUN}`;
  const dock = `RCV${RUN}`;
  const cold = `C${RUN}`;
  const ambient = `A${RUN}`;
  const code = `PO-${RUN}`;

  // Master data through the API (configured through the UI in setup-inventory.spec.ts).
  await signIn(page, 'manager');
  const warehouseId = await warehouseIdOf(page.request);
  const base = `/api/v1/warehouses/${warehouseId}`;
  const zone = await post<{ id: string }>(page.request, `${base}/zones`, { code: `Z${RUN}`, name: `Inbound ${RUN}` });
  const spatial = { x: null, y: null, z: null, width: null, height: null, depth: null, aisle: null, rack: null, level: null };
  const location = (locationCode: string, type: string, capabilities: string[]) =>
    post(page.request, `${base}/locations`, { zoneId: zone.id, code: locationCode, type, blocked: false, capabilities, unitCapacity: 200, maxWeightG: null, spatial });
  await location(dock, 'RECEIVING', ['CHILLED']);
  await location(cold, 'STORAGE', ['CHILLED']);
  await location(ambient, 'STORAGE', []);
  await post(page.request, `${base}/skus`, {
    code: milk,
    name: `Milk 1L ${RUN}`,
    batchTracked: true,
    expiryTracked: true,
    requiredCapabilities: ['CHILLED'],
    unitWeightG: 1000,
    unitCost: null,
    identifiers: [barcode],
  });

  // Manager records the expectation in the UI and assigns the receipt to the worker.
  const nav = page.getByRole('navigation', { name: 'Manager navigation' });
  await nav.getByRole('link', { name: 'Inbound' }).click();
  await page.getByRole('link', { name: 'New expectation' }).click();
  await page.getByLabel('Reference code').fill(code.toLowerCase());
  await page.getByLabel('Expected date').fill('2026-12-15');
  await page.getByLabel('Receiving location').selectOption({ label: dock });
  await page.getByLabel('Received by').selectOption({ label: 'Demo Worker' });
  await page.getByLabel('SKU of line 1').selectOption({ label: `${milk} · Milk 1L ${RUN}` });
  await page.getByLabel('Expected quantity of line 1').fill('100');
  await page.getByRole('button', { name: 'Create expectation' }).click();
  await expect(page.getByRole('heading', { name: `Expectation ${code}` })).toBeVisible();
  const orderUrl = page.url();
  await expect(page.getByRole('table', { name: 'Expected lines' }).getByRole('row').filter({ hasText: milk })).toContainText('100');

  // Worker, on a phone: start the receipt and receive 50 of batch B1 by scanning (Enter moves on).
  const worker = await workerPage(browser);
  const confirmForm = worker.getByRole('form', { name: 'Confirm task' });
  await openTask(worker, milk);
  await worker.getByRole('button', { name: 'Start task' }).click();
  await expect(confirmForm).toBeVisible();
  // AT-17: a wrong location scan is refused and nothing changes.
  await confirmForm.getByLabel('Scan location').fill(cold);
  await confirmForm.getByLabel('Scan location').press('Enter');
  await expect(confirmForm.getByLabel('Scan item (SKU or barcode)')).toBeFocused();
  await confirmForm.getByLabel('Scan item (SKU or barcode)').fill(barcode);
  await confirmForm.getByLabel('Batch').fill('b1');
  await confirmForm.getByLabel('Expiry date').fill('2027-01-31');
  await confirmForm.getByLabel('Actual quantity').fill('50');
  await confirmForm.getByRole('button', { name: 'Confirm' }).click();
  await expect(worker.getByRole('alert')).toContainText('The scanned location is not the expected location');
  await expect(worker.getByTestId('remaining')).toHaveText('100');
  await confirmForm.getByLabel('Scan location').fill(dock.toLowerCase());
  await confirmForm.getByRole('button', { name: 'Confirm' }).click();
  await expect(worker.getByRole('status').filter({ hasText: 'Receive 50 units: recorded.' })).toBeVisible();
  await expect(worker.getByTestId('remaining')).toHaveText('50');

  // Second receipt: the server applies it but the response never reaches the phone.
  await worker.route('**/tasks/*/confirm', async (route) => {
    await route.fetch();
    await route.abort('connectionreset');
  });
  await confirmForm.getByLabel('Scan location').fill(dock);
  await confirmForm.getByLabel('Scan item (SKU or barcode)').fill(milk);
  await confirmForm.getByLabel('Batch').fill('B2');
  await confirmForm.getByLabel('Expiry date').fill('2027-02-07');
  await confirmForm.getByLabel('Actual quantity').fill('40');
  await confirmForm.getByRole('button', { name: 'Confirm' }).click();
  const banner = worker.getByRole('alert').filter({ hasText: 'Not confirmed yet: Receive 40 units' });
  await expect(banner).toBeVisible();
  // Conflicting actions are disabled while the outcome is unknown.
  await expect(confirmForm.getByRole('button', { name: 'Confirm', exact: true })).toBeDisabled();
  await worker.unroute('**/tasks/*/confirm');

  // The pending key and exact request survive a reload; retrying replays instead of re-applying.
  await worker.reload();
  await expect(banner).toBeVisible();
  await banner.getByRole('button', { name: 'Retry same request' }).click();
  await expect(banner).toBeHidden();
  await expect(worker.getByTestId('remaining')).toHaveText('10');
  const receiptTask = (await (await page.request.get(`${base}/tasks?type=RECEIPT&limit=200`)).json()) as {
    items: { id: string; confirmed: number; sku: { code: string } | null }[];
  };
  expect(receiptTask.items.find((task) => task.sku?.code === milk)?.confirmed).toBe(90);

  // Manager: 90 received, 10 outstanding; inspect batch B1.
  await page.goto(orderUrl);
  await expect(page.getByRole('table', { name: 'Expected lines' }).getByRole('row').filter({ hasText: milk })).toContainText('90');
  const goods = page.getByRole('table', { name: 'Received goods' });
  await goods.getByRole('row').filter({ hasText: 'B1' }).getByRole('button', { name: 'Inspect…' }).click();
  const qcForm = page.getByRole('form', { name: 'Create QC task' });
  await qcForm.getByLabel('Inspector').selectOption({ label: 'Demo Worker' });
  await qcForm.getByRole('button', { name: 'Create QC task' }).click();
  await expect(page.getByRole('table', { name: 'Expectation tasks' }).getByRole('row').filter({ hasText: 'Inspect (QC)' })).toBeVisible();

  // Worker inspects: 40 accepted, 10 on hold.
  await openTask(worker, 'Inspect');
  await worker.getByRole('button', { name: 'Start task' }).click();
  await confirmForm.getByLabel('Scan location').fill(dock);
  await confirmForm.getByLabel('Scan item (SKU or barcode)').fill(barcode);
  await confirmForm.getByLabel('Scan batch').fill('B1');
  await confirmForm.getByLabel('Accepted').fill('40');
  await confirmForm.getByLabel('Hold').fill('10');
  await confirmForm.getByRole('button', { name: 'Confirm' }).click();
  await expect(worker.getByRole('status').filter({ hasText: 'Task completed' })).toBeVisible();

  // Manager directs putaway: ambient storage is offered only as refused, chilled storage is accepted.
  await page.reload();
  await goods.getByRole('row').filter({ hasText: 'Accepted' }).getByRole('button', { name: 'Put away…' }).click();
  const putForm = page.getByRole('form', { name: 'Create putaway task' });
  const destination = putForm.getByLabel('Destination');
  await expect(destination.locator('option', { hasText: ambient })).toBeDisabled();
  await expect(destination.locator('option', { hasText: ambient })).toContainText('does not support');
  await destination.selectOption({ label: (await destination.locator('option', { hasText: cold }).textContent())!.trim() });
  await putForm.getByLabel('Assignee').selectOption({ label: 'Demo Worker' });
  await putForm.getByRole('button', { name: 'Create putaway task' }).click();
  await expect(page.getByRole('table', { name: 'Expectation tasks' }).getByRole('row').filter({ hasText: 'Put away' })).toBeVisible();

  // Worker puts away 40 to chilled storage, scanning source, item, batch and destination.
  await openTask(worker, 'Put away');
  await worker.getByRole('button', { name: 'Start task' }).click();
  await confirmForm.getByLabel('Scan source location').fill(dock);
  await confirmForm.getByLabel('Scan item (SKU or barcode)').fill(milk);
  await confirmForm.getByLabel('Scan batch').fill('B1');
  await confirmForm.getByLabel('Scan destination location').fill(cold);
  await confirmForm.getByRole('button', { name: 'Confirm' }).click();
  await expect(worker.getByRole('status').filter({ hasText: 'Task completed' })).toBeVisible();

  // Custody after the slice: 40 accepted in chilled storage, 10 on hold and 40 pending QC at the dock.
  await page.reload();
  await expect(goods.getByRole('row').filter({ hasText: cold })).toContainText('40');
  await expect(goods.getByRole('row').filter({ hasText: 'QC hold' })).toContainText('10');
  await expect(goods.getByRole('row').filter({ hasText: 'Pending QC' })).toContainText('40');

  // Unexpected intake uses the same persisted task slot; a dropped answer cannot double intake.
  await openTask(worker, milk);
  await worker.getByText('Report unexpected goods', { exact: true }).first().click();
  const unexpected = worker.getByRole('form', { name: 'Report unexpected goods' });
  await unexpected.getByLabel('Quantity', { exact: true }).fill('2');
  await unexpected.getByLabel('Scan item', { exact: true }).fill(milk);
  await unexpected.getByLabel('Batch', { exact: true }).fill('B3');
  await unexpected.getByLabel('Expiry date (if tracked)').fill('2027-03-01');
  await worker.route('**/unexpected-goods', async (route) => {
    await route.fetch();
    await route.abort('connectionreset');
  });
  await unexpected.getByRole('button', { name: 'Report unexpected goods' }).click();
  const unexpectedPending = worker.getByRole('alert').filter({ hasText: 'Not confirmed yet: Report 2 unexpected units' });
  await expect(unexpectedPending).toBeVisible();
  await expect(confirmForm.getByRole('button', { name: 'Confirm', exact: true })).toBeDisabled();
  await expect(unexpected.getByRole('button', { name: 'Report unexpected goods' })).toBeDisabled();
  await worker.unroute('**/unexpected-goods');
  await worker.reload();
  await expect(unexpectedPending).toBeVisible();
  await unexpectedPending.getByRole('button', { name: 'Retry same request' }).click();
  await expect(unexpectedPending).toBeHidden();
  await page.reload();
  await expect(goods.getByRole('row').filter({ hasText: 'B3' })).toContainText('2');
  const exceptions = (await (await page.request.get(`${base}/exceptions?inboundOrderId=${orderUrl.split('/').at(-1)}&type=UNEXPECTED_GOODS`)).json()) as { items: unknown[] };
  expect(exceptions.items).toHaveLength(1);

  // The last 10 never arrive: the worker reports it, the manager closes the expectation short.
  await worker.getByText('Report a problem').click();
  await worker.getByLabel('What did you find?').fill('Truck had 90; supplier short 10');
  await worker.getByLabel(/Units actually there/).fill('90');
  await worker.getByRole('button', { name: 'Report problem' }).click();
  await expect(worker.getByText('Waiting for a manager')).toBeVisible();
  await page.reload();
  await expect(page.getByRole('table', { name: 'Expectation tasks' }).getByRole('row').filter({ hasText: 'Waiting for manager' })).toContainText('Truck had 90');
  await page.getByRole('button', { name: 'Close expectation…' }).click();
  const close = page.getByRole('form', { name: 'Close expectation' });
  await close.getByLabel('Reason (required)').fill('Supplier short-shipped 10 units');
  await close.getByRole('button', { name: 'Close expectation' }).click();
  await expect(page.getByText('Closed', { exact: true })).toBeVisible();
  await expect(page.getByRole('table', { name: 'Expected lines' }).getByRole('row').filter({ hasText: milk })).toContainText('10');
  await worker.context().close();
});
