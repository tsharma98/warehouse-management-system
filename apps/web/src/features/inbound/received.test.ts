import type { InboundOrderDetail } from '@wms/contracts';
import { expect, it } from 'vitest';
import { receivedGoods } from './received';

const stock = (quantity: number, condition: string, locationType = 'RECEIVING', unexpected = false) => ({ quantity, condition, locationType, unexpected }) as InboundOrderDetail['stock'][number];

it('accounts for every received unit and keeps unexpected goods apart', () => {
  const goods = receivedGoods({ received: 40, stock: [stock(10, 'PENDING_QC'), stock(12, 'ACCEPTED'), stock(5, 'ACCEPTED', 'STORAGE'), stock(2, 'QC_HOLD'), stock(1, 'REJECTED'), stock(4, 'RESTRICTED', 'RECEIVING', true)] });
  expect(goods).toEqual({ waitingForQc: 10, toPutAway: 12, stored: 5, outOfUse: 3, left: 10, unexpected: 4 });
});

it('gives no split when more stock is recorded than received', () => {
  expect(receivedGoods({ received: 3, stock: [stock(5, 'ACCEPTED')] })).toBeNull();
});
