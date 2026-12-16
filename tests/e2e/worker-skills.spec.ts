import { randomUUID } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import { assignmentOverviewSchema, commandResponseSchema } from '../../packages/contracts/src/index.js';
import { e2eOrigin, seededAccount } from './env.js';

/** WF-03: the manager records a worker's skills, zones and equipment, and a zone's requirement, in Task assignment. */
async function signIn(page: Page) {
  const account = seededAccount('manager'); await page.goto('/login');
  await page.getByLabel('Username').fill(account.username); await page.getByLabel('Password').fill(account.password);
  await page.getByRole('button', { name: 'Sign in' }).click(); await expect(page).toHaveURL(/\/manager$/);
}

test('manager restricts a worker with skill checkboxes, zone multi-selection and equipment, then restores it', async ({ page }) => {
  await signIn(page);
  const me = await (await page.request.get('/api/v1/auth/me')).json() as { memberships: { warehouseId: string }[] };
  const base = `/api/v1/warehouses/${me.memberships[0]!.warehouseId}`;
  const run = randomUUID().slice(0, 6).toUpperCase();
  const zone = await page.request.post(`${base}/zones`, { data: { code: `WS${run}`, name: `Skills ${run}` }, headers: { Origin: e2eOrigin(), 'Idempotency-Key': randomUUID() } });
  const zoneCode = (commandResponseSchema.parse(await zone.json()).result as { code: string }).code;
  const worker = async () => assignmentOverviewSchema.parse(await (await page.request.get(`${base}/assignment`)).json()).members.find(m => m.displayName === 'Demo Worker')!;
  try {
    await page.goto('/manager/tasks');
    const panel = page.getByRole('region', { name: 'Task assignment', exact: true });
    await panel.getByLabel('Assignment change reason').fill('Forklift authorization recorded by HR');
    await panel.getByLabel('Edit qualifications: Demo Worker').click();
    const form = panel.getByRole('form', { name: 'Qualifications of Demo Worker' });
    await form.getByLabel('Unrestricted (all task types)').uncheck();
    await form.getByLabel('Picking').check();
    await form.getByLabel('Packing').check();
    await form.getByLabel('All zones').uncheck();
    await form.getByLabel('Permitted zones of Demo Worker').selectOption({ label: `${zoneCode} — Skills ${run}` });
    await form.getByLabel('Forklift').check();
    await form.getByRole('button', { name: 'Save qualifications' }).click();
    await expect.poll(async () => { const m = await worker(); return [m.skills, m.zoneIds?.length, m.equipment]; }).toEqual([['PICKING', 'PACKING'], 1, ['FORKLIFT']]);
    // Closes itself, unless the worker keeps unstarted assignments outside the new profile (shared suite
    // database): then it stays open with that notice, and the manager closes it.
    if (await form.count()) {
      await expect(form.getByRole('status')).toContainText('now need another assignee');
      await form.getByRole('button', { name: 'Close' }).click();
    }
    await expect(form).toHaveCount(0);
    await expect(panel.getByRole('listitem').filter({ hasText: 'Demo Worker' }).getByTestId('qualification-summary')).toHaveText(`Picking, Packing · ${zoneCode} · Forklift`);

    await panel.getByText('Zone equipment requirements', { exact: true }).click();
    await panel.getByLabel(`${zoneCode} requires Forklift`).click(); // saved, then shown from the refreshed overview
    await expect(panel.getByLabel(`${zoneCode} requires Forklift`)).toBeChecked();
  } finally {
    // The suite shares its database: restore the unrestricted profile.
    const m = await worker();
    await page.request.post(`${base}/assignment/members/${m.userId}/qualifications`, { data: { skills: null, zoneIds: null, equipment: [], expectedVersion: m.version, reason: 'Browser test cleanup' }, headers: { Origin: e2eOrigin(), 'Idempotency-Key': randomUUID() } });
  }
});
