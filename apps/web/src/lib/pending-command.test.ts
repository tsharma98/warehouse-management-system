import { describe, expect, it } from 'vitest';
import { ApiError } from './api';
import { isOutcomeUnknown, PendingCommandStore, provesNotRecorded, type KeyValueStorage } from './pending-command';

class MemoryStorage implements KeyValueStorage {
  readonly items = new Map<string, string>();
  getItem(key: string) {
    return this.items.get(key) ?? null;
  }
  setItem(key: string, value: string) {
    this.items.set(key, value);
  }
  removeItem(key: string) {
    this.items.delete(key);
  }
}

const confirm = (quantity: number) => ({
  method: 'POST' as const,
  path: '/api/v1/warehouses/w/tasks/t/confirm',
  body: { type: 'RECEIPT', quantity, locationScan: 'RCV-1', skuScan: 'MILK', batchCode: 'B1', expiryDate: '2027-01-10' },
});

describe('PendingCommandStore', () => {
  const sequence = () => {
    let n = 0;
    return () => `key-${++n}`;
  };
  const clock = () => new Date('2026-12-15T06:00:00.000Z');

  it('persists the key and the exact request, and a new store (a reload) finds them', () => {
    const storage = new MemoryStorage();
    const first = new PendingCommandStore(storage, sequence(), clock);
    const pending = first.begin('u1', 'task-1', confirm(40), 'Confirm receipt of 40');
    expect(pending).toEqual({ key: 'key-1', request: confirm(40), label: 'Confirm receipt of 40', createdAt: '2026-12-15T06:00:00.000Z' });

    const afterReload = new PendingCommandStore(storage, sequence(), clock);
    expect(afterReload.get('u1', 'task-1')).toEqual(pending);
    // The identical request reuses the key: a retry can be applied at most once by the server.
    expect(afterReload.begin('u1', 'task-1', confirm(40), 'again').key).toBe('key-1');
  });

  it('refuses a different action on the same task while one is pending, and scopes by user and task', () => {
    const store = new PendingCommandStore(new MemoryStorage(), sequence(), clock);
    store.begin('u1', 'task-1', confirm(40), 'first');
    expect(() => store.begin('u1', 'task-1', confirm(41), 'changed')).toThrow(/still pending/);
    expect(store.get('u2', 'task-1')).toBeNull();
    expect(store.begin('u1', 'task-2', confirm(41), 'other task').key).toBe('key-2');
    store.clear('u1', 'task-1', 'key-1');
    expect(store.get('u1', 'task-1')).toBeNull();
    expect(store.begin('u1', 'task-1', confirm(41), 'new change').key).toBe('key-3');
  });

  it('settling an old command keeps a newer one that another tab saved', () => {
    const storage = new MemoryStorage();
    const ids = sequence();
    const [first, second] = [new PendingCommandStore(storage, ids, clock), new PendingCommandStore(storage, ids, clock)];
    const old = first.begin('u1', 'custody:w', confirm(5), 'old');
    second.clear('u1', 'custody:w', old.key);
    const newer = second.begin('u1', 'custody:w', confirm(7), 'newer');
    first.clear('u1', 'custody:w', old.key);
    expect(first.get('u1', 'custody:w')).toEqual(newer);
  });

  it('ignores unreadable records', () => {
    const storage = new MemoryStorage();
    storage.setItem('wms.pending-command:u1:task-1', '{not json');
    storage.setItem('wms.pending-command:u1:task-2', JSON.stringify({ nope: true }));
    const store = new PendingCommandStore(storage, sequence(), clock);
    expect(store.get('u1', 'task-1')).toBeNull();
    expect(store.get('u1', 'task-2')).toBeNull();
  });
});

describe('isOutcomeUnknown', () => {
  it('treats lost responses and server or gateway errors as unknown, definite rejections as known', () => {
    expect(isOutcomeUnknown(new ApiError(0, 'NETWORK_ERROR', 'offline'))).toBe(true);
    expect(isOutcomeUnknown(new ApiError(502, 'UNEXPECTED_RESPONSE', 'bad gateway'))).toBe(true);
    expect(isOutcomeUnknown(new ApiError(500, 'INTERNAL_ERROR', 'oops'))).toBe(true);
    expect(isOutcomeUnknown(new TypeError('parse failed'))).toBe(true);
    expect(isOutcomeUnknown(new ApiError(409, 'IDENTITY_MISMATCH', 'wrong scan'))).toBe(false);
    expect(isOutcomeUnknown(new ApiError(403, 'FORBIDDEN', 'not yours'))).toBe(false);
  });
});

describe('provesNotRecorded', () => {
  it('only a business refusal made after the key lookup settles a lost command', () => {
    expect(provesNotRecorded(new ApiError(409, 'INVALID_TRANSITION', 'already completed'))).toBe(true);
    for (const [status, code] of [[401, 'UNAUTHENTICATED'], [403, 'FORBIDDEN'], [403, 'ORIGIN_REJECTED'], [404, 'NOT_FOUND'], [400, 'VALIDATION_FAILED'], [409, 'IDEMPOTENCY_CONFLICT'], [409, 'UNEXPECTED_RESPONSE'], [503, 'SERVICE_UNAVAILABLE'], [0, 'NETWORK_ERROR']] as const) {
      expect(provesNotRecorded(new ApiError(status, code, 'refused')), code).toBe(false);
    }
    expect(provesNotRecorded(new TypeError('parse failed'))).toBe(false);
  });
});
