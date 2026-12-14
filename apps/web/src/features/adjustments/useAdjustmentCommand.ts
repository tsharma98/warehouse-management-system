import { adjustmentSchema } from '@wms/contracts';
import { warehouseKey, warehousePath } from '@/features/setup/data';
import { usePendingCommand } from '@/lib/pending-command';

/**
 * A verified gain or loss, with the same persisted recovery as worker tasks. A gain carries no
 * version that would refuse a repetition, so an unresolved adjustment has to block the next one in
 * every tab (D-024).
 */
export function useAdjustmentCommand(warehouseId: string, userId: string) {
  const command = usePendingCommand({
    userId,
    scope: `adjustments:${warehouseId}`,
    operationsPath: `${warehousePath(warehouseId)}/operations`,
    schema: adjustmentSchema,
    invalidate: warehouseKey(warehouseId),
  });
  const rejected = command.pending === null && command.error !== null;
  return {
    ...command,
    rejected,
    /** No answer was received: only the exact retry may be sent. */
    unresolved: command.pending !== null && !command.busy,
    dialog: { isPending: command.busy, isError: rejected, error: command.error, reset: command.dismissError },
  };
}
export type AdjustmentCommand = ReturnType<typeof useAdjustmentCommand>;
