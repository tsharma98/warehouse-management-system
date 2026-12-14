import { describe, expect, it } from 'vitest';
import type { Order } from '@wms/contracts';
import { orderUnits, reachedStep } from './data';

const line = (values: Partial<Order['lines'][number]>): Order['lines'][number] => ({ id: 'l', skuId: 's', skuCode: 'MILK', quantity: 10, storage: 0, custody: 0, deficit: 0, dispatched: 0, invalidBacking: 0, ...values });

describe('reachedStep', () => {
  it('follows lifecycle, custody and package status', () => {
    expect(reachedStep({ lifecycle: 'OPEN', lines: [line({})] }, null)).toBe('Ordered');
    expect(reachedStep({ lifecycle: 'RESERVED', lines: [line({ storage: 10 })] }, null)).toBe('Reserved');
    expect(reachedStep({ lifecycle: 'RELEASED', lines: [line({ storage: 4, custody: 6 })] }, 'REPACK_REQUIRED')).toBe('Released');
    expect(reachedStep({ lifecycle: 'RELEASED', lines: [line({ custody: 10 })] }, 'REPACK_REQUIRED')).toBe('Picked');
    expect(reachedStep({ lifecycle: 'RELEASED', lines: [line({ custody: 10 })] }, 'PACKED')).toBe('Packed');
    expect(reachedStep({ lifecycle: 'RELEASED', lines: [line({ custody: 10 })] }, 'STAGED')).toBe('Staged');
    expect(reachedStep({ lifecycle: 'DISPATCHED', lines: [line({ dispatched: 10 })] }, 'DISPATCHED')).toBe('Dispatched');
  });

  it('claims no forward progress for a cancellation', () => {
    expect(reachedStep({ lifecycle: 'CANCELLING', lines: [line({ custody: 10 })] }, 'PACKED')).toBeNull();
    expect(reachedStep({ lifecycle: 'CANCELLED', lines: [line({})] }, 'VOID')).toBeNull();
  });
});

describe('orderUnits', () => {
  it('adds up every line, including repeated SKUs', () => {
    expect(orderUnits({ lines: [line({ quantity: 50, storage: 40, deficit: 10 }), line({ quantity: 30, storage: 30 })] })).toEqual({ ordered: 80, reserved: 70, picked: 0, dispatched: 0, deficit: 10 });
  });
});
