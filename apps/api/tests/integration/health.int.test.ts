import request from 'supertest';
import type { DataSource } from 'typeorm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { createDataSource } from '../../src/db/data-source.js';
import { generateSessionToken } from '../../src/modules/auth/session-token.js';
import { buildApp, cookieHeader, errorOf, testConfig } from '../helpers/app.js';
import { createTestDataSource } from '../helpers/database.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

describe('GET /api/v1/health', () => {
  let runtime: DataSource;

  beforeAll(async () => {
    runtime = createTestDataSource('runtime');
    await runtime.initialize();
  });
  afterAll(async () => {
    await runtime.destroy();
  });

  it('reports ok after a real database round trip', async () => {
    const res = await request(buildApp(runtime)).get('/api/v1/health');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: 'ok' });
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.headers['x-request-id']).toMatch(UUID);
    expect(res.headers['x-powered-by']).toBeUndefined();
  });

  it('returns a generic 503 envelope when the connection pool is closed', async () => {
    const closed = createTestDataSource('runtime');
    await closed.initialize();
    await closed.destroy();

    const res = await request(buildApp(closed)).get('/api/v1/health');
    expect(res.status).toBe(503);
    expect(res.body).toEqual({
      error: { code: 'SERVICE_UNAVAILABLE', message: 'Service temporarily unavailable. Retry later.' },
      requestId: res.headers['x-request-id'],
    });
  });

  it('maps a database outage on other routes to a retryable 503, not a 500', async () => {
    const closed = createTestDataSource('runtime');
    await closed.initialize();
    await closed.destroy();

    const res = await request(buildApp(closed))
      .get('/api/v1/auth/me')
      .set('Cookie', cookieHeader(generateSessionToken()));
    expect(res.status).toBe(503);
    expect(errorOf(res)).toEqual({
      code: 'SERVICE_UNAVAILABLE',
      message: 'Service temporarily unavailable. Retry later.',
    });
  });

  it('does not reveal connection details when the database was never reachable', async () => {
    const unreachable = createDataSource(
      { url: 'postgres://wms_runtime:not-the-password@127.0.0.1:1/wms_test', ssl: false, poolMax: 1 },
      'wms-test-unreachable',
    );
    await expect(unreachable.initialize()).rejects.toThrow();

    const res = await request(createApp({ config: testConfig(), dataSource: unreachable })).get('/api/v1/health');
    expect(res.status).toBe(503);
    expect(errorOf(res).code).toBe('SERVICE_UNAVAILABLE');
    expect(res.text).not.toMatch(/127\.0\.0\.1|ECONNREFUSED|not-the-password|wms_runtime|postgres|stack/i);
  });
});
