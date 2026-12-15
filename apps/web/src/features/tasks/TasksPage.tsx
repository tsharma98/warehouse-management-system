import { AutoAssignment } from './AutoAssignment';
import { taskStatusSchema, taskTypeSchema, type TaskStatus, type TaskType } from '@wms/contracts';
import { useState } from 'react';
import { useSearchParams } from 'react-router';
import { ErrorMessage, Loading, PageHeader, Pager, Toolbar } from '@/components/page';
import { Button } from '@/components/ui/button';
import { Select } from '@/components/ui/select';
import { AssigneeSelect } from './AssigneeSelect';
import { TASK_STATUS_LABELS, TASK_TYPE_LABELS, useTasks } from './data';
import { PeopleLoad } from './PeopleLoad';
import { TaskTable } from './TaskTable';

const PAGE = 50;

/** Manager overview of tasks: filter, assign, cancel unstarted work and close short reported work. */
export function TasksPage({ warehouseId }: { warehouseId: string }) {
  // A link such as the overview's "waiting for a manager" opens the list already filtered.
  const [params] = useSearchParams();
  const [status, setStatus] = useState<TaskStatus | 'ACTIVE' | ''>(() => taskStatusSchema.safeParse(params.get('status')).data ?? 'ACTIVE');
  const [type, setType] = useState<TaskType | ''>('');
  const [assigneeUserId, setAssignee] = useState('');
  const [offset, setOffset] = useState(0);
  const tasks = useTasks(warehouseId, { status: status || undefined, type: type || undefined, assigneeUserId: assigneeUserId || undefined, limit: PAGE, offset });
  const filtered = status !== 'ACTIVE' || type !== '' || assigneeUserId !== '';

  return (
    <div className="space-y-4">
      <PageHeader title="Tasks" description="Inbound, outbound and recovery work. Assign tasks before they start; workers see only their own." />
      <AutoAssignment warehouseId={warehouseId} />
      <PeopleLoad warehouseId={warehouseId} selected={assigneeUserId} onSelect={(userId) => { setAssignee(userId); setOffset(0); }} />
      <Toolbar label="Filter tasks">
        <Select aria-label="Status" className="sm:w-48" value={status} onChange={(event) => { setStatus(event.target.value as TaskStatus | 'ACTIVE' | ''); setOffset(0); }}>
          <option value="ACTIVE">Active</option>
          <option value="">All statuses</option>
          {taskStatusSchema.options.map((option) => (
            <option key={option} value={option}>
              {TASK_STATUS_LABELS[option]}
            </option>
          ))}
        </Select>
        <Select aria-label="Type" className="sm:w-40" value={type} onChange={(event) => { setType(event.target.value as TaskType | ''); setOffset(0); }}>
          <option value="">All types</option>
          {taskTypeSchema.options.map((option) => (
            <option key={option} value={option}>
              {TASK_TYPE_LABELS[option]}
            </option>
          ))}
        </Select>
        <AssigneeSelect aria-label="Assignee" className="sm:w-48" warehouseId={warehouseId} emptyLabel="Anyone" value={assigneeUserId} onValueChange={(userId) => { setAssignee(userId); setOffset(0); }} />
        {filtered ? (
          <Button type="button" variant="ghost" onClick={() => { setStatus('ACTIVE'); setType(''); setAssignee(''); setOffset(0); }}>
            Clear filters
          </Button>
        ) : null}
      </Toolbar>
      {tasks.isPending ? <Loading /> : null}
      {tasks.isError ? <ErrorMessage error={tasks.error} onRetry={() => void tasks.refetch()} /> : null}
      {tasks.data ? (
        <>
          <TaskTable warehouseId={warehouseId} tasks={tasks.data.items} label="Tasks" showOrder empty="No tasks match." />
          <Pager limit={PAGE} offset={offset} total={tasks.data.page.total} onChange={setOffset} />
        </>
      ) : null}
    </div>
  );
}
