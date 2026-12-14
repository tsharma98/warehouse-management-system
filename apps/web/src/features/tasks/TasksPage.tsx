import { taskStatusSchema, taskTypeSchema, type TaskStatus, type TaskType } from '@wms/contracts';
import { useState } from 'react';
import { Link } from 'react-router';
import { Badge, ErrorMessage, Loading, PageHeader, Pager } from '@/components/page';
import { Select } from '@/components/ui/select';
import { EmptyRow, NumTD, Table, TBody, TD, TH, THead, TR } from '@/components/ui/table';
import { TASK_STATUS_LABELS, TASK_TYPE_LABELS, taskRoute, taskStatusTone, useAssignees, useTasks } from './data';
import { TaskActions } from './TaskActions';

const PAGE = 50;

/** Manager overview of tasks: filter, assign, cancel unstarted work and close short reported work. */
export function TasksPage({ warehouseId }: { warehouseId: string }) {
  const [status, setStatus] = useState<TaskStatus | 'ACTIVE' | ''>('ACTIVE');
  const [type, setType] = useState<TaskType | ''>('');
  const [assigneeUserId, setAssignee] = useState('');
  const [offset, setOffset] = useState(0);
  const assignees = useAssignees(warehouseId);
  const tasks = useTasks(warehouseId, {
    status: status || undefined,
    type: type || undefined,
    assigneeUserId: assigneeUserId || undefined,
    limit: PAGE,
    offset,
  });

  return (
    <div className="space-y-6">
      <PageHeader title="Tasks" description="All inbound, outbound and recovery work. Workers see only their own tasks; claims are released when a task is cancelled or closed short." />
      <div className="flex flex-wrap gap-2">
        <Select aria-label="Status" className="w-48" value={status} onChange={(e) => { setStatus(e.target.value as TaskStatus | 'ACTIVE' | ''); setOffset(0); }}>
          <option value="ACTIVE">Active</option>
          <option value="">All statuses</option>
          {taskStatusSchema.options.map((option) => (
            <option key={option} value={option}>
              {TASK_STATUS_LABELS[option]}
            </option>
          ))}
        </Select>
        <Select aria-label="Type" className="w-44" value={type} onChange={(e) => { setType(e.target.value as TaskType | ''); setOffset(0); }}>
          <option value="">All types</option>
          {taskTypeSchema.options.map((option) => (
            <option key={option} value={option}>
              {TASK_TYPE_LABELS[option]}
            </option>
          ))}
        </Select>
        <Select aria-label="Assignee" className="w-48" value={assigneeUserId} onChange={(e) => { setAssignee(e.target.value); setOffset(0); }}>
          <option value="">Anyone</option>
          {assignees.data?.items.map((person) => (
            <option key={person.userId} value={person.userId}>
              {person.displayName}
            </option>
          ))}
        </Select>
      </div>
      {tasks.isPending ? <Loading /> : null}
      {tasks.isError ? <ErrorMessage error={tasks.error} onRetry={() => void tasks.refetch()} /> : null}
      {tasks.data ? (
        <>
          <Table aria-label="Tasks">
            <THead>
              <TR>
                <TH>Task</TH>
                <TH>Where</TH>
                <TH>Order or delivery</TH>
                <TH>Status</TH>
                <TH className="text-right">Done / planned</TH>
                <TH>Assignee and actions</TH>
              </TR>
            </THead>
            <TBody>
              {tasks.data.items.length === 0 ? <EmptyRow colSpan={6}>No tasks match.</EmptyRow> : null}
              {tasks.data.items.map((task) => (
                <TR key={task.id} data-task={task.id}>
                  <TD>
                    <span className="font-medium">{TASK_TYPE_LABELS[task.type]}</span>{' '}
                    <span className="font-mono">{task.sku?.code}</span>
                    {task.lot?.batchCode ? <span className="block text-xs text-muted-foreground">Batch {task.lot.batchCode}</span> : null}
                  </TD>
                  <TD className="font-mono">{taskRoute(task)}</TD>
                  <TD>{task.outbound ? <Link className="font-mono underline-offset-4 hover:underline" to={`/manager/orders?order=${task.outbound.orderId}`}>{task.outbound.orderCode}</Link> : task.inbound ? <Link className="font-mono underline-offset-4 hover:underline" to={`/manager/inbound/${task.inbound.orderId}`}>{task.inbound.orderCode}</Link> : '—'}</TD>
                  <TD>
                    <Badge tone={taskStatusTone(task.status)}>{TASK_STATUS_LABELS[task.status]}</Badge>
                    {task.openException?.note ? <span className="block max-w-56 text-xs text-amber-800">“{task.openException.note}”</span> : null}
                  </TD>
                  <NumTD>
                    {task.confirmed} / {task.planned}
                    {task.closedShort ? <span className="block text-xs text-muted-foreground">{task.closedShort} short</span> : null}
                  </NumTD>
                  <TD>
                    {task.status === 'OPEN' ? null : <span className="mr-2 text-sm">{task.assignee?.displayName ?? 'Unassigned'}</span>}
                    <TaskActions warehouseId={warehouseId} task={task} />
                  </TD>
                </TR>
              ))}
            </TBody>
          </Table>
          <Pager limit={PAGE} offset={offset} total={tasks.data.page.total} onChange={setOffset} />
        </>
      ) : null}
    </div>
  );
}
