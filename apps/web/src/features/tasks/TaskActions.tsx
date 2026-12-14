import { Link } from 'react-router';
import { assignTaskSchema, reasonSchema, taskSchema, type Task } from '@wms/contracts';
import { useState, type FormEvent } from 'react';
import { ErrorMessage } from '@/components/page';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { useCommand } from '@/lib/command';
import { warehouseKey, warehousePath } from '../setup/data';
import { useAssignees } from './data';

/**
 * Manager controls of one task: assign or reassign before start, cancel unstarted work (releasing
 * its claims), close short the remainder of an inbound task waiting in EXCEPTION. Receipt tasks end
 * with their expectation; picks end by replacing their order's backing or cancelling the order.
 */
export function TaskActions({ warehouseId, task }: { warehouseId: string; task: Task }) {
  const [mode, setMode] = useState<'cancel' | 'close-short' | null>(null);
  if (task.status === 'OPEN') {
    return (
      <div className="flex flex-wrap items-center gap-2">
        <AssignControl warehouseId={warehouseId} task={task} />
        {task.type !== 'RECEIPT' && task.type !== 'PICK' ? (
          mode === 'cancel' ? (
            <ReasonForm warehouseId={warehouseId} task={task} action="cancel" label="Cancel task" onDone={() => setMode(null)} />
          ) : (
            <Button type="button" size="sm" variant="ghost" onClick={() => setMode('cancel')}>
              Cancel…
            </Button>
          )
        ) : null}
      </div>
    );
  }
  if (task.status === 'EXCEPTION' && task.outbound) return <Link className="underline" to={`/manager/orders?order=${task.outbound.orderId}`}>Verify outbound remainder and recovery</Link>;
  if (task.status === 'EXCEPTION') {
    return mode === 'close-short' ? (
      <ReasonForm warehouseId={warehouseId} task={task} action="close-short" label={`Close ${task.remaining} short`} onDone={() => setMode(null)} />
    ) : (
      <Button type="button" size="sm" variant="outline" onClick={() => setMode('close-short')}>
        Close short…
      </Button>
    );
  }
  return null;
}

function AssignControl({ warehouseId, task }: { warehouseId: string; task: Task }) {
  const assignees = useAssignees(warehouseId);
  const assign = useCommand(taskSchema, warehouseKey(warehouseId));
  return (
    <div className="flex items-center gap-2">
      <Select
        aria-label={`Assignee of ${task.type} task ${task.sku?.code ?? ''}`}
        className="h-9 w-44"
        value={task.assignee?.userId ?? ''}
        disabled={assign.isPending}
        onChange={(e) => {
          const body = assignTaskSchema.parse({ assigneeUserId: e.target.value || null });
          assign.mutate({ method: 'POST', path: `${warehousePath(warehouseId)}/tasks/${task.id}/assign`, body });
        }}
      >
        <option value="">Unassigned</option>
        {assignees.data?.items.map((person) => (
          <option key={person.userId} value={person.userId}>
            {person.displayName}
            {person.role === 'MANAGER' ? ' (manager)' : ''}
          </option>
        ))}
      </Select>
      {assign.isError ? <ErrorMessage error={assign.error} /> : null}
    </div>
  );
}

function ReasonForm({ warehouseId, task, action, label, onDone }: { warehouseId: string; task: Task; action: 'cancel' | 'close-short'; label: string; onDone: () => void }) {
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const command = useCommand(taskSchema, warehouseKey(warehouseId));
  function submit(event: FormEvent) {
    event.preventDefault();
    const parsed = reasonSchema.safeParse(reason);
    if (!parsed.success) return setError('Enter a reason.');
    setError(null);
    command.mutate({ method: 'POST', path: `${warehousePath(warehouseId)}/tasks/${task.id}/${action}`, body: { reason: parsed.data } }, { onSuccess: onDone });
  }
  return (
    <form onSubmit={submit} className="flex flex-wrap items-center gap-2">
      <Input aria-label="Reason" placeholder="Reason" className="h-9 w-56" value={reason} onChange={(e) => setReason(e.target.value)} />
      <Button type="submit" size="sm" disabled={command.isPending}>
        {label}
      </Button>
      <Button type="button" size="sm" variant="ghost" onClick={onDone}>
        Back
      </Button>
      {error ? <span className="text-xs text-destructive">{error}</span> : null}
      {command.isError ? <ErrorMessage error={command.error} /> : null}
    </form>
  );
}
