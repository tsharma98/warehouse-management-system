import {
  createReplenishmentPolicySchema,
  replenishmentPlanSchema,
  replenishmentPolicySchema,
  replenishmentSettingsSchema,
  storageLocationSchema,
  updateReplenishmentPolicySchema,
  type ReplenishmentOverview,
  type ReplenishmentPolicy,
  type StorageLocation,
} from '@wms/contracts';
import { useState } from 'react';
import { clearSettled, CommandDialog } from '@/components/command-dialog';
import { Checkbox, Field } from '@/components/field';
import { Icon } from '@/components/icons';
import { Badge, CodeLink, ErrorMessage, Facts, Loading, Notice, PageHeader, Panel } from '@/components/page';
import { Stat, StatGrid } from '@/components/stat';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { EmptyRow, NumTD, Table, TBody, TD, TH, THead, TR } from '@/components/ui/table';
import { useCommand } from '@/lib/command';
import { useSkus, warehouseKey, warehousePath } from '../setup/data';
import { TaskTable } from '../tasks/TaskTable';
import { freePickFaces, PLAN_STATUS, replenishmentSummary, TRIGGER_LABELS, useReplenishment } from './data';

/**
 * Experimental extension (D-050–D-054), not part of the assessment submission: dedicated pick
 * faces refilled from reserve storage. Everything shown is read from the server; planning only
 * creates claimed work, and only a worker's scanned confirmation moves stock.
 */
export function ReplenishmentPage({ warehouseId }: { warehouseId: string }) {
  const query = useReplenishment(warehouseId);
  const run = useCommand(replenishmentPlanSchema, warehouseKey(warehouseId));
  const data = query.data;
  const dedicated = data?.settings.pickingStrategy === 'DEDICATED';
  return (
    <div className="space-y-5">
      <PageHeader
        title="Replenishment"
        description="Experimental extension. Pick faces are refilled from reserve storage. Planning claims reserve stock for tasks; only a worker's scanned confirmation moves it."
        status={<Badge tone="info">Experimental</Badge>}
        actions={
          <>
            <Button variant="outline" disabled={query.isFetching} onClick={() => void query.refetch()}>
              <Icon name="refresh" />
              Refresh
            </Button>
            <Button
              disabled={!dedicated || run.isPending}
              onClick={() => run.mutate({ method: 'POST', path: `${warehousePath(warehouseId)}/replenishment/plan`, body: { skuId: null } })}
            >
              <Icon name="replenish" />
              Create planned work
            </Button>
          </>
        }
      />
      {run.isError ? <ErrorMessage error={run.error} /> : null}
      {run.data ? (
        <Notice tone={run.data.createdTaskIds.length ? 'good' : 'neutral'} role="status">
          <p>{run.data.createdTaskIds.length ? `${run.data.createdTaskIds.length} replenishment task${run.data.createdTaskIds.length === 1 ? '' : 's'} created, unassigned.` : 'Nothing to create: every pick face is covered or already has work on the way.'}</p>
        </Notice>
      ) : null}
      {query.isPending ? <Loading /> : null}
      {query.isError ? <ErrorMessage error={query.error} onRetry={() => void query.refetch()} /> : null}
      {data ? (
        <>
          <Summary data={data} />
          <Strategy warehouseId={warehouseId} data={data} />
          <LivePlan data={data} />
          <Panel title="Replenishment work" description="Open and recent tasks. Assign, cancel unstarted work or close short a reported remainder with the usual task controls." flush>
            <TaskTable warehouseId={warehouseId} tasks={data.tasks} label="Replenishment tasks" empty="No replenishment work." flush />
          </Panel>
          <WaitingOrders data={data} />
          <Policies warehouseId={warehouseId} data={data} />
          <StorageRoles warehouseId={warehouseId} locations={data.locations} />
        </>
      ) : null}
    </div>
  );
}

