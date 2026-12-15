import { randomUUID } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, test, type APIRequestContext, type Browser, type BrowserContextOptions, type Page } from '@playwright/test';
import { code128Widths, CODE128_QUIET } from '../../apps/web/src/lib/barcode-labels.js';
import { e2eOrigin, seededAccount } from './env.js';

/**
 * UX-01 camera scanning in a real browser. Chromium's fake camera plays a generated video of a
 * Code 128 label, so the whole path runs: the rear-camera request, ZXing decoding on the device,
 * filling the field, releasing the camera, and the explicit confirmation that still follows.
 */

const RUN = Date.now().toString(36).toUpperCase();
const ORIGIN = e2eOrigin();
const PHONE = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true };
const DOCK = `RCV${RUN}`;

/** A two-frame Y4M video (640×480, greyscale) showing `text` as Code 128. */
function writeLabelVideo(text: string): string {
  const width = 640;
  const height = 480;
  const scale = 4;
  const modules = [...new Array<number>(CODE128_QUIET).fill(0), ...code128Widths(text).flatMap((w, i) => new Array<number>(w).fill(i % 2 === 0 ? 1 : 0)), ...new Array<number>(CODE128_QUIET).fill(0)];
  const left = Math.floor((width - modules.length * scale) / 2);
  const luma = Buffer.alloc(width * height, 235);
  for (let y = 160; y < 320; y += 1) {
    for (let x = 0; x < modules.length * scale; x += 1) if (modules[Math.floor(x / scale)]) luma[y * width + left + x] = 16;
  }
  const chroma = Buffer.alloc((width / 2) * (height / 2) * 2, 128);
  const frame = Buffer.concat([Buffer.from('FRAME\n'), luma, chroma]);
  const dir = fileURLToPath(new URL('../../test-results/camera/', import.meta.url));
  mkdirSync(dir, { recursive: true });
  const file = `${dir}label.y4m`;
  writeFileSync(file, Buffer.concat([Buffer.from(`YUV4MPEG2 W${width} H${height} F5:1 Ip A1:1 C420jpeg\n`), frame, frame]));
  return file;
}

