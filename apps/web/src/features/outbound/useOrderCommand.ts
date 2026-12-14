import type { Order } from '@wms/contracts';
import { usePendingCommand } from '@/lib/pending-command';
import { warehouseKey, warehousePath } from '../setup/data';

/** Its hold is a finding of the check, not a refusal to do it. */
export const REVALIDATE = 'Revalidate reservation';

const ANY_RESULT = { parse: (value: unknown) => value };

/**
 * Manager commands on one order's physical work, with the same persisted recovery as worker tasks:
 * the exact request survives a reload, and only one can be unresolved at a time.
 */
export function useOrderCommand(warehouseId: string, userId: string, order: Order) {
  const root = warehousePath(warehouseId);
  const command = usePendingCommand({
    userId,
    scope: `outbound:${warehouseId}:${order.id}`,
    operationsPath: `${root}/operations`,
    schema: ANY_RESULT,
    invalidate: warehouseKey(warehouseId),
  });
  return {
    ...command,
    /** Another action is unresolved: everything else on this order waits. */
    locked: command.pending !== null || command.busy,
    send: (path: string, body: unknown, label: string) => command.run({ method: 'POST', path: `${root}/orders/${order.id}${path}`, body }, label),
  };
}
export type OrderCommand = ReturnType<typeof useOrderCommand>;