function Summary({ data }: { data: ReplenishmentOverview }) {
  const s = replenishmentSummary(data);
  return (
    <StatGrid>
      <Stat label="Pick faces" value={s.pickFaces} note={`${s.enabledPolicies} enabled polic${s.enabledPolicies === 1 ? 'y' : 'ies'}`} />
      <Stat label="Units to plan now" value={s.unitsToPlan} tone={s.unitsToPlan ? 'info' : 'neutral'} note={`${s.facesToPlan} pick face${s.facesToPlan === 1 ? '' : 's'}`} />
      <Stat label="Reserve shortages" value={s.shortages} tone={s.shortages ? 'bad' : 'neutral'} icon={s.shortages ? 'alert' : undefined} note={s.shortages ? `${s.shortageUnits} units not coverable` : 'none'} />
      <Stat label="Orders waiting" value={s.waitingOrders} tone={s.waitingOrders ? 'warn' : 'neutral'} note={`${s.activeTasks} active task${s.activeTasks === 1 ? '' : 's'}, ${s.unassignedTasks} unassigned`} />
    </StatGrid>
  );
}

function Strategy({ warehouseId, data }: { warehouseId: string; data: ReplenishmentOverview }) {
  const save = useCommand(replenishmentSettingsSchema, warehouseKey(warehouseId));
  const dedicated = data.settings.pickingStrategy === 'DEDICATED';
  const next = dedicated ? 'DIRECT' : 'DEDICATED';
  return (
    <Panel
      title="Picking strategy"
      description={
        dedicated
          ? 'Dedicated picking: SKUs with an enabled policy are reserved only from their pick faces; others are picked directly. Existing reservations keep their stock.'
          : 'Direct picking: orders reserve from any eligible storage, as in the assessment submission. Policies are kept but inactive.'
      }
      actions={
        <Button
          variant="outline"
          disabled={save.isPending}
          onClick={() => save.mutate({ method: 'POST', path: `${warehousePath(warehouseId)}/replenishment/settings`, body: { pickingStrategy: next, expectedVersion: data.settings.version } })}
        >
          {dedicated ? 'Switch to direct picking' : 'Switch to dedicated picking'}
        </Button>
      }
    >
      <Facts items={[['Current strategy', <Badge key="s" tone={dedicated ? 'info' : 'neutral'}>{dedicated ? 'Dedicated' : 'Direct'}</Badge>]]} />
      {save.isError ? <ErrorMessage error={save.error} /> : null}
    </Panel>
  );
}

function LivePlan({ data }: { data: ReplenishmentOverview }) {
  const { plan } = data;
  const oversized = plan.skus.filter((sku) => sku.exceedsPickFaceCapacity);
  return (
    <Panel
      title="Live plan"
      description={`Evaluated ${new Date(plan.evaluatedAt).toLocaleString()}. Level = available at the pick face + incoming work; demand = open order lines and reservation deficits. Nothing is created until work is created.`}
      flush
    >
      {oversized.map((sku) => (
        <Notice key={sku.skuId} tone="warn" className="m-3" role="status">
          <p>
            {sku.skuCode}: an order line of {sku.largestLineUnits} is above the configured pick-face capacity of {sku.pickFaceMaximumUnits}. Such an order cannot be reserved whole; review policy and location limits or add a pick face.
          </p>
        </Notice>
      ))}
      <Table aria-label="Replenishment plan by pick face" flush>
        <THead>
          <TR>
            <TH>Pick face</TH>
            <TH className="text-right">Min / max</TH>
            <TH className="text-right">Available</TH>
            <TH className="text-right">Incoming</TH>
            <TH className="text-right">Demand</TH>
            <TH className="text-right">Room</TH>
            <TH>Plan</TH>
          </TR>
        </THead>
        <TBody>
          {plan.policies.length === 0 ? <EmptyRow colSpan={7}>No policies yet.</EmptyRow> : null}
          {plan.policies.map((policy) => (
            <TR key={policy.policyId}>
              <TD>
                <span className="font-mono">{policy.locationCode}</span> <span className="font-mono text-muted-foreground">{policy.skuCode}</span>
              </TD>
              <NumTD>
                {policy.minQuantity} / {policy.maxQuantity}
              </NumTD>
              <NumTD>{policy.availableUnits}</NumTD>
              <NumTD>{policy.incomingUnits}</NumTD>
              <NumTD>{policy.demandUnits}</NumTD>
              <NumTD>{policy.roomUnits}</NumTD>
              <TD className="min-w-72">
                <span className="flex flex-wrap items-center gap-2">
                  <Badge dot tone={PLAN_STATUS[policy.status].tone}>
                    {PLAN_STATUS[policy.status].label}
                  </Badge>
                  {policy.trigger ? <span className="text-xs text-muted-foreground">{TRIGGER_LABELS[policy.trigger]}</span> : null}
                  {policy.plannedUnits ? (
                    <span className="text-xs tabular-nums">
                      {policy.plannedUnits} of {policy.neededUnits} from {policy.moves.map((move) => move.sourceLocationCode).join(', ')}
                    </span>
                  ) : null}
                </span>
                <span className="mt-1 block text-xs text-muted-foreground">{policy.explanation}</span>
              </TD>
            </TR>
          ))}
        </TBody>
      </Table>
    </Panel>
  );
}

