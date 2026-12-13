import type { Express } from 'express';
import request from 'supertest';
import type { DataSource } from 'typeorm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { meResponseSchema } from '@wms/contracts';
import { buildApp, cookieHeader, errorOf, login, sessionToken } from '../helpers/app.js';
import { createTestDataSource, truncateAll } from '../helpers/database.js';
import { PASSWORDS, seedFixtures, type Fixtures } from '../helpers/fixtures.js';

describe('warehouse role authorization (server-side)', () => {
  let runtime: DataSource;
  let owner: DataSource;
  let fixtures: Fixtures;
  let app: Express;

  const getWarehouse = (warehouseId: string, token?: string) => {
    const req = request(app).get(`/api/v1/warehouses/${warehouseId}`);
    return token ? req.set('Cookie', cookieHeader(token)) : req;
  };
  const signIn = async (username: string, password: string) => sessionToken(await login(app, username, password));

  beforeAll(async () => {
    runtime = createTestDataSource('runtime');
    owner = createTestDataSource('migrator');
    await Promise.all([runtime.initialize(), owner.initialize()]);
  });
  afterAll(async () => {
    await Promise.all([runtime.destroy(), owner.destroy()]);
  });
  beforeEach(async () => {
    await truncateAll(owner);
    fixtures = await seedFixtures(runtime);
    app = buildApp(runtime);
  });

  it('allows a manager to read their warehouse', async () => {
    const res = await getWarehouse(fixtures.warehouseId, await signIn('manager', PASSWORDS.manager));
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      id: fixtures.warehouseId,
      code: 'DEMO',
      name: 'Demo Warehouse',
      timezone: 'Asia/Kolkata',
      currency: 'INR',
    });
  });

  it('refuses a worker (403) even though they belong to the warehouse', async () => {
    const res = await getWarehouse(fixtures.warehouseId, await signIn('worker', PASSWORDS.worker));
    expect(res.status).toBe(403);
    expect(errorOf(res)).toEqual({ code: 'FORBIDDEN', message: 'You do not have access to this resource.' });
  });

  it('refuses a manager of a different warehouse (403)', async () => {
    const res = await getWarehouse(fixtures.warehouseId, await signIn('other-manager', PASSWORDS.otherManager));
    expect(res.status).toBe(403);
  });

  it('requires authentication (401) and a valid id (400)', async () => {
    expect((await getWarehouse(fixtures.warehouseId)).status).toBe(401);
    const token = await signIn('manager', PASSWORDS.manager);
    const invalid = await getWarehouse('not-a-uuid', token);
    expect(invalid.status).toBe(400);
    expect(errorOf(invalid).code).toBe('VALIDATION_FAILED');
  });

  it('applies membership revocation and role changes to existing sessions immediately', async () => {
    const token = await signIn('manager', PASSWORDS.manager);
    expect((await getWarehouse(fixtures.warehouseId, token)).status).toBe(200);

    await owner.query(`UPDATE wms.warehouse_memberships SET role = 'WORKER' WHERE user_id = $1`, [fixtures.managerId]);
    expect((await getWarehouse(fixtures.warehouseId, token)).status).toBe(403);

    await owner.query(`UPDATE wms.warehouse_memberships SET role = 'MANAGER', active = false WHERE user_id = $1`, [
      fixtures.managerId,
    ]);
    expect((await getWarehouse(fixtures.warehouseId, token)).status).toBe(403);
    const me = await request(app).get('/api/v1/auth/me').set('Cookie', cookieHeader(token));
    expect(meResponseSchema.parse(me.body).memberships).toEqual([]);
  });
});