test.use({
  launchOptions: { args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-video-capture=${writeLabelVideo(DOCK)}`] },
});

async function signIn(page: Page, role: 'manager' | 'worker') {
  const account = seededAccount(role);
  await page.goto('/login');
  await page.getByLabel('Username').fill(account.username);
  await page.getByLabel('Password').fill(account.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL(new RegExp(`/${role}$`));
}

async function post<T>(request: APIRequestContext, path: string, data: object): Promise<T> {
  const response = await request.post(path, { data, headers: { Origin: ORIGIN, 'Idempotency-Key': randomUUID() } });
  if (!response.ok()) throw new Error(`${path}: ${response.status()} ${await response.text()}`);
  return ((await response.json()) as { result: T }).result;
}

async function me(request: APIRequestContext) {
  return (await (await request.get('/api/v1/auth/me')).json()) as { user: { id: string }; memberships: { warehouseId: string }[] };
}

/** A receipt of `sku` at a new receiving location `dock`, assigned to the worker. Returns the worker's page. */
async function receiptTask(browser: Browser, sku: string, dock: string, contextOptions: BrowserContextOptions) {
  const manager = await (await browser.newContext({ baseURL: ORIGIN })).newPage();
  await signIn(manager, 'manager');
  const worker = await (await browser.newContext({ ...PHONE, baseURL: ORIGIN, ...contextOptions })).newPage();
  await signIn(worker, 'worker');
  const warehouseId = (await me(manager.request)).memberships[0]!.warehouseId;
  const base = `/api/v1/warehouses/${warehouseId}`;
  const zone = await post<{ id: string }>(manager.request, `${base}/zones`, { code: `Z${sku}`, name: `Camera ${sku}` });
  const spatial = { x: null, y: null, z: null, width: null, height: null, depth: null, aisle: null, rack: null, level: null };
  const dockId = (await post<{ id: string }>(manager.request, `${base}/locations`, { zoneId: zone.id, code: dock, type: 'RECEIVING', blocked: false, capabilities: [], unitCapacity: 200, maxWeightG: null, spatial })).id;
  const product = await post<{ id: string }>(manager.request, `${base}/skus`, { code: sku, name: `Camera item ${sku}`, batchTracked: false, expiryTracked: false, requiredCapabilities: [], unitWeightG: 100, unitCost: null, identifiers: [] });
  await post(manager.request, `${base}/inbound-orders`, { code: `PO-${sku}`, expectedDate: '2026-12-15', receivingLocationId: dockId, receiptAssigneeUserId: (await me(worker.request)).user.id, lines: [{ skuId: product.id, expectedQuantity: 10 }] });
  await manager.context().close();
  return worker;
}

/** Opens and starts the worker's task for `sku`; returns its confirmation form. */
async function startTask(worker: Page, sku: string) {
  await worker.goto('/worker');
  await worker.getByRole('list', { name: 'My tasks' }).getByRole('link').filter({ hasText: sku }).first().click();
  await worker.getByRole('button', { name: 'Start task' }).click();
  const form = worker.getByRole('form', { name: 'Confirm task' });
  await expect(form).toBeVisible();
  return form;
}

test('camera scan fills only the chosen field; the receipt still needs an explicit confirmation', async ({ browser }) => {
  test.setTimeout(90_000);
  const sku = `CAM${RUN}`;
  const worker = await receiptTask(browser, sku, DOCK, { permissions: ['camera'] });

  const confirms: string[] = [];
  worker.on('request', (request) => {
    if (request.method() === 'POST' && request.url().includes('/confirm')) confirms.push(request.url());
  });

  const form = await startTask(worker, sku);

  await form.locator('button[aria-describedby="scan-location-label"]').click();
  const scanner = worker.getByTestId('camera-scanner');
  await expect(scanner).toBeVisible();
  await expect(worker.getByRole('dialog', { name: 'Scan location' })).toBeVisible();

  // Decoded on the device; the dialog closes, the field holds the code, and the camera is released.
  await expect(form.locator('#scan-location')).toHaveValue(DOCK, { timeout: 20_000 });
  await expect(scanner).toBeHidden();
  await expect(form.getByLabel('Scan location')).toBeFocused();
  await expect(form.getByLabel('Scan item (SKU or barcode)')).toHaveValue('');
  expect(await worker.evaluate(() => document.querySelectorAll('video').length)).toBe(0);
  await worker.waitForTimeout(1_500);
  expect(confirms).toHaveLength(0);
  await expect(worker.getByTestId('remaining')).toHaveText('10');

  // Typing still works beside the camera, and only Confirm records the work.
  await form.getByLabel('Scan item (SKU or barcode)').fill(sku);
  await form.getByLabel('Actual quantity').fill('4');
  await form.getByRole('button', { name: 'Confirm' }).click();
  await expect(worker.getByRole('status').filter({ hasText: 'Receive 4 units: recorded.' })).toBeVisible();
  await expect(worker.getByTestId('remaining')).toHaveText('6');
  expect(confirms).toHaveLength(1);
});

test('a refused camera explains itself and leaves typing available', async ({ browser }) => {
  const sku = `DEN${RUN}`;
  const worker = await receiptTask(browser, sku, `D${sku}`, {});
  await worker.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException('Permission denied', 'NotAllowedError'));
  });
  const form = await startTask(worker, sku);
  await form.locator('button[aria-describedby="scan-location-label"]').click();
  await expect(worker.getByTestId('camera-scanner').getByRole('alert')).toContainText('Camera access was not allowed');
  await worker.getByRole('button', { name: 'Type it instead' }).click();
  await expect(worker.getByTestId('camera-scanner')).toBeHidden();
  await form.locator('#scan-location').fill(DOCK);
  await expect(form.locator('#scan-location')).toHaveValue(DOCK);
});