function WaitingOrders({ data }: { data: ReplenishmentOverview }) {
  return (
    <Panel title="Orders waiting for replenishment" description="Held because their pick faces lack stock. Reserved automatically, oldest first, when replenishment arrives; releasing them stays with you." flush>
      <Table aria-label="Orders waiting for replenishment" flush>
        <THead>
          <TR>
            <TH>Order</TH>
            <TH>Lines</TH>
            <TH>Why it waits</TH>
          </TR>
        </THead>
        <TBody>
          {data.waitingOrders.length === 0 ? <EmptyRow colSpan={3}>No order is waiting.</EmptyRow> : null}
          {data.waitingOrders.map((order) => (
            <TR key={order.id}>
              <TD>
                <CodeLink to={`/manager/orders/${order.id}`}>{order.code}</CodeLink>
              </TD>
              <TD className="font-mono text-xs">{order.lines.map((line) => `${line.skuCode} × ${line.quantity}`).join(', ')}</TD>
              <TD className="text-sm">{order.holdReason}</TD>
            </TR>
          ))}
        </TBody>
      </Table>
    </Panel>
  );
}

interface PolicyDraft {
  minQuantity: string;
  maxQuantity: string;
  enabled: boolean;
  thresholdEnabled: boolean;
  demandEnabled: boolean;
}
const draftOf = (policy?: ReplenishmentPolicy): PolicyDraft => ({
  minQuantity: String(policy?.minQuantity ?? ''),
  maxQuantity: String(policy?.maxQuantity ?? ''),
  enabled: policy?.enabled ?? true,
  thresholdEnabled: policy?.thresholdEnabled ?? true,
  demandEnabled: policy?.demandEnabled ?? true,
});
const numbersOf = (draft: PolicyDraft) => ({ ...draft, minQuantity: Number(draft.minQuantity), maxQuantity: Number(draft.maxQuantity) });

