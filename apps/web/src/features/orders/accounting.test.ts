import type { Movement, Order } from '@wms/contracts';
import { describe, expect, it } from 'vitest';
import { accountForPicked, orderCover } from './accounting';
import type { OutboundDetail } from './data';

const order = { commitments: [{ id: 'c1' }, { id: 'c2' }] } as Order;
const outbound = (custody: number[]) => ({ tasks: [{ id: 'pick' }, { id: 'recover' }], custody: custody.map((quantity) => ({ quantity })) }) as unknown as OutboundDetail;
const move = (type: Movement['type'], quantity: number, taskId: string | null, commitmentId: string | null = null) => ({ id: `${type}${taskId}${commitmentId}`, type, quantity, taskId, source: { commitmentId } }) as Movement;

describe('picked goods of a cancelled order', () => {
  it('adds up returned, lost and remaining units, and ignores other orders', () => {
    const movements = [move('PICK', 12, 'pick'), move('PICK', 99, 'foreign'), move('RECOVERY', 6, 'recover'), move('RECOVERY', 5, 'foreign'), move('ADJUSTMENT_LOSS', 2, null, 'c2'), move('ADJUSTMENT_LOSS', 7, null, 'foreign'), move('ADJUSTMENT_LOSS', 3, null, null)];
    expect(accountForPicked(order, outbound([2, 2]), movements)).toEqual({ picked: 12, returned: 6, lost: 2, withOrder: 4 });
  });

  it('refuses an account that does not add up', () => {
    expect(accountForPicked(order, outbound([2]), [move('PICK', 12, 'pick'), move('RECOVERY', 6, 'recover')])).toBeNull();
  });
});

describe('units of an order', () => {
  const line = (quantity: number, storage: number, custody: number, dispatched = 0) => ({ quantity, storage, custody, dispatched }) as Order['lines'][number];
  it('splits the ordered units and names those without stock', () => {
    expect(orderCover({ lines: [line(20, 6, 14), line(5, 0, 0)] })).toEqual({ ordered: 25, dispatched: 0, picked: 14, reserved: 6, uncovered: 5 });
  });
  it('shows no split when the parts exceed the order', () => {
    expect(orderCover({ lines: [line(5, 4, 4)] })).toBeNull();
  });
});
