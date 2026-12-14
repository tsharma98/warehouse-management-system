import { assignTaskSchema, reasonSchema, taskSchema, type Task } from '@wms/contracts';
import { useState } from 'react';
import { Link } from 'react-router';
import { clearSettled, CommandDialog } from '@/components/command-dialog';
import { Field } from '@/components/field';
import { ErrorMessage, Person, textLink } from '@/components/page';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useCommand } from '@/lib/command';
import { warehouseKey, warehousePath } from '../setup/data';
import { AssigneeSelect } from './AssigneeSelect';
import { TASK_TYPE_LABELS } from './data';

/**
 * Manager controls of one task: assign or reassign before start, cancel unstarted work (releasing
 * its claims), close short the remainder of an inbound task waiting in EXCEPTION. Receipt tasks end
 * with their expectation; picks end by replacing their order's backing or cancelling the order.
 */
export function TaskActions({ warehouseId, task }: { warehouseId: string; task: Task }) {
  const [mode, setMode] = useState<'cancel' | 'close-short' | null>(null);
  const assign = useCommand(taskSchema, warehouseKey(warehouseId));
  // Outside the dialog, so reopening it after a lost answer reuses the same request key.
  const end = useCommand(taskSchema, warehouseKey(warehouseId));
  const open = (next: 'cancel' | 'close-short') => {
    clearSettled(end);
    setMode(next);
  };
  const subject = `${TASK_TYPE_LABELS[task.type]}${task.sku ? ` ${task.sku.code}` : ''}`;
  const canCancel = task.status === 'OPEN' && task.type !== 'RECEIPT' && task.type !== 'PICK';
  const canCloseShort = task.status === 'EXCEPTION' && !task.outbound;

  return (
    <div className="flex flex-wrap items-center gap-2">
      {task.status === 'OPEN' ? (
        <AssigneeSelect
          aria-label={`Assignee of ${task.type} task ${task.sku?.code ?? ''}`}
          className="h-9 w-44 sm:h-8"
          warehouseId={warehouseId}
          value={task.assignee?.userId ?? ''}
          disabled={assign.isPending}
          onValueChange={(userId) => assign.mutate({ method: 'POST', path: `${warehousePath(warehouseId)}/tasks/${task.id}/assign`, body: assignTaskSchema.parse({ assigneeUserId: userId || null }) })}
        />
      ) : (
        <Person name={task.assignee?.displayName} />
      )}
      {canCancel ? (
        <Button type="button" size="sm" variant="ghost" onClick={() => open('cancel')}>
          Cancel…
        </Button>
      ) : null}
      {canCloseShort ? (
        <Button type="button" size="sm" variant="outline" onClick={() => open('close-short')}>
          Close short…
        </Button>
      ) : null}
      {task.status === 'EXCEPTION' && task.outbound ? (
        <Link className={textLink} to={`/manager/orders/${task.outbound.orderId}`}>
          Verify on the order
        </Link>
      ) : null}
      {assign.isError ? <ErrorMessage error={assign.error} /> : null}
      {mode ? (
        <EndTaskDialog
          title={mode === 'cancel' ? `Cancel this task: ${subject}?` : `Close the remainder of ${subject} short?`}
          description={
            mode === 'cancel'
              ? `${task.planned === 1 ? '1 planned unit is' : `${task.planned} planned units are`} released. No stock moves.`
              : `${task.confirmed} of ${task.planned} units stay recorded. The remaining ${task.remaining} will not be done and their claim is released.`
          }
          submitLabel={mode === 'cancel' ? 'Cancel task' : `Close ${task.remaining} short`}
          command={end}
          onSubmit={(reason) => end.mutate({ method: 'POST', path: `${warehousePath(warehouseId)}/tasks/${task.id}/${mode}`, body: { reason } }, { onSuccess: () => setMode(null) })}
          onClose={() => setMode(null)}
        />
      ) : null}
    </div>
  );
}

function EndTaskDialog({ title, description, submitLabel, command, onSubmit, onClose }: { title: string; description: string; submitLabel: string; command: ReturnType<typeof useCommand<Task>>; onSubmit: (reason: string) => void; onClose: () => void }) {
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string>();
  return (
    <CommandDialog
      placement="center"
      danger
      title={title}
      description={description}
      submitLabel={submitLabel}
      command={command}
      onClose={onClose}
      onSubmit={() => {
        const parsed = reasonSchema.safeParse(reason);
        if (!parsed.success) return setError('Enter a reason.');
        setError(undefined);
        onSubmit(parsed.data);
      }}
    >
      <Field id="end-task-reason" label="Reason" error={error}>
        <Input id="end-task-reason" value={reason} onChange={(event) => setReason(event.target.value)} />
      </Field>
    </CommandDialog>
  );
}