function Policies({ warehouseId, data }: { warehouseId: string; data: ReplenishmentOverview }) {
  const [editing, setEditing] = useState<ReplenishmentPolicy | 'new' | null>(null);
  // Owned here, so reopening the dialog after a lost answer reuses the same request key.
  const command = useCommand(replenishmentPolicySchema, warehouseKey(warehouseId));
  const open = (next: ReplenishmentPolicy | 'new') => {
    clearSettled(command);
    setEditing(next);
  };
  return (
    <Panel
      title="Replenishment policies"
      description="One SKU per pick face. Below the minimum, the face is refilled toward the maximum; order demand above what the face holds is planned too."
      actions={
        <Button variant="outline" size="sm" disabled={freePickFaces(data).length === 0} onClick={() => open('new')}>
          Add policy…
        </Button>
      }
      flush
    >
      <Table aria-label="Replenishment policies" flush>
        <THead>
          <TR>
            <TH>Pick face</TH>
            <TH>SKU</TH>
            <TH className="text-right">Min / max</TH>
            <TH>Triggers</TH>
            <TH>State</TH>
            <TH>
              <span className="sr-only">Actions</span>
            </TH>
          </TR>
        </THead>
        <TBody>
          {data.policies.length === 0 ? <EmptyRow colSpan={6}>No policies. Mark a storage location as a pick face below, then add a policy.</EmptyRow> : null}
          {data.policies.map((policy) => (
            <TR key={policy.id}>
              <TD className="font-mono">{policy.location.code}</TD>
              <TD>
                <span className="font-mono">{policy.sku.code}</span> <span className="text-muted-foreground">{policy.sku.name}</span>
              </TD>
              <NumTD>
                {policy.minQuantity} / {policy.maxQuantity}
              </NumTD>
              <TD className="text-sm">{[policy.thresholdEnabled && 'Minimum', policy.demandEnabled && 'Demand'].filter(Boolean).join(', ') || 'None'}</TD>
              <TD>
                <Badge dot tone={policy.enabled ? 'good' : 'neutral'}>
                  {policy.enabled ? 'Enabled' : 'Disabled'}
                </Badge>
              </TD>
              <TD className="text-right">
                <Button size="sm" variant="ghost" onClick={() => open(policy)}>
                  Edit…
                </Button>
              </TD>
            </TR>
          ))}
        </TBody>
      </Table>
      {editing ? <PolicyDialog warehouseId={warehouseId} data={data} policy={editing === 'new' ? undefined : editing} command={command} onClose={() => setEditing(null)} /> : null}
    </Panel>
  );
}

function PolicyDialog({ warehouseId, data, policy, command, onClose }: { warehouseId: string; data: ReplenishmentOverview; policy?: ReplenishmentPolicy; command: ReturnType<typeof useCommand<ReplenishmentPolicy>>; onClose: () => void }) {
  const faces = freePickFaces(data);
  const skus = useSkus(warehouseId, { active: true, limit: 200, offset: 0 });
  const [skuId, setSkuId] = useState('');
  const [locationId, setLocationId] = useState(faces[0]?.id ?? '');
  const [draft, setDraft] = useState(() => draftOf(policy));
  const [error, setError] = useState<string>();
  const set = (patch: Partial<PolicyDraft>) => setDraft({ ...draft, ...patch });

  function submit() {
    const parsed = policy
      ? updateReplenishmentPolicySchema.safeParse({ ...numbersOf(draft), expectedVersion: policy.version })
      : createReplenishmentPolicySchema.safeParse({ ...numbersOf(draft), skuId, locationId });
    if (!parsed.success) return setError(parsed.error.issues.map((issue) => issue.message).join(' '));
    setError(undefined);
    const path = policy ? `${warehousePath(warehouseId)}/replenishment/policies/${policy.id}` : `${warehousePath(warehouseId)}/replenishment/policies`;
    command.mutate({ method: 'POST', path, body: parsed.data }, { onSuccess: onClose });
  }

  return (
    <CommandDialog
      title={policy ? `Edit the policy of ${policy.location.code}` : 'Add a replenishment policy'}
      description="The maximum must fit the pick face's unit capacity and weight limit; the server checks both."
      submitLabel={policy ? 'Save policy' : 'Add policy'}
      command={command}
      onSubmit={submit}
      onClose={onClose}
    >
      <div className="space-y-4">
        {policy ? null : (
          <>
            <Field id="policy-face" label="Pick face">
              <Select id="policy-face" value={locationId} onChange={(event) => setLocationId(event.target.value)}>
                {faces.map((face) => (
                  <option key={face.id} value={face.id}>
                    {face.code} ({face.zoneCode}{face.unitCapacity === null ? '' : `, ${face.unitCapacity} units`})
                  </option>
                ))}
              </Select>
            </Field>
            <Field id="policy-sku" label="SKU">
              <Select id="policy-sku" value={skuId} onChange={(event) => setSkuId(event.target.value)}>
                <option value="">Choose a SKU</option>
                {(skus.data?.items ?? []).map((sku) => (
                  <option key={sku.id} value={sku.id}>
                    {sku.code} · {sku.name}
                  </option>
                ))}
              </Select>
            </Field>
          </>
        )}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field id="policy-min" label="Minimum units" hint="Refill when the level falls below">
            <Input id="policy-min" inputMode="numeric" value={draft.minQuantity} onChange={(event) => set({ minQuantity: event.target.value })} />
          </Field>
          <Field id="policy-max" label="Maximum units" hint="Refill up to">
            <Input id="policy-max" inputMode="numeric" value={draft.maxQuantity} onChange={(event) => set({ maxQuantity: event.target.value })} />
          </Field>
        </div>
        <Checkbox id="policy-threshold" label="Refill below the minimum" checked={draft.thresholdEnabled} onChange={(checked) => set({ thresholdEnabled: checked })} />
        <Checkbox id="policy-demand" label="Refill for order demand" checked={draft.demandEnabled} onChange={(checked) => set({ demandEnabled: checked })} />
        <Checkbox id="policy-enabled" label="Enabled" hint="A disabled policy plans nothing; its SKU is then picked directly." checked={draft.enabled} onChange={(checked) => set({ enabled: checked })} />
        {error ? (
          <Notice tone="bad" role="alert">
            <p>{error}</p>
          </Notice>
        ) : null}
      </div>
    </CommandDialog>
  );
}

