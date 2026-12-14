import { useState } from 'react';
import type { CommandRequest } from '@/lib/command';
import { usePendingCommand } from '@/lib/pending-command';
import { warehouseKey, warehousePath } from '../setup/data';

const ANY_RESULT = { parse: (value: unknown) => value };

/**
 * Manager commands on goods in inbound custody (unexpected goods, removal, identification and the
 * work created for them), with the same persisted recovery as worker tasks. One slot per manager
 * and warehouse, not per page: the same goods can be removed from an expectation and from the
 * exception list, so an unresolved command has to block the next one on both (D-024).
 */
export function useCustodyCommand(warehouseId: string, userId: string) {
  const root = warehousePath(warehouseId);
  const command = usePendingCommand({
    userId,
    scope: `custody:${warehouseId}`,
    operationsPath: `${root}/operations`,
    schema: ANY_RESULT,
    invalidate: warehouseKey(warehouseId),
  });
  /** Where a refusal belongs: in the drawer that sent the command, or on the page after a retry there. */
  const [recovering, setRecovering] = useState(false);
  const rejected = command.pending === null && command.error !== null;
  /** Resolves to true once the server recorded the command. */
  const run = async (request: CommandRequest, label: string): Promise<boolean> => {
    setRecovering(false);
    return (await command.run(request, label)) !== null;
  };
  return {
    ...command,
    /** A command is being sent or unresolved: nothing else on inbound custody may be submitted. */
    locked: command.pending !== null,
    /** No answer was received. The drawer closes and the page offers the exact retry instead. */
    unresolved: command.pending !== null && !command.busy,
    recoveryError: rejected && recovering ? command.error : null,
    dialog: { isPending: command.busy, isError: rejected && !recovering, error: command.error, reset: command.dismissError },
    run,
    send: (path: string, body: unknown, label: string) => run({ method: 'POST', path: `${root}${path}`, body }, label),
    retry: () => {
      setRecovering(true);
      return command.retry();
    },
  };
}
export type CustodyCommand = ReturnType<typeof useCustodyCommand>;
