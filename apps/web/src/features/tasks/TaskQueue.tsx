import { Link } from 'react-router';
import { Badge, ErrorMessage, Loading } from '@/components/page';
import { TASK_STATUS_LABELS, TASK_TYPE_LABELS, taskRoute, taskStatusTone, useTasks } from './data';

/** The signed-in user's active tasks, most urgent first (in progress, waiting, not started). */
export function TaskQueue({ warehouseId, basePath }: { warehouseId: string; basePath: string }) {
  const tasks = useTasks(warehouseId, { status: 'ACTIVE', mine: true, limit: 100, offset: 0 }, { refetchInterval: 30_000 });
  if (tasks.isPending) return <Loading />;
  if (tasks.isError) return <ErrorMessage error={tasks.error} onRetry={() => void tasks.refetch()} />;
  if (tasks.data.items.length === 0) {
    return (
      <div className="rounded-lg border bg-card p-6 text-center">
        <p className="font-medium">No tasks assigned</p>
        <p className="text-sm text-muted-foreground">Tasks assigned to you appear here.</p>
      </div>
    );
  }
  return (
    <ul aria-label="My tasks" className="space-y-3">
      {tasks.data.items.map((task) => (
        <li key={task.id}>
          <Link to={`${basePath}/tasks/${task.id}`} className="block rounded-lg border bg-card p-4 shadow-sm transition-colors hover:bg-accent/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="font-semibold">
                  {TASK_TYPE_LABELS[task.type]} · <span className="font-mono">{task.sku?.code ?? task.outbound?.orderCode ?? '—'}</span>
                </p>
                <p className="truncate font-mono text-sm text-muted-foreground">{taskRoute(task)}</p>
                {task.outbound ? <p className="text-xs text-muted-foreground">Order {task.outbound.orderCode}</p> : task.inbound ? <p className="text-xs text-muted-foreground">Delivery {task.inbound.orderCode}</p> : null}
              </div>
              <div className="shrink-0 text-right">
                <Badge tone={taskStatusTone(task.status)}>{TASK_STATUS_LABELS[task.status]}</Badge>
                <p className="mt-1 text-lg font-semibold tabular-nums">{task.remaining}</p>
                <p className="text-xs text-muted-foreground">to do</p>
              </div>
            </div>
          </Link>
        </li>
      ))}
    </ul>
  );
}