function StorageRoles({ warehouseId, locations }: { warehouseId: string; locations: StorageLocation[] }) {
  const command = useCommand(storageLocationSchema, warehouseKey(warehouseId));
  return (
    <Panel title="Storage roles" description="Pick faces hold the stock pickers take orders from; every other storage location is reserve. A pick face with an enabled policy or active work cannot be turned back into reserve." flush>
      {command.isError ? (
        <div className="px-4 pb-3">
          <ErrorMessage error={command.error} />
        </div>
      ) : null}
      <Table aria-label="Storage roles" flush>
        <THead>
          <TR>
            <TH>Location</TH>
            <TH>Role</TH>
            <TH className="text-right">Units</TH>
            <TH>SKUs</TH>
            <TH className="text-right">Capacity</TH>
            <TH>
              <span className="sr-only">Actions</span>
            </TH>
          </TR>
        </THead>
        <TBody>
          {locations.length === 0 ? <EmptyRow colSpan={6}>No storage locations.</EmptyRow> : null}
          {locations.map((location) => (
            <TR key={location.id}>
              <TD>
                <span className="font-mono">{location.code}</span> <span className="text-xs text-muted-foreground">{location.zoneCode}</span>
                {!location.active || location.blocked ? (
                  <Badge tone="warn" className="ml-2">
                    {location.active ? 'Blocked' : 'Inactive'}
                  </Badge>
                ) : null}
              </TD>
              <TD>
                <Badge tone={location.forwardPick ? 'info' : 'neutral'}>{location.forwardPick ? 'Pick face' : 'Reserve'}</Badge>
              </TD>
              <NumTD>{location.physicalUnits}</NumTD>
              <TD className="font-mono text-xs">{location.skuCodes.join(', ') || '—'}</TD>
              <NumTD>{location.unitCapacity ?? '—'}</NumTD>
              <TD className="text-right">
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={command.isPending}
                  onClick={() =>
                    command.mutate({
                      method: 'POST',
                      path: `${warehousePath(warehouseId)}/replenishment/locations/${location.id}/role`,
                      body: { forwardPick: !location.forwardPick, expectedVersion: location.version },
                    })
                  }
                >
                  {location.forwardPick ? 'Make reserve' : 'Make pick face'}
                </Button>
              </TD>
            </TR>
          ))}
        </TBody>
      </Table>
    </Panel>
  );
}
