import { randomUUID } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import { commandResponseSchema, locationListSchema } from '../../packages/contracts/src/index.js';
import { e2eOrigin, seededAccount } from './env.js';

/**
 * The 3D floor plan (UX-03). Every fixture is a new zone with its own codes, so the tests do not
 * depend on each other or on the demo data. Business state is read from the scene's labels
 * (`data-state`), which carry the same sentence as the 2D tiles; positions come from the labels'
 * anchors, which the scene keeps on its slots.
 */
const spatial = (aisle: string | null, rack: string | null, level: string | null = null) => ({ x: null, y: null, z: null, width: null, height: null, depth: null, aisle, rack, level });

async function signIn(page: Page) {
  const account = seededAccount('manager');
  await page.goto('/login');
  await page.getByLabel('Username').fill(account.username);
  await page.getByLabel('Password').fill(account.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL(/\/manager$/);
}
async function command(page: Page, path: string, body: object, method: 'post' | 'put' = 'post'): Promise<unknown> {
  const response = await page.request[method](path, { data: body, headers: { Origin: e2eOrigin(), 'Idempotency-Key': randomUUID() } });
  expect(response.ok(), await response.text()).toBe(true);
  return commandResponseSchema.parse(await response.json()).result;
}
const read = async (page: Page, path: string): Promise<unknown> => (await page.request.get(path)).json();

/** One zone in one aisle: a weight-limited bay, an empty bay above it, a blocked bay, a bay without limits, a dock and a packing place. */
async function fixture(page: Page) {
  await signIn(page);
  const me = (await read(page, '/api/v1/auth/me')) as { user: { id: string }; memberships: { warehouseId: string }[] };
  const base = `/api/v1/warehouses/${me.memberships[0]!.warehouseId}`;
  const run = randomUUID().slice(0, 8).toUpperCase();
  const zone = (await command(page, `${base}/zones`, { code: `T${run}`, name: `Spatial ${run}` })) as { id: string; code: string };
  const location = async (prefix: string, type: string, values: object = {}) =>
    (await command(page, `${base}/locations`, { zoneId: zone.id, code: `${prefix}${run}`, type, blocked: false, capabilities: [], unitCapacity: 100, maxWeightG: null, spatial: spatial(null, null), ...values })) as { id: string; code: string };
  const store = await location('S1', 'STORAGE', { maxWeightG: 10_000, spatial: spatial('A', '1', '1') });
  const upper = await location('S2', 'STORAGE', { spatial: spatial('A', '1', '2') });
  const blocked = await location('S3', 'STORAGE', { blocked: true, spatial: spatial('A', '2', '1') });
  const open = await location('U1', 'STORAGE', { unitCapacity: null, spatial: spatial('A', '3', '1') });
  const dock = await location('R', 'RECEIVING');
  const pack = await location('P', 'PACKING');
  const sku = (await command(page, `${base}/skus`, { code: `D${run}`, name: `Spatial ${run}`, batchTracked: false, expiryTracked: false, requiredCapabilities: [], unitWeightG: 1000, unitCost: '1', identifiers: [] })) as { id: string; code: string };
  const gain = (to: { id: string }, quantity: number) =>
    command(page, `${base}/inventory/adjustments/gain`, { skuId: sku.id, locationId: to.id, quantity, reason: 'Verified count', batchCode: null, expiryDate: null, receivedAt: null, discoveredAt: '2026-01-01T00:00:00.000Z' });
  await gain(store, 6);
  await gain(open, 4);
  return { base, run, userId: me.user.id, zone, store, upper, blocked, open, dock, pack, sku };
}

const scene = (page: Page) => page.getByTestId('warehouse-3d');
const label = (page: Page, code: string) => page.locator(`[data-location-label="${code}"]`);

async function open3d(page: Page, query: string) {
  await page.goto(`/manager/floor-plan?view=3d&${query}`);
  await expect(scene(page)).toHaveAttribute('data-ready', 'true', { timeout: 30_000 });
}

/** Where a slot is on the page: its label's anchor, a few pixels into its top face. */
async function slotPoint(page: Page, code: string): Promise<{ x: number; y: number }> {
  const box = (await scene(page).boundingBox())!;
  const transform = await label(page, code).evaluate((element) => (element as HTMLElement).style.transform);
  const [, x, y] = /translate\(([-\d.]+)px, ([-\d.]+)px\)/.exec(transform)!;
  return { x: box.x + Number(x), y: box.y + Number(y) - 3 };
}

test('the 3D view draws every location of the zone, with its state, as the API reports it', async ({ page }) => {
  const f = await fixture(page);
  const locations = locationListSchema.parse(await read(page, `${f.base}/locations?zoneId=${f.zone.id}&limit=200`)).items;
  await open3d(page, `zone=${f.zone.code}`);
  await expect(scene(page)).toHaveAttribute('data-slots', String(locations.length));
  for (const location of locations) await expect(label(page, location.code)).toHaveCount(1);
  // The same words as the 2D tiles: the tighter limit, empty, blocked, no limit.
  await expect(label(page, f.store.code)).toHaveAttribute('data-state', /60% of weight/);
  await expect(label(page, f.upper.code)).toHaveAttribute('data-state', /Empty/);
  await expect(label(page, f.blocked.code)).toHaveAttribute('data-state', /blocked/);
  await expect(label(page, f.open.code)).toHaveAttribute('data-state', /4 units, no limit/);
  await expect(page.getByText('Illustrative schematic: arranged by flow, zone, aisle, rack and level. Not a measured floor plan.')).toBeVisible();
  await expect(page.getByRole('complementary', { name: 'Selection' })).toContainText(`${locations.length} locations in 1 zone shown.`);
});

test('a click selects a location: its details and drill-downs beside the scene, shared with the table', async ({ page }) => {
  const f = await fixture(page);
  await open3d(page, `zone=${f.zone.code}`);
  const point = await slotPoint(page, f.store.code);
  await page.mouse.click(point.x, point.y);
  await expect(page).toHaveURL(new RegExp(`location=${f.store.code}`));
  const aside = page.getByRole('complementary', { name: `Location ${f.store.code}` });
  await expect(aside.getByRole('heading', { name: f.store.code })).toBeVisible();
  await expect(aside.getByRole('region', { name: 'Load and limits' })).toContainText('The weight limit is the tighter one: 60%.');
  await expect(aside.getByRole('table', { name: `Stock at ${f.store.code}` })).toContainText(f.sku.code);
  await expect(aside.getByRole('link', { name: 'Balances' })).toHaveAttribute('href', `/manager/inventory?tab=balances&location=${f.store.id}`);
  await expect(aside.getByRole('link', { name: 'Movements' })).toHaveAttribute('href', `/manager/inventory?tab=movements&location=${f.store.id}`);
  await expect(aside.getByRole('link', { name: 'Location settings' })).toHaveAttribute('href', `/manager/setup/locations/${f.store.id}`);
  await expect(page.locator(`[data-selected-tag="${f.store.code}"]`)).toHaveCount(1);

  // The selection is the page's: the table opens the same location, and keeps the zone.
  await page.getByRole('group', { name: 'Show as' }).getByRole('button', { name: 'Table' }).click();
  await expect(page.getByRole('dialog', { name: f.store.code })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('table', { name: 'Locations on the floor plan' }).getByRole('row')).toHaveCount(7);

  // A drill-down leads to the inventory of that place.
  await open3d(page, `zone=${f.zone.code}&location=${f.store.code}`);
  await page.getByRole('complementary', { name: `Location ${f.store.code}` }).getByRole('link', { name: 'Balances' }).click();
  await expect(page).toHaveURL(new RegExp(`/manager/inventory\\?tab=balances&location=${f.store.id}`));

  // Clearing the selection.
  await open3d(page, `zone=${f.zone.code}&location=${f.store.code}`);
  await page.getByRole('button', { name: 'Clear the selection' }).click();
  await expect(page).not.toHaveURL(/location=/);
  await expect(page.getByRole('complementary', { name: 'Selection' })).toContainText('Select a location');
});

test('the keyboard alone moves, selects, clears, zooms and resets', async ({ page }) => {
  const f = await fixture(page);
  await open3d(page, `zone=${f.zone.code}`);
  await scene(page).focus();
  await page.keyboard.press('ArrowRight');
  const first = await scene(page).getAttribute('data-cursor');
  expect(first).toBeTruthy();
  await expect(scene(page).getByRole('status')).toContainText(first!);
  await page.keyboard.press('ArrowRight');
  const second = await scene(page).getAttribute('data-cursor');
  expect(second).toBeTruthy();
  expect(second).not.toBe(first);
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(new RegExp(`location=${second}`));
  await expect(page.getByRole('complementary', { name: `Location ${second}` })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page).not.toHaveURL(/location=/);

  const where = () => label(page, f.store.code).evaluate((element) => (element as HTMLElement).style.transform);
  const home = await where();
  await page.keyboard.press('+');
  await expect.poll(where).not.toBe(home);
  await page.keyboard.press('0');
  await expect.poll(where).toBe(home);
  await page.getByRole('button', { name: 'Zoom in' }).click();
  await expect.poll(where).not.toBe(home);
  await page.getByRole('button', { name: 'Reset view' }).click();
  await expect.poll(where).toBe(home);
});

test('held stock, active work and one product colour the 3D view as they colour the 2D plan', async ({ page }) => {
  const f = await fixture(page);
  // A delivery at the dock: an unidentified carton (held apart), a receipt that stops (an open exception) and its task (active work).
  const delivery = (await command(page, `${f.base}/inbound-orders`, { code: `IN${f.run}`, expectedDate: '2026-12-20', receivingLocationId: f.dock.id, receiptAssigneeUserId: f.userId, lines: [{ skuId: f.sku.id, expectedQuantity: 10 }] })) as { id: string };
  await command(page, `${f.base}/inbound-orders/${delivery.id}/unexpected-goods`, { disposition: 'UNIDENTIFIED', quantity: 3, identifiers: [], description: `Carton ${f.run}` });
  const { items } = (await read(page, `${f.base}/tasks?status=ACTIVE&limit=200`)) as { items: { id: string; sku: { code: string } | null }[] };
  const receipt = items.find((task) => task.sku?.code === f.sku.code)!;
  await command(page, `${f.base}/tasks/${receipt.id}/start`, {});
  await command(page, `${f.base}/tasks/${receipt.id}/report-exception`, { note: `Torn ${f.run}`, observedQuantity: 4 });

  await open3d(page, `zone=${f.zone.code}`);
  await expect(label(page, f.dock.code)).toHaveAttribute('data-state', /\d+ open exceptions?$/);
  const colour = page.getByRole('group', { name: 'Colour the plan by' });
  await colour.getByRole('button', { name: 'Held stock' }).click();
  await expect(label(page, f.dock.code)).toHaveAttribute('data-state', /3 unidentified/);
  await expect(label(page, f.store.code)).toHaveAttribute('data-state', /None held/);
  await expect(page.getByRole('list', { name: 'Legend' })).toContainText('Held, rejected, damaged, restricted or unidentified goods');

  await colour.getByRole('button', { name: 'Active work' }).click();
  await expect(label(page, f.dock.code)).toHaveAttribute('data-state', /1 active task/);
  await expect(label(page, f.upper.code)).toHaveAttribute('data-state', /No active task/);

  await colour.getByRole('button', { name: 'One product' }).click();
  await page.getByLabel('Product').selectOption(f.sku.id);
  await expect(label(page, f.store.code)).toHaveAttribute('data-state', /, 6 units, /);
  await expect(label(page, f.upper.code)).toHaveAttribute('data-state', /Not here/);
  // The scene stays the same: a view changes colours, not the camera.
  await expect(scene(page)).toHaveAttribute('data-ready', 'true');
});

test('a zone without locations, inactive places and the zone filter', async ({ page }) => {
  const f = await fixture(page);
  const empty = (await command(page, `${f.base}/zones`, { code: `E${f.run}`, name: `Empty ${f.run}` })) as { code: string };
  await open3d(page, `zone=${empty.code}`);
  await expect(scene(page)).toHaveAttribute('data-slots', '0');
  await expect(page.locator(`[data-zone-label="${empty.code}"]`)).toContainText('no locations shown');

  // An inactive place appears only on request, faded and said to be inactive.
  const current = (await read(page, `${f.base}/locations/${f.upper.id}`)) as { version: number };
  await command(page, `${f.base}/locations/${f.upper.id}`, { type: 'STORAGE', blocked: false, capabilities: [], unitCapacity: 100, maxWeightG: null, spatial: spatial('A', '1', '2'), active: false, expectedVersion: current.version }, 'put');
  await open3d(page, `zone=${f.zone.code}`);
  await expect(scene(page)).toHaveAttribute('data-slots', '5');
  // The box follows the address, which the router updates a moment later: click, then wait for it.
  await page.getByLabel(/^Show \d+ inactive locations?$/).click();
  await expect(page.getByLabel(/^Show \d+ inactive locations?$/)).toBeChecked();
  await expect(scene(page)).toHaveAttribute('data-slots', '6');
  await expect(label(page, f.upper.code)).toHaveAttribute('data-state', /inactive/);

  // The panel's zone list filters to one zone; All zones returns.
  await page.goto('/manager/floor-plan?view=3d');
  await expect(scene(page)).toHaveAttribute('data-ready', 'true', { timeout: 30_000 });
  await page.getByRole('button', { name: `Show only zone Spatial ${f.run}` }).click();
  await expect(page).toHaveURL(new RegExp(`zone=${f.zone.code}`));
  await expect(scene(page)).toHaveAttribute('data-slots', '5');
});

test('without WebGL, the 3D view offers the 2D plan and the table', async ({ page }) => {
  const f = await fixture(page);
  await page.addInitScript(() => {
    const original = Reflect.get(HTMLCanvasElement.prototype, 'getContext') as (...args: unknown[]) => unknown;
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, kind: string, ...rest: unknown[]) {
      return kind.includes('webgl') ? null : original.call(this, kind, ...rest);
    } as typeof HTMLCanvasElement.prototype.getContext;
  });
  await page.goto(`/manager/floor-plan?view=3d&zone=${f.zone.code}`);
  await expect(page.getByText('This browser cannot draw the 3D view: WebGL is not available.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Try again' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Show the 2D plan' }).click();
  await expect(page).not.toHaveURL(/view=/);
  await expect(page.locator(`[data-tile="${f.store.code}"]`)).toBeVisible();
  await page.goto(`/manager/floor-plan?view=3d&zone=${f.zone.code}`);
  await page.getByRole('button', { name: 'Show the table' }).click();
  await expect(page.getByRole('table', { name: 'Locations on the floor plan' })).toBeVisible();
});

test('a renderer that fails to start, or loses its device, leaves the page usable', async ({ page }) => {
  const f = await fixture(page);
  // The probe gets a context; the renderer does not.
  await page.addInitScript(() => {
    const original = Reflect.get(HTMLCanvasElement.prototype, 'getContext') as (...args: unknown[]) => unknown;
    let given = 0;
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, kind: string, ...rest: unknown[]) {
      if (kind.includes('webgl') && (window as { refuseRenderer?: boolean }).refuseRenderer !== false && (given += 1) > 1) return null;
      return original.call(this, kind, ...rest);
    } as typeof HTMLCanvasElement.prototype.getContext;
  });
  await page.goto(`/manager/floor-plan?view=3d&zone=${f.zone.code}`);
  await expect(page.getByText('The 3D view could not start in this browser.')).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole('heading', { name: 'Floor plan' })).toBeVisible();
  await page.evaluate(() => ((window as { refuseRenderer?: boolean }).refuseRenderer = false));
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(scene(page)).toHaveAttribute('data-ready', 'true', { timeout: 30_000 });

  // The device is reset under it.
  await page.evaluate(() => {
    const canvas = document.querySelector('[data-testid="warehouse-3d"] canvas') as HTMLCanvasElement;
    (canvas.getContext('webgl2') as WebGL2RenderingContext).getExtension('WEBGL_lose_context')!.loseContext();
  });
  await expect(page.getByText('The 3D view stopped because the graphics device was reset.')).toBeVisible();
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(scene(page)).toHaveAttribute('data-ready', 'true', { timeout: 30_000 });
});

