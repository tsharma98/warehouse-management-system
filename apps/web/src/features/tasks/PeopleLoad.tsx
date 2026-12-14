import type { Task } from '@wms/contracts';
import { SplitBar, share } from '@/components/meter';
import { ErrorMessage, Loading, Panel, Person } from '@/components/page';
import { useActiveTasks } from '../floor-plan/data';
import { useAssignees } from './data';

const count = (tasks: Task[], status: Task['status']) => tasks.filter((task) => task.status === status).length;

/** Active tasks per person, including people without any. Choosing a person filters the list below. */
export function PeopleLoad({ warehouseId, selected, onSelect }: { warehouseId: string; selected: string; onSelect: (userId: string) => void }) {
  const tasks = useActiveTasks(warehouseId);
  const people = useAssignees(warehouseId);
  const failed = tasks.isError ? tasks : people.isError ? people : null;
  const rows = (people.data?.items ?? []).map((person) => ({ ...person, tasks: (tasks.data?.items ?? []).filter((task) => task.assignee?.userId === person.userId) }));
  rows.sort((a, b) => b.tasks.length - a.tasks.length || a.displayName.localeCompare(b.displayName));
  const unassigned = (tasks.data?.items ?? []).filter((task) => task.assignee === null).length;
  const max = Math.max(1, ...rows.map((row) => row.tasks.length));
  return (
    <Panel title="Who has what" description="Active tasks per person. Choose a person to see only their tasks.">
      {failed ? <ErrorMessage error={failed.error} onRetry={() => void failed.refetch()} /> : null}
      {!failed && (!tasks.data || !people.data) ? <Loading /> : null}
      {!failed && tasks.data && people.data ? (
        <div className="space-y-2.5 text-[0.8125rem]">
          <ul aria-label="Active tasks per person" className="max-h-60 space-y-1 overflow-y-auto">
            {rows.map((row) => {
              const [running, waiting, open] = [count(row.tasks, 'IN_PROGRESS'), count(row.tasks, 'EXCEPTION'), count(row.tasks, 'OPEN')];
              return (
                <li key={row.userId}>
                  <button
                    type="button"
                    aria-pressed={selected === row.userId}
                    onClick={() => onSelect(selected === row.userId ? '' : row.userId)}
                    className="grid min-h-9 w-full items-center gap-x-4 gap-y-1 rounded-md px-2 py-1 text-left hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring aria-pressed:bg-accent sm:grid-cols-[11rem_minmax(0,1fr)_17rem]"
                  >
                    <Person name={row.displayName} />
                    <span className="block">
                      {row.tasks.length > 0 ? (
                        <span className="block" style={{ width: `${share(row.tasks.length, max)}%` }}>
                          <SplitBar
                            label={row.displayName}
                            segments={[
                              { label: 'In progress', value: running, color: 'bg-chart-available' },
                              { label: 'Not started', value: open, color: 'bg-chart-other' },
                              { label: 'Waiting for manager', value: waiting, color: 'bg-chart-pending' },
                            ]}
                          />
                        </span>
                      ) : null}
                    </span>
                    <span className="tabular-nums text-muted-foreground sm:text-right">
                      {row.tasks.length === 0 ? 'No active task' : [running ? `${running} in progress` : null, open ? `${open} not started` : null, waiting ? `${waiting} waiting` : null].filter(Boolean).join(' · ')}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
          {unassigned > 0 ? <p className="px-2 text-amber-800">{unassigned} active {unassigned === 1 ? 'task has' : 'tasks have'} nobody assigned.</p> : null}
          {tasks.data.complete ? null : <p className="px-2 text-muted-foreground">Counted over the first {tasks.data.items.length} of {tasks.data.total} active tasks.</p>}
        </div>
      ) : null}
    </Panel>
  );
}
