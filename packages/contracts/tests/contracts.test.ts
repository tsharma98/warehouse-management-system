import { describe, expect, it } from 'vitest';
import {
  commandResponseSchema,
  errorEnvelopeSchema,
  isoDateSchema,
  loginRequestSchema,
  meResponseSchema,
} from '../src/index.js';

describe('isoDateSchema', () => {
  it('accepts real calendar dates including leap days', () => {
    expect(isoDateSchema.parse('2026-12-16')).toBe('2026-12-16');
    expect(isoDateSchema.parse('2028-02-29')).toBe('2028-02-29');
  });

  it.each(['2026-02-29', '2026-13-01', '2026-12-32', '2026-1-01', '2026-12-16T00:00:00Z', '16/12/2026'])(
    'rejects %s',
    (value) => {
      expect(isoDateSchema.safeParse(value).success).toBe(false);
    },
  );
});

describe('loginRequestSchema', () => {
  it('normalizes usernames to trimmed lower case', () => {
    expect(loginRequestSchema.parse({ username: '  Manager ', password: 'x' })).toEqual({
      username: 'manager',
      password: 'x',
    });
  });

  it('rejects unknown keys, empty values and oversized passwords', () => {
    expect(loginRequestSchema.safeParse({ username: 'a', password: 'b', role: 'MANAGER' }).success).toBe(false);
    expect(loginRequestSchema.safeParse({ username: ' ', password: 'b' }).success).toBe(false);
    expect(loginRequestSchema.safeParse({ username: 'a', password: '' }).success).toBe(false);
    expect(loginRequestSchema.safeParse({ username: 'a', password: 'x'.repeat(1025) }).success).toBe(false);
  });
});

describe('response contracts', () => {
  it('parses the error envelope', () => {
    const envelope = { error: { code: 'NOT_FOUND', message: 'Not found.' }, requestId: 'r-1' };
    expect(errorEnvelopeSchema.parse(envelope)).toEqual(envelope);
    expect(errorEnvelopeSchema.safeParse({ error: { code: 'TEAPOT', message: '' }, requestId: 'r' }).success).toBe(false);
  });

  it('rejects memberships with unknown roles', () => {
    const me = {
      user: { id: '7a0c6c55-8a9e-4c1e-9d9f-0a4c1f1b2c3d', username: 'u', displayName: 'U' },
      memberships: [
        { warehouseId: '7a0c6c55-8a9e-4c1e-9d9f-0a4c1f1b2c3e', warehouseCode: 'W', warehouseName: 'W', role: 'ADMIN' },
      ],
    };
    expect(meResponseSchema.safeParse(me).success).toBe(false);
  });
});

describe('command response contract', () => {
  const response = {
    operationId: '7a0c6c55-8a9e-4c1e-9d9f-0a4c1f1b2c3d',
    idempotencyKey: '7a0c6c55-8a9e-4c1e-9d9f-0a4c1f1b2c3e',
    command: 'task.start',
    target: '7a0c6c55-8a9e-4c1e-9d9f-0a4c1f1b2c3f',
    outcome: 'HELD',
    reason: null,
    recordedAt: '2026-12-15T19:00:00.000Z',
    replayed: true,
    result: { held: true },
  };

  it('parses a stored command result, including a committed hold', () => {
    expect(commandResponseSchema.parse(response)).toEqual(response);
  });

  it('rejects unknown outcomes, missing results and non-ISO timestamps', () => {
    expect(commandResponseSchema.safeParse({ ...response, outcome: 'FAILED' }).success).toBe(false);
    expect(commandResponseSchema.safeParse({ ...response, recordedAt: '15/12/2026' }).success).toBe(false);
    const withoutResult: Partial<typeof response> = { ...response };
    delete withoutResult.result;
    expect(commandResponseSchema.safeParse(withoutResult).success).toBe(false);
  });

  it('includes the idempotency conflict error code', () => {
    const envelope = { error: { code: 'IDEMPOTENCY_CONFLICT', message: 'Key reused.' }, requestId: 'r-1' };
    expect(errorEnvelopeSchema.parse(envelope)).toEqual(envelope);
  });
});
