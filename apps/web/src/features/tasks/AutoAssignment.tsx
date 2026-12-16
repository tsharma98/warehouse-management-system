import { autoAvailabilityResultSchema, allocationResultSchema, assignmentOverviewSchema, assignmentSettingsSchema } from '@wms/contracts';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { ErrorMessage, Loading, Panel } from '@/components/page';
import { Button } from '@/components/ui/button';
import { Select } from '@/components/ui/select';
import { apiRequest } from '@/lib/api';
import { useCommand } from '@/lib/command';
import { warehouseKey, warehousePath } from '../setup/data';
import { TASK_TYPE_LABELS } from './data';
import { QualificationEditor, ZoneEquipment, profileSummary } from './Qualifications';

/** Assignment controls live beside the existing manager assignment/reassignment controls. */
export function AutoAssignment({ warehouseId }: { warehouseId: string }) {
  const path = `${warehousePath(warehouseId)}/assignment`;
  const overview = useQuery({ queryKey: [...warehouseKey(warehouseId), 'assignment'], queryFn: () => apiRequest(path, { schema: assignmentOverviewSchema }), refetchInterval: 15_000 });
  const configure = useCommand(assignmentSettingsSchema, warehouseKey(warehouseId));
  const availability = useCommand(autoAvailabilityResultSchema, warehouseKey(warehouseId));
  const allocate = useCommand(allocationResultSchema, warehouseKey(warehouseId));
  const [reason, setReason] = useState('');
  const [editing, setEditing] = useState<string | null>(null);
  const busy = configure.isPending || availability.isPending || allocate.isPending;
  const error = configure.error ?? availability.error ?? allocate.error;
  const data = overview.data;
  const names = new Map(data?.members.map(m => [m.userId, m.displayName]));
  return (
    <Panel title="Task assignment" description="Automatic assignment uses available active members who meet the task's skill, zone and equipment requirements, then fewest active tasks and stable user ID. Tasks are considered oldest first. Existing assignments stay in place.">
      {overview.isPending ? <Loading /> : null}
      {overview.isError ? <ErrorMessage error={overview.error} onRetry={() => void overview.refetch()} /> : null}
      {data ? <div className="space-y-4 text-sm">
        <div className="flex flex-wrap items-end gap-3">
          <label className="space-y-1">Reason for change
            <input className="block h-9 rounded-md border border-input bg-background px-3 text-sm" aria-label="Assignment change reason" value={reason} maxLength={500} onChange={e => setReason(e.target.value)} placeholder="Explain this manager action" />
          </label>
          <label className="space-y-1">Assignment mode
            <Select aria-label="Assignment mode" value={data.settings.mode} disabled={busy || !reason.trim()} onChange={e => configure.mutate({ method: 'POST', path: `${path}/settings`, body: { mode: e.target.value, expectedVersion: data.settings.version, reason } })}>
              <option value="MANUAL">Manual</option><option value="AUTOMATIC">Automatic</option>
            </Select>
          </label>
          <Button disabled={busy || !reason.trim()} onClick={() => allocate.mutate({ method: 'POST', path: `${path}/allocate`, body: { reason } })}>Allocate unassigned tasks</Button>
        </div>
        <p className="text-muted-foreground">Mode: {data.settings.mode === 'MANUAL' ? 'Manual — allocation runs only when requested here.' : 'Automatic — allocation runs after lifecycle changes.'} Availability is set explicitly here; it is separate from the staffing estimate.</p>
        <ul aria-label="Automatic assignment availability" className="grid gap-2 sm:grid-cols-2">
          {data.members.map(m => <li key={m.userId} className="rounded-md border p-3">
            <div className="flex items-center justify-between gap-3">
              <div><span className="font-medium">{m.displayName}</span><span className="ml-2 text-muted-foreground">{m.role.toLowerCase()} · {m.workload} active</span>
                <p className="text-xs text-muted-foreground" data-testid="qualification-summary">{profileSummary(m, data.zones)}</p></div>
              <div className="flex shrink-0 gap-2">
                <Button variant="ghost" aria-label={`Edit qualifications: ${m.displayName}`} aria-expanded={editing === m.userId} onClick={() => setEditing(editing === m.userId ? null : m.userId)}>Qualifications</Button>
                <Button variant={m.available ? 'outline' : 'ghost'} aria-label={`Available for automatic assignment: ${m.displayName}`} aria-pressed={m.available} disabled={busy || !reason.trim()} onClick={() => availability.mutate({ method: 'POST', path: `${path}/members/${m.userId}/availability`, body: { available: !m.available, expectedVersion: m.version, reason } })}>{m.available ? 'Available' : 'Unavailable'}</Button>
              </div>
            </div>
            {editing === m.userId ? <QualificationEditor key={m.userId} warehouseId={warehouseId} path={path} member={m} zones={data.zones} reason={reason} onDone={() => setEditing(null)} /> : null}
          </li>)}
        </ul>
        <ZoneEquipment warehouseId={warehouseId} path={path} zones={data.zones} reason={reason} />
        {error ? <ErrorMessage error={error} /> : null}
        {allocate.data ? <p role="status">Allocation evaluated {allocate.data.decisions.length} tasks; assigned {allocate.data.decisions.filter(d => d.assigneeUserId !== null).length}.</p> : null}
        <details open={data.queue.length > 0}>
          <summary className="cursor-pointer font-medium">Unassigned queue ({data.queue.length})</summary>
          {data.queue.length === 0 ? <p className="py-2 text-muted-foreground">No unassigned tasks.</p> : <ul className="mt-2 max-h-72 divide-y overflow-y-auto" aria-label="Unassigned task reasons">
            {data.queue.map(t => <li key={t.taskId} className="py-2"><span className="font-medium">{TASK_TYPE_LABELS[t.type as keyof typeof TASK_TYPE_LABELS] ?? t.type}</span> <span className="font-mono text-xs text-muted-foreground">{t.taskId.slice(0, 8)}</span><p>{t.reason}</p>
              {t.ineligible.length > 0 ? <details className="text-xs"><summary className="cursor-pointer text-muted-foreground">Not qualified ({t.ineligible.length})</summary>
                <ul aria-label="Ineligible members">{t.ineligible.map(i => <li key={i.userId}>{names.get(i.userId) ?? i.userId}: {i.reasons.join(' ')}</li>)}</ul></details> : null}</li>)}
          </ul>}
        </details>
        <details><summary className="cursor-pointer font-medium">Recent automatic decisions</summary>
          <ul className="mt-2 max-h-60 divide-y overflow-y-auto" aria-label="Automatic assignment explanations">
            {data.recent.map((d, i) => <li key={`${d.taskId}-${d.at}-${i}`} className="py-2"><span className="font-mono text-xs">{d.taskId.slice(0, 8)}</span> → {d.assigneeUserId ? names.get(d.assigneeUserId) ?? d.assigneeUserId : 'Unassigned'}<p>{d.reason}</p><p className="text-xs text-muted-foreground">{d.trigger} · {new Date(d.at).toLocaleString()}</p></li>)}
          </ul>
        </details>
      </div> : null}
    </Panel>
  );
}
