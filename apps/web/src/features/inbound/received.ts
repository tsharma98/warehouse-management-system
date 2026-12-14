import type { InboundOrderDetail } from '@wms/contracts';

export interface ReceivedGoods {
  waitingForQc: number;
  toPutAway: number;
  stored: number;
  outOfUse: number;
  /** Picked, dispatched, lost or removed since: no longer in this delivery's stock list. */
  left: number;
  /** Reported on top of what was expected; not part of "received". */
  unexpected: number;
}

/** Where the received units of one delivery are now. Null when the recorded stock exceeds the receipts. */
export function receivedGoods(detail: Pick<InboundOrderDetail, 'received' | 'stock'>): ReceivedGoods | null {
  const expected = detail.stock.filter((stock) => !stock.unexpected);
  const sum = (stocks: typeof detail.stock) => stocks.reduce((total, stock) => total + stock.quantity, 0);
  const accepted = expected.filter((stock) => stock.condition === 'ACCEPTED');
  const waiting = expected.filter((stock) => stock.condition === 'PENDING_QC');
  const left = detail.received - sum(expected);
  if (left < 0) return null;
  return {
    waitingForQc: sum(waiting),
    toPutAway: sum(accepted.filter((stock) => stock.locationType !== 'STORAGE')),
    stored: sum(accepted.filter((stock) => stock.locationType === 'STORAGE')),
    outOfUse: sum(expected) - sum(accepted) - sum(waiting),
    left,
    unexpected: sum(detail.stock.filter((stock) => stock.unexpected)),
  };
}
