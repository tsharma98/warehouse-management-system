import type { Express } from 'express';
import request from 'supertest';
import type { DataSource } from 'typeorm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { buildApp, cookieHeader, errorOf, login, ORIGIN, sessionSetCookie, sessionToken } from '../helpers/app.js';
import { createTestDataSource, truncateAll } from '../helpers/database.js';
import { PASSWORDS, seedFixtures } from '../helpers/fixtures.js';

describe('security controls', () => {
  let runtime: DataSource;
  let owner: DataSource;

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
    await seedFixtures(runtime);
  });

  describe('login rate limit', () => {
    it('returns 429 after the configured failures, even for correct credentials', async () => {
      const app = buildApp(runtime, { loginRateLimit: { max: 3 } });
      for (let attempt = 0; attempt < 3; attempt += 1) {
        expect((await login(app, 'manager', 'wrong-password')).status).toBe(401);
      }
      const blocked = await login(app, 'manager', PASSWORDS.manager);
      expect(blocked.status).toBe(429);
      expect(errorOf(blocked)).toEqual({
        code: 'RATE_LIMITED',
        message: 'Too many failed sign-in attempts. Try again later.',
      });
      expect(blocked.headers['retry-after']).toBeDefined();
      expect(sessionSetCookie(blocked)).toBeUndefined();
      expect(await sessionCount()).toBe(0);
    });

    it('does not count successful sign-ins', async () => {
      const app = buildApp(runtime, { loginRateLimit: { max: 2 } });
      for (let attempt = 0; attempt < 4; attempt += 1) {
        expect((await login(app, 'worker', PASSWORDS.worker)).status).toBe(200);
      }
    });

    it('ignores client-supplied X-Forwarded-For when no proxy is trusted', async () => {
      const app = buildApp(runtime, { loginRateLimit: { max: 2 } });
      await login(app, 'manager', 'wrong-password').set('X-Forwarded-For', '203.0.113.1');
      await login(app, 'manager', 'wrong-password').set('X-Forwarded-For', '203.0.113.2');
      const spoofed = await login(app, 'manager', 'wrong-password').set('X-Forwarded-For', '203.0.113.3');
      expect(spoofed.status).toBe(429);
    });

    it('keys on the forwarded client address only when the proxy is configured as trusted', async () => {
      const app = buildApp(runtime, { trustProxy: ['loopback'], loginRateLimit: { max: 2 } });
      await login(app, 'manager', 'wrong-password').set('X-Forwarded-For', '203.0.113.1');
      await login(app, 'manager', 'wrong-password').set('X-Forwarded-For', '203.0.113.1');
      expect((await login(app, 'manager', 'wrong-password').set('X-Forwarded-For', '203.0.113.1')).status).toBe(429);
      expect((await login(app, 'manager', 'wrong-password').set('X-Forwarded-For', '203.0.113.2')).status).toBe(401);
    });
  });

  describe('same-origin (CSRF) protection', () => {
    let app: Express;
    beforeEach(() => {
      app = buildApp(runtime);
    });

    it('rejects a login from a foreign origin without creating a session', async () => {
      const res = await request(app)
        .post('/api/v1/auth/login')
        .set('Origin', 'https://attacker.example')
        .send({ username: 'manager', password: PASSWORDS.manager });
      expect(res.status).toBe(403);
      expect(errorOf(res)).toEqual({ code: 'ORIGIN_REJECTED', message: 'Request origin is not allowed.' });
      expect(sessionSetCookie(res)).toBeUndefined();
      expect(await sessionCount()).toBe(0);
    });

    it('rejects state-changing requests without an Origin header, and the "null" origin', async () => {
      const body = { username: 'manager', password: PASSWORDS.manager };
      expect((await request(app).post('/api/v1/auth/login').send(body)).status).toBe(403);
      expect((await request(app).post('/api/v1/auth/login').set('Origin', 'null').send(body)).status).toBe(403);
      expect(await sessionCount()).toBe(0);
    });

    it('rejects a cross-origin logout and leaves the victim session valid', async () => {
      const token = sessionToken(await login(app, 'manager', PASSWORDS.manager));
      const res = await request(app)
        .post('/api/v1/auth/logout')
        .set('Origin', 'https://attacker.example')
        .set('Cookie', cookieHeader(token));
      expect(res.status).toBe(403);
      expect((await request(app).get('/api/v1/auth/me').set('Cookie', cookieHeader(token))).status).toBe(200);
    });

    it('never emits CORS headers', async () => {
      const read = await request(app).get('/api/v1/health').set('Origin', 'https://attacker.example');
      expect(read.headers['access-control-allow-origin']).toBeUndefined();
      const preflight = await request(app)
        .options('/api/v1/auth/login')
        .set('Origin', 'https://attacker.example')
        .set('Access-Control-Request-Method', 'POST');
      expect(preflight.headers['access-control-allow-origin']).toBeUndefined();
      expect(preflight.headers['access-control-allow-credentials']).toBeUndefined();
    });
  });

  describe('session cookie', () => {
    it('is HttpOnly, SameSite=Lax, Path=/ with an expiry, and not Secure outside production', async () => {
      const cookie = sessionSetCookie(await login(buildApp(runtime), 'manager', PASSWORDS.manager));
      expect(cookie).toMatch(/; HttpOnly/);
      expect(cookie).toMatch(/; SameSite=Lax/);
      expect(cookie).toMatch(/; Path=\//);
      expect(cookie).toMatch(/; Expires=/);
      expect(cookie).not.toMatch(/; Secure/);
    });

    it('is Secure (on login and logout) with HSTS when configured for production', async () => {
      const app = buildApp(runtime, { env: 'production', session: { secureCookie: true } });
      const res = await login(app, 'manager', PASSWORDS.manager);
      expect(sessionSetCookie(res)).toMatch(/; Secure/);
      expect(sessionSetCookie(res)).toMatch(/; HttpOnly/);
      expect(sessionSetCookie(res)).toMatch(/; SameSite=Lax/);
      expect(res.headers['strict-transport-security']).toMatch(/max-age=\d+/);

      const out = await request(app)
        .post('/api/v1/auth/logout')
        .set('Origin', ORIGIN)
        .set('Cookie', cookieHeader(sessionToken(res)));
      expect(sessionSetCookie(out)).toMatch(/; Secure/);
    });
  });

  it('sends baseline security headers', async () => {
    const res = await request(buildApp(runtime)).get('/api/v1/health');
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['content-security-policy']).toMatch(/default-src 'self'/);
    expect(res.headers['content-security-policy']).not.toMatch(/upgrade-insecure-requests/);
    expect(res.headers['strict-transport-security']).toBeUndefined();
  });
});
