import type { Task } from '@wms/contracts';
import { Icon } from '@/components/icons';
import { Meter } from '@/components/meter';
import { Badge, CodeLink } from '@/components/page';
import { EmptyRow, Table, TBody, TD, TH, THead, TR } from '@/components/ui/table';
import { TASK_STATUS_LABELS, TASK_TYPE_ICONS, TASK_TYPE_LABELS, taskRoute, taskStatusTone } from './data';
import { TaskActions } from './TaskActions';

/** Tasks with their progress and the manager's controls. `showOrder` adds the order or delivery they belong to. */
export function TaskTable({ warehouseId, tasks, label, showOrder = false, flush = false, empty }: { warehouseId: string; tasks: Task[]; label: string; showOrder?: boolean; flush?: boolean; empty: string }) {
  return (
    <Table aria-label={label} flush={flush}>
      <THead>
        <TR>
          <TH>Task</TH>
          <TH>Where</TH>
          {showOrder ? <TH>Order or delivery</TH> : null}
          <TH>Status</TH>
          <TH>Progress</TH>
          <TH>Assignee and actions</TH>
        </TR>
      </THead>
      <TBody>
        {tasks.length === 0 ? <EmptyRow colSpan={showOrder ? 6 : 5}>{empty}</EmptyRow> : null}
        {tasks.map((task) => (
          <TR key={task.id} data-task={task.id}>
            <TD>
              <span className="flex items-start gap-2">
                <Icon name={TASK_TYPE_ICONS[task.type]} className="mt-0.5 size-4 text-muted-foreground" />
                <span>
                  <span className="font-medium">{TASK_TYPE_LABELS[task.type]}</span> <span className="font-mono">{task.sku?.code}</span>
                  {task.lot?.batchCode ? <span className="block text-xs text-muted-foreground">Batch {task.lot.batchCode}</span> : null}
                </span>
              </span>
            </TD>
            <TD className="whitespace-nowrap font-mono">{taskRoute(task)}</TD>
            {showOrder ? (
              <TD>
                {task.outbound ? <CodeLink to={`/manager/orders/${task.outbound.orderId}`}>{task.outbound.orderCode}</CodeLink> : task.inbound ? <CodeLink to={`/manager/inbound/${task.inbound.orderId}`}>{task.inbound.orderCode}</CodeLink> : '—'}
              </TD>
            ) : null}
            <TD>
              <Badge dot tone={taskStatusTone(task.status)}>
                {TASK_STATUS_LABELS[task.status]}
              </Badge>
              {task.openException?.note ? <span className="mt-1 block max-w-56 text-xs text-amber-800">“{task.openException.note}”</span> : null}
            </TD>
            <TD className="min-w-32">
              <span className="tabular-nums">
                {task.confirmed} / {task.planned}
              </span>
              {task.closedShort ? <span className="ml-2 text-xs text-muted-foreground">{task.closedShort} short</span> : null}
              <Meter className="mt-1" value={task.confirmed} total={task.planned} tone={task.status === 'COMPLETED' ? 'good' : 'info'} label={`${task.confirmed} of ${task.planned} units done`} />
            </TD>
            <TD className="min-w-56">
              <TaskActions warehouseId={warehouseId} task={task} />
            </TD>
          </TR>
        ))}
      </TBody>
    </Table>
  );
}