test('switching views releases the renderer: twenty round trips, no leaked graphics context', async ({ page }) => {
  const f = await fixture(page);
  const warnings: string[] = [];
  page.on('console', (message) => {
    if (/WebGL|context/i.test(message.text())) warnings.push(message.text());
  });
  await open3d(page, `zone=${f.zone.code}`);
  const views = page.getByRole('group', { name: 'Show as' });
  for (let round = 0; round < 20; round += 1) {
    await views.getByRole('button', { name: '2D plan' }).click();
    await expect(page.locator('canvas')).toHaveCount(0);
    await views.getByRole('button', { name: '3D' }).click();
    await expect(scene(page)).toHaveAttribute('data-ready', 'true', { timeout: 30_000 });
  }
  expect(warnings.filter((text) => /too many active webgl contexts|context lost/i.test(text))).toEqual([]);
  await expect(page.locator('canvas')).toHaveCount(1);
});

test('a zone of 300 storage places: every one drawn, named and selectable from the keyboard', async ({ page }) => {
  const f = await fixture(page);
  const big = (await command(page, `${f.base}/zones`, { code: `L${f.run}`, name: `Large ${f.run}` })) as { id: string; code: string };
  const codes: string[] = [];
  for (const aisle of ['A', 'B', 'C'])
    for (let rack = 1; rack <= 25; rack += 1)
      for (let level = 1; level <= 4; level += 1) {
        const code = `L${f.run}${aisle}${String(rack).padStart(2, '0')}${level}`;
        codes.push(code);
        await command(page, `${f.base}/locations`, { zoneId: big.id, code, type: 'STORAGE', blocked: false, capabilities: [], unitCapacity: 10, maxWeightG: null, spatial: spatial(aisle, String(rack), String(level)) });
      }
  const started = Date.now();
  await open3d(page, `zone=${big.code}`);
  const ready = Date.now() - started;
  await expect(scene(page)).toHaveAttribute('data-slots', '300');
  await expect(page.locator('[data-location-label]')).toHaveCount(300);
  for (const code of [codes[0]!, codes[149]!, codes[299]!]) await expect(label(page, code)).toHaveCount(1);
  // Every place is reachable: Enter on the keyboard's place selects exactly that place.
  await scene(page).focus();
  for (let press = 0; press < 5; press += 1) await page.keyboard.press('ArrowDown');
  const cursor = (await scene(page).getAttribute('data-cursor'))!;
  await page.keyboard.press('Enter');
  await expect(page.getByRole('complementary', { name: `Location ${cursor}` })).toBeVisible();
  test.info().annotations.push({ type: 'performance', description: `300 places ready in ${ready} ms (navigation to first frame, software WebGL)` });
});
