import type { InboundOrderDetail } from '@wms/contracts';
import { expect, it } from 'vitest';
import { actionsFor, receivedGoods } from './received';

type Stock = InboundOrderDetail['stock'][number];
const stock = (balanceId: string, quantity: number, condition: string, locationType = 'RECEIVING', unexpected = false) => ({ balanceId, quantity, claimed: 0, condition, locationType, unexpected }) as Stock;

it('accounts for every received unit and keeps unexpected goods apart', () => {
  const rows = [stock('a', 10, 'PENDING_QC'), stock('b', 12, 'ACCEPTED'), stock('c', 5, 'ACCEPTED', 'STORAGE'), stock('d', 2, 'QC_HOLD'), stock('e', 1, 'REJECTED'), stock('f', 4, 'RESTRICTED', 'RECEIVING', true), stock('g', 6, 'ACCEPTED', 'PACKING')];
  const picked = new Map([['b', false], ['e', false], ['f', false], ['g', true]]);
  expect(receivedGoods({ received: 46, stock: rows }, picked)).toEqual({ waitingForQc: 10, toPutAway: 12, stored: 5, picked: 6, unknown: 0, outOfUse: 3, left: 10, unexpected: 4 });
});

it('calls goods outside storage "not known" when the stock record was not read, never "to put away"', () => {
  const detail = { received: 12, stock: [stock('b', 12, 'ACCEPTED', 'PACKING')] };
  expect(receivedGoods(detail, undefined)).toMatchObject({ toPutAway: 0, picked: 0, unknown: 12 });
  expect(receivedGoods(detail, new Map())).toMatchObject({ toPutAway: 0, picked: 0, unknown: 12 });
});

it('gives no split when more stock is recorded than received', () => {
  expect(receivedGoods({ received: 3, stock: [stock('b', 5, 'ACCEPTED')] }, undefined)).toBeNull();
});

it('offers putaway and removal only for goods that are known not to be picked', () => {
  const dock = stock('b', 5, 'ACCEPTED');
  const packed = stock('b', 5, 'ACCEPTED', 'PACKING');
  const rejected = stock('b', 5, 'REJECTED', 'PACKING');
  const free = new Map([['b', false]]);
  const taken = new Map([['b', true]]);
  expect([dock, packed, rejected].map((row) => actionsFor(row, free))).toEqual([['putaway'], ['putaway'], ['remove']]);
  expect([dock, packed, rejected].map((row) => actionsFor(row, taken))).toEqual([[], [], []]);
  expect([dock, packed, rejected].map((row) => actionsFor(row, undefined))).toEqual([[], [], []]);
  // Not inspected yet, so it cannot be picked: no need to wait for the record.
  expect(actionsFor(stock('b', 5, 'PENDING_QC'), undefined)).toEqual(['qc']);
  expect(actionsFor({ ...dock, claimed: 5 }, free)).toEqual([]);
});
