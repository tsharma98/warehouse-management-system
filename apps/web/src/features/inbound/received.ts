import type { InboundOrderDetail, InboundStock } from '@wms/contracts';

/** Per balance: picked for an order (true) or not (false). A balance that is missing is not known. */
export type PickedLookup = ReadonlyMap<string, boolean>;

/** Goods waiting for inspection cannot be picked, and accepted goods in storage are in storage either way. */
export const couldBePicked = (stock: Pick<InboundStock, 'condition' | 'locationType'>): boolean =>
  stock.condition !== 'PENDING_QC' && stock.condition !== 'QC_HOLD' && !(stock.condition === 'ACCEPTED' && stock.locationType === 'STORAGE');

/** True or false only when the stock record says so; null when that is not known. */
export const isPicked = (stock: Pick<InboundStock, 'balanceId' | 'condition' | 'locationType'>, picked: PickedLookup | undefined): boolean | null =>
  couldBePicked(stock) ? (picked?.get(stock.balanceId) ?? null) : false;

export type StockAction = 'qc' | 'putaway' | 'remove';

/** What a manager can direct next. Picked goods belong to their order; with the record unread, nothing is offered. */
export function actionsFor(stock: InboundStock, picked: PickedLookup | undefined): StockAction[] {
  if (stock.quantity - stock.claimed <= 0 || isPicked(stock, picked) !== false) return [];
  if (stock.condition === 'PENDING_QC' || stock.condition === 'QC_HOLD') return ['qc'];
  if (stock.condition === 'ACCEPTED' && stock.locationType !== 'STORAGE') return ['putaway'];
  if (stock.condition === 'REJECTED' || stock.condition === 'RESTRICTED') return ['remove'];
  return [];
}

export interface ReceivedGoods {
  waitingForQc: number;
  toPutAway: number;
  stored: number;
  picked: number;
  /** Outside storage, and the record that tells "to put away" from "picked" could not be read. */
  unknown: number;
  outOfUse: number;
  /** Dispatched, lost or removed since: no longer in this delivery's stock list. */
  left: number;
  /** Reported on top of what was expected; not part of "received". */
  unexpected: number;
}

/** Where the received units of one delivery are now. Null when the recorded stock exceeds the receipts. */
export function receivedGoods(detail: Pick<InboundOrderDetail, 'received' | 'stock'>, lookup: PickedLookup | undefined): ReceivedGoods | null {
  const goods: ReceivedGoods = { waitingForQc: 0, toPutAway: 0, stored: 0, picked: 0, unknown: 0, outOfUse: 0, left: 0, unexpected: 0 };
  let here = 0;
  for (const stock of detail.stock) {
    if (stock.unexpected) {
      goods.unexpected += stock.quantity;
      continue;
    }
    here += stock.quantity;
    goods[stateOf(stock, lookup)] += stock.quantity;
  }
  goods.left = detail.received - here;
  return goods.left < 0 ? null : goods;
}

function stateOf(stock: InboundStock, lookup: PickedLookup | undefined): 'waitingForQc' | 'toPutAway' | 'stored' | 'picked' | 'unknown' | 'outOfUse' {
  if (stock.condition === 'PENDING_QC') return 'waitingForQc';
  const picked = isPicked(stock, lookup);
  if (picked) return 'picked';
  if (stock.condition !== 'ACCEPTED') return 'outOfUse';
  if (picked === null) return 'unknown';
  return stock.locationType === 'STORAGE' ? 'stored' : 'toPutAway';
}
