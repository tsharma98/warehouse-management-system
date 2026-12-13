import { meResponseSchema } from '@wms/contracts';
import type { Express } from 'express';
import request from 'supertest';
import type { DataSource } from 'typeorm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { generateSessionToken, hashSessionToken } from '../../src/modules/auth/session-token.js';
import { buildApp, cookieHeader, errorOf, login, ORIGIN, sessionSetCookie, sessionToken } from '../helpers/app.js';
import { createTestDataSource, truncateAll } from '../helpers/database.js';
import { PASSWORDS, seedFixtures, type Fixtures } from '../helpers/fixtures.js';

describe('session authentication', () => {
  let runtime: DataSource;
  let owner: DataSource;
  let fixtures: Fixtures;
  let app: Express;

  const me = (token: string) => request(app).get('/api/v1/auth/me').set('Cookie', cookieHeader(token));
  const sessionCount = async () =>
    (await owner.query<{ n: number }[]>('SELECT count(*)::int AS n FROM wms.user_sessions'))[0]?.n;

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

  it('GET /me without a session is 401 with the error envelope', async () => {
    const res = await request(app).get('/api/v1/auth/me');
    expect(res.status).toBe(401);
    expect(res.body).toEqual({
      error: { code: 'UNAUTHENTICATED', message: 'Authentication required.' },
      requestId: res.headers['x-request-id'],
    });
  });

  it('GET /me with an unknown or malformed token is 401', async () => {
    expect((await me(generateSessionToken())).status).toBe(401);
    expect((await me('not-a-token')).status).toBe(401);
  });

  it('valid login returns the user and memberships; the cookie authenticates /me', async () => {
    const res = await login(app, '  Manager ', PASSWORDS.manager);
    expect(res.status).toBe(200);
    expect(meResponseSchema.parse(res.body)).toEqual({
      user: { id: fixtures.managerId, username: 'manager', displayName: 'Test Manager' },
      memberships: [
        { warehouseId: fixtures.warehouseId, warehouseCode: 'DEMO', warehouseName: 'Demo Warehouse', role: 'MANAGER' },
      ],
    });

    const current = await me(sessionToken(res));
    expect(current.status).toBe(200);
    expect(current.body).toEqual(res.body);
  });

  it('stores only the SHA-256 hash of the session token, never the token', async () => {
    const res = await login(app, 'worker', PASSWORDS.worker);
    const token = sessionToken(res);

    const rows = await owner.query<{ token_hash: string; live: boolean; revoked_at: Date | null }[]>(
      'SELECT token_hash, expires_at > now() AS live, revoked_at FROM wms.user_sessions WHERE user_id = $1',
      [fixtures.workerId],
    );
    expect(rows).toEqual([{ token_hash: hashSessionToken(token), live: true, revoked_at: null }]);
    const [leak] = await owner.query<{ n: number }[]>(
      'SELECT count(*)::int AS n FROM wms.user_sessions s WHERE position($1 IN s::text) > 0',
      [token],
    );
    expect(leak?.n).toBe(0);
  });

  it('logout revokes the session server-side and clears the cookie', async () => {
    const token = sessionToken(await login(app, 'manager', PASSWORDS.manager));

    const out = await request(app).post('/api/v1/auth/logout').set('Origin', ORIGIN).set('Cookie', cookieHeader(token));
    expect(out.status).toBe(204);
    expect(sessionSetCookie(out)).toMatch(/^wms_session=;.*Expires=Thu, 01 Jan 1970 00:00:00 GMT/);

    expect((await me(token)).status).toBe(401);
    const [row] = await owner.query<{ revoked: boolean }[]>(
      'SELECT revoked_at IS NOT NULL AS revoked FROM wms.user_sessions WHERE user_id = $1',
      [fixtures.managerId],
    );
    expect(row?.revoked).toBe(true);
  });

  it('wrong password, unknown user and inactive user all get the same generic 401 and no session', async () => {
    await owner.query('UPDATE wms.users SET active = false WHERE id = $1', [fixtures.workerId]);

    const attempts = [
      await login(app, 'manager', 'wrong-password'),
      await login(app, 'nobody', 'whatever-password'),
      await login(app, 'worker', PASSWORDS.worker),
    ];
    for (const res of attempts) {
      expect(res.status).toBe(401);
      expect(errorOf(res)).toEqual({ code: 'INVALID_CREDENTIALS', message: 'Invalid username or password.' });
      expect(sessionSetCookie(res)).toBeUndefined();
    }
    expect(await sessionCount()).toBe(0);
  });

  it('rejects an expired session', async () => {
    const token = sessionToken(await login(app, 'manager', PASSWORDS.manager));
    await owner.query(
      `UPDATE wms.user_sessions SET created_at = now() - interval '2 hours', expires_at = now() - interval '1 second'`,
    );
    expect((await me(token)).status).toBe(401);
  });

  it('deactivating a user invalidates their existing sessions immediately', async () => {
    const token = sessionToken(await login(app, 'worker', PASSWORDS.worker));
    await owner.query('UPDATE wms.users SET active = false WHERE id = $1', [fixtures.workerId]);
    expect((await me(token)).status).toBe(401);
  });

  it('a new login revokes the session the browser already held', async () => {
    const first = sessionToken(await login(app, 'manager', PASSWORDS.manager));
    const second = await login(app, 'manager', PASSWORDS.manager).set('Cookie', cookieHeader(first));
    expect(second.status).toBe(200);
    expect((await me(first)).status).toBe(401);
    expect((await me(sessionToken(second))).status).toBe(200);
  });

  it('validates login input with 400 envelopes', async () => {
    const missing = await request(app).post('/api/v1/auth/login').set('Origin', ORIGIN).send({ username: 'manager' });
    expect(missing.status).toBe(400);
    expect(errorOf(missing).code).toBe('VALIDATION_FAILED');
    const details = errorOf(missing).details as { path: string; message: string }[];
    expect(details.map((detail) => detail.path)).toEqual(['password']);

    const malformed = await request(app)
      .post('/api/v1/auth/login')
      .set('Origin', ORIGIN)
      .set('Content-Type', 'application/json')
      .send('{"username":');
    expect(malformed.status).toBe(400);
    expect(errorOf(malformed)).toEqual({ code: 'VALIDATION_FAILED', message: 'Request body could not be parsed.' });
    expect(await sessionCount()).toBe(0);
  });
});
