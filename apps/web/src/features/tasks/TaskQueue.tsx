import type { Task } from '@wms/contracts';
import { Link } from 'react-router';
import { Icon } from '@/components/icons';
import { Meter } from '@/components/meter';
import { Badge, EmptyState, ErrorMessage, Loading } from '@/components/page';
import { cn } from '@/lib/utils';
import { TASK_STATUS_LABELS, TASK_TYPE_ICONS, TASK_TYPE_LABELS, taskRoute, taskStatusTone, useTasks } from './data';

/** The signed-in user's active tasks, most urgent first (in progress, waiting, not started). */
export function TaskQueue({ warehouseId, basePath }: { warehouseId: string; basePath: string }) {
  const tasks = useTasks(warehouseId, { status: 'ACTIVE', mine: true, limit: 100, offset: 0 }, { refetchInterval: 30_000 });
  if (tasks.isPending) return <Loading />;
  if (tasks.isError) return <ErrorMessage error={tasks.error} onRetry={() => void tasks.refetch()} />;
  if (tasks.data.items.length === 0) return <EmptyState title="No tasks assigned">Tasks assigned to you appear here.</EmptyState>;
  return (
    <ul aria-label="My tasks" className="space-y-3">
      {tasks.data.items.map((task) => (
        <li key={task.id}>
          <TaskCard task={task} to={`${basePath}/tasks/${task.id}`} />
        </li>
      ))}
    </ul>
  );
}

function TaskCard({ task, to }: { task: Task; to: string }) {
  const held = Boolean(task.outbound?.holdReason) && task.type !== 'RECOVERY';
  return (
    <Link
      to={to}
      className={cn(
        'block space-y-3 rounded-lg border bg-card p-4 shadow-xs transition-colors hover:border-ring/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
        task.status === 'IN_PROGRESS' && 'border-l-4 border-l-primary',
      )}
    >
      <div className="flex items-start gap-3">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-secondary text-secondary-foreground">
          <Icon name={TASK_TYPE_ICONS[task.type]} className="size-5" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="break-words font-semibold leading-tight">
            {TASK_TYPE_LABELS[task.type]} · <span className="font-mono">{task.sku?.code ?? task.outbound?.orderCode ?? '—'}</span>
          </p>
          {task.source || task.destination ? <p className="truncate font-mono text-sm">{taskRoute(task)}</p> : null}
          {task.outbound ? <p className="text-xs text-muted-foreground">Order {task.outbound.orderCode}</p> : task.inbound ? <p className="text-xs text-muted-foreground">Delivery {task.inbound.orderCode}</p> : null}
        </div>
        <div className="shrink-0 text-right">
          <p className="text-2xl font-semibold leading-none tabular-nums">{task.remaining}</p>
          <p className="text-xs text-muted-foreground">to do</p>
        </div>
      </div>
      <div className="flex items-center gap-3">
        <Badge dot tone={taskStatusTone(task.status)}>
          {TASK_STATUS_LABELS[task.status]}
        </Badge>
        {held ? <Badge tone="warn">Order on hold</Badge> : null}
        {task.confirmed > 0 ? <Meter className="flex-1" value={task.confirmed} total={task.planned} label={`${task.confirmed} of ${task.planned} units done`} /> : null}
      </div>
    </Link>
  );
}
