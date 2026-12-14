import { IDEMPOTENCY_KEY_HEADER } from '@wms/contracts';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CommandKeys, sendCommand } from './command';

describe('CommandKeys', () => {
  const sequence = () => {
    let n = 0;
    return () => `key-${++n}`;
  };

  it('reuses the key while the same request is retried and issues a new one when it changes', () => {
    const keys = new CommandKeys(sequence());
    const request = { method: 'POST' as const, path: '/zones', body: { code: 'A', name: 'A' } };
    expect(keys.keyFor(request)).toBe('key-1');
    expect(keys.keyFor({ ...request, body: { code: 'A', name: 'A' } })).toBe('key-1');
    expect(keys.keyFor({ ...request, body: { code: 'A', name: 'B' } })).toBe('key-2');
    expect(keys.keyFor({ ...request, method: 'PUT' })).toBe('key-3');
  });

  it('starts a new change after a success', () => {
    const keys = new CommandKeys(sequence());
    const request = { method: 'PUT' as const, path: '/zones/1', body: { name: 'A', expectedVersion: 1 } };
    expect(keys.keyFor(request)).toBe('key-1');
    keys.settle();
    expect(keys.keyFor(request)).toBe('key-2');
  });
});

describe('sendCommand', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('sends the Idempotency-Key and returns the command result parsed with its own contract', async () => {
    const response = {
      operationId: '7a0c6c55-8a9e-4c1e-9d9f-0a4c1f1b2c3d',
      idempotencyKey: '2b0c6c55-8a9e-4c1e-9d9f-0a4c1f1b2c3d',
      command: 'zone.create',
      target: 'zones',
      outcome: 'APPLIED',
      reason: null,
      recordedAt: '2026-12-15T06:00:00.000Z',
      replayed: false,
      result: { id: 'z1', version: 1 },
    };
    const fetchMock = vi.fn(() =>
      Promise.resolve(new Response(JSON.stringify(response), { status: 201, headers: { 'Content-Type': 'application/json' } })),
    );
    vi.stubGlobal('fetch', fetchMock);
    const result = await sendCommand(
      { method: 'POST', path: '/api/v1/warehouses/w/zones', body: { code: 'A' } },
      response.idempotencyKey,
      { parse: (value: unknown) => value as { id: string; version: number } },
    );
    expect(result).toEqual({ id: 'z1', version: 1 });
    expect(fetchMock).toHaveBeenCalledWith('/api/v1/warehouses/w/zones', {
      method: 'POST',
      credentials: 'same-origin',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        [IDEMPOTENCY_KEY_HEADER]: response.idempotencyKey,
      },
      body: '{"code":"A"}',
    });
  });
});
