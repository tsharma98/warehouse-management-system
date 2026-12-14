import type { Movement, Order } from '@wms/contracts';
import type { OutboundDetail } from './data';

export interface PickedGoods {
  picked: number;
  returned: number;
  lost: number;
  withOrder: number;
}

/**
 * Where the picked goods of a cancelled order went. No endpoint reports this, so it is derived
 * from the stock movements of the order's own tasks and commitments. Null when the parts do not
 * add up to what was picked: then something else happened (for example a departure), and only the
 * order's history can explain it.
 */
export function accountForPicked(order: Pick<Order, 'commitments'>, outbound: Pick<OutboundDetail, 'tasks' | 'custody'>, movements: Pick<Movement, 'id' | 'type' | 'quantity' | 'taskId' | 'source'>[]): PickedGoods | null {
  const taskIds = new Set(outbound.tasks.map((task) => task.id));
  const commitmentIds = new Set(order.commitments.map((commitment) => commitment.id));
  const sum = (belongs: (movement: (typeof movements)[number]) => boolean) => movements.filter(belongs).reduce((total, movement) => total + movement.quantity, 0);
  const ofTask = (type: Movement['type']) => sum((movement) => movement.type === type && movement.taskId !== null && taskIds.has(movement.taskId));
  const goods = {
    picked: ofTask('PICK'),
    returned: ofTask('RECOVERY'),
    lost: sum((movement) => movement.type === 'ADJUSTMENT_LOSS' && movement.source?.commitmentId != null && commitmentIds.has(movement.source.commitmentId)),
    withOrder: outbound.custody.reduce((total, row) => total + row.quantity, 0),
  };
  return goods.picked === goods.returned + goods.lost + goods.withOrder ? goods : null;
}

export interface OrderCover {
  ordered: number;
  dispatched: number;
  picked: number;
  reserved: number;
  /** Ordered units with no stock behind them now. */
  uncovered: number;
}

/** Ordered units by where they stand. Null when the recorded parts exceed the order. */
export function orderCover(order: Pick<Order, 'lines'>): OrderCover | null {
  const sum = (pick: (line: Order['lines'][number]) => number) => order.lines.reduce((total, line) => total + pick(line), 0);
  const ordered = sum((line) => line.quantity);
  const dispatched = sum((line) => line.dispatched);
  const picked = sum((line) => line.custody);
  const reserved = sum((line) => line.storage);
  const uncovered = ordered - dispatched - picked - reserved;
  return uncovered < 0 ? null : { ordered, dispatched, picked, reserved, uncovered };
}
