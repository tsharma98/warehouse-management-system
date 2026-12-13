import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { Express } from 'express';
import request from 'supertest';
import type { DataSource } from 'typeorm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp, ORIGIN } from '../helpers/app.js';
import { createTestDataSource } from '../helpers/database.js';

describe('same-origin SPA serving', () => {
  let runtime: DataSource;
  let distDir: string;
  let app: Express;

  const expectJson404 = (res: request.Response) => {
    expect(res.status).toBe(404);
    expect(res.headers['content-type']).toMatch(/application\/json/);
    expect(res.body).toEqual({
      error: { code: 'NOT_FOUND', message: 'Resource not found.' },
      requestId: res.headers['x-request-id'],
    });
  };

  beforeAll(async () => {
    runtime = createTestDataSource('runtime');
    await runtime.initialize();
    distDir = await mkdtemp(path.join(tmpdir(), 'wms-spa-'));
    await mkdir(path.join(distDir, 'assets'));
    await writeFile(path.join(distDir, 'index.html'), '<!doctype html><title>WMS test shell</title>');
    await writeFile(path.join(distDir, 'assets', 'index-abc123.js'), 'console.log("app");');
    app = buildApp(runtime, { webDistDir: distDir });
  });
  afterAll(async () => {
    await runtime.destroy();
    await rm(distDir, { recursive: true, force: true });
  });

  it.each(['/', '/login', '/manager', '/worker/tasks/123'])('serves index.html for client route %s', async (route) => {
    const res = await request(app).get(route).set('Accept', 'text/html');
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/text\/html/);
    expect(res.headers['cache-control']).toBe('no-cache');
    expect(res.text).toContain('WMS test shell');
  });

  it('serves hashed assets with immutable caching', async () => {
    const res = await request(app).get('/assets/index-abc123.js');
    expect(res.status).toBe(200);
    expect(res.headers['cache-control']).toMatch(/immutable/);
  });

  it('answers unknown API routes with a JSON 404, never the SPA', async () => {
    expectJson404(await request(app).get('/api/v1/does-not-exist').set('Accept', 'text/html'));
    expectJson404(await request(app).get('/api/unknown'));
    expectJson404(await request(app).post('/api/v1/does-not-exist').set('Origin', ORIGIN).send({}));
  });

  it('answers missing files with a JSON 404 instead of index.html', async () => {
    expectJson404(await request(app).get('/assets/missing-file.js'));
    expectJson404(await request(app).get('/favicon.ico'));
  });

  it('serves no pages when no web build is configured', async () => {
    expectJson404(await request(buildApp(runtime, { webDistDir: null })).get('/manager'));
  });
});
