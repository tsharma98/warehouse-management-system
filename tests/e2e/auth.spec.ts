import { devices, expect, test, type Page } from '@playwright/test';
import { seededAccount } from './env.js';

async function signIn(page: Page, account: { username: string; password: string }) {
  await page.getByLabel('Username').fill(account.username);
  await page.getByLabel('Password').fill(account.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
}

test('manager signs in to the manager workspace and is kept out of the worker shell', async ({ page }) => {
  await page.goto('/');
  await expect(page).toHaveURL(/\/login$/);

  await signIn(page, seededAccount('manager'));
  await expect(page).toHaveURL(/\/manager$/);
  await expect(page.getByRole('heading', { name: 'Manager workspace' })).toBeVisible();
  // Loaded from the manager-only warehouse endpoint.
  await expect(page.getByText(process.env.SEED_WAREHOUSE_TIMEZONE || 'Asia/Kolkata')).toBeVisible();

  await page.goto('/worker');
  await expect(page).toHaveURL(/\/manager$/);

  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page).toHaveURL(/\/login$/);
  await page.goto('/manager');
  await expect(page).toHaveURL(/\/login$/);
});

test('worker signs in on a phone-sized screen and sees only their task queue', async ({ browser }) => {
  const context = await browser.newContext({ ...devices['Pixel 7'] });
  const page = await context.newPage();
  await page.goto('/worker');
  await expect(page).toHaveURL(/\/login$/);

  await signIn(page, seededAccount('worker'));
  await expect(page).toHaveURL(/\/worker$/);
  await expect(page.getByRole('heading', { name: 'My tasks' })).toBeVisible();
  // The E2E database persists between runs, so the queue may hold tasks from other specs.
  await expect(page.getByText('No tasks assigned').or(page.getByRole('list', { name: 'My tasks' }))).toBeVisible();

  await page.goto('/manager');
  await expect(page).toHaveURL(/\/worker$/);
  // The server refuses the manager-only endpoint for this session regardless of the UI.
  const me = (await (await page.request.get('/api/v1/auth/me')).json()) as { memberships: { warehouseId: string }[] };
  const warehouseId = me.memberships[0]?.warehouseId;
  expect(warehouseId).toBeDefined();
  expect((await page.request.get(`/api/v1/warehouses/${warehouseId}`)).status()).toBe(403);
  await context.close();
});

test('a wrong password shows a generic error and no session is created', async ({ page, context }) => {
  await page.goto('/login');
  await signIn(page, { username: seededAccount('manager').username, password: 'definitely-wrong-password' });
  await expect(page.getByRole('alert')).toHaveText('Invalid username or password.');
  await expect(page).toHaveURL(/\/login$/);
  expect((await context.cookies()).some((cookie) => cookie.name === 'wms_session')).toBe(false);
});

test('the session cookie is HttpOnly, SameSite=Lax and Secure in production mode', async ({ page, context }) => {
  await page.goto('/login');
  await signIn(page, seededAccount('manager'));
  await expect(page).toHaveURL(/\/manager$/);

  const session = (await context.cookies()).find((cookie) => cookie.name === 'wms_session');
  expect(session).toMatchObject({ httpOnly: true, sameSite: 'Lax', secure: true, path: '/' });
  expect(await page.evaluate(() => document.cookie)).not.toContain('wms_session');
});
