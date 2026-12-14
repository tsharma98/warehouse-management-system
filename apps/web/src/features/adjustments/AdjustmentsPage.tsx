import { adjustmentHistorySchema, adjustmentResolvedSchema, balanceListSchema, movementListSchema, type Balance, type Movement } from '@wms/contracts';
import { useQuery } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { CommandDialog } from '@/components/command-dialog';
import { Field } from '@/components/field';
import { Icon } from '@/components/icons';
import { Badge, Code, ErrorMessage, Loading, Notice, PageHeader, Panel } from '@/components/page';
import { PendingBanner } from '@/components/pending-banner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { EmptyRow, NumTD, Table, TBody, TD, TH, THead, TR } from '@/components/ui/table';
import { useAllLocations, useSkus, warehouseKey, warehousePath } from '@/features/setup/data';
import { formatDateTime } from '@/features/tasks/data';
import { apiRequest } from '@/lib/api';
import { useCommand } from '@/lib/command';
import { CONDITION_LABELS } from '@/lib/labels';
import { readAll, type FullList } from '@/lib/read-all';
import { useAdjustmentCommand, type AdjustmentCommand } from './useAdjustmentCommand';

/** Verified physical gains and losses, the reconciliations they require, and their history. */
export function AdjustmentsPage({ warehouseId, userId, timezone }: { warehouseId: string; userId: string; timezone?: string }) {
  const base = warehousePath(warehouseId);
  const history = useQuery({ queryKey: [...warehouseKey(warehouseId), 'adjustments'], queryFn: () => apiRequest(`${base}/inventory/adjustments`, { schema: adjustmentHistorySchema }) });
  const change = useAdjustmentCommand(warehouseId, userId);
  const [open, setOpen] = useState(false);
  const [notice, setNotice] = useState<{ text: string; warn: boolean } | null>(null);
  const recover = async (action: () => Promise<unknown>) => {
    setOpen(false);
    if (await action()) setNotice({ text: 'Pending confirmation resolved.', warn: false });
  };
  const cases = history.data?.exceptions ?? [];

  return (
    <div className="space-y-5">
      <PageHeader
        title="Adjustments"
        description="Verified physical gains and losses, each with a reason. A loss also shows any order left without stock."
        actions={
          <Button
            type="button"
            disabled={change.pending !== null}
            onClick={() => {
              setNotice(null);
              change.dismissError();
              setOpen(true);
            }}
          >
            <Icon name="plus" />
            New adjustment
          </Button>
        }
      />
      {change.pending && (change.unresolved || !open) ? (
        <PendingBanner
          label={change.pending.label}
          state={change.state}
          busy={change.busy}
          error={change.error}
          retryLabel="Retry pending confirmation"
          onRetry={() => void recover(change.retry)}
          onCheck={() => void recover(change.check)}
          onDiscard={() => {
            setOpen(false);
            change.discard();
          }}
        >
          <p>Do not repeat the physical action.</p>
        </PendingBanner>
      ) : null}
      {change.rejected && !open ? <ErrorMessage error={change.error} /> : null}
      {notice ? (
        <Notice tone={notice.warn ? 'warn' : 'good'} role="status">
          <p>{notice.text}</p>
        </Notice>
      ) : null}
      {open && !change.unresolved ? (
        <AdjustmentDialog
          warehouseId={warehouseId}
          command={change}
          onClose={() => setOpen(false)}
          onRecorded={(frozen) => {
            setOpen(false);
            setNotice({ text: frozen ? 'Recorded; physical reconciliation is required.' : 'Adjustment recorded.', warn: frozen });
          }}
        />
      ) : null}

      {history.isPending ? <Loading /> : null}
      {history.isError ? <ErrorMessage error={history.error} onRetry={() => void history.refetch()} /> : null}
      {history.data ? (
        <>
          <section aria-label="Physical reconciliation" className="space-y-3">
            <div className="space-y-0.5">
              <h2 className="text-sm font-semibold">Physical reconciliation</h2>
              <p className="max-w-3xl text-[0.8125rem] text-muted-foreground">Frozen stock waits for a verified count. Resolve started work on it under Tasks first. Closing a case never reverses a physical movement.</p>
            </div>
            {cases.length === 0 ? <p className="text-sm">Nothing to reconcile.</p> : null}
            <div className="grid gap-3 xl:grid-cols-2">
              {cases.map((item) => (
                <ReconciliationForm key={item.id} warehouseId={warehouseId} exceptionId={item.id} balance={item.balance} />
              ))}
            </div>
          </section>
          <History warehouseId={warehouseId} timezone={timezone} items={history.data.items} />
        </>
      ) : null}
    </div>
  );
}

type Item = ReturnType<typeof adjustmentHistorySchema.parse>['items'][number];

/** The history endpoint has only type, quantity, reason and cost; where and by whom comes from the movement ledger. */
function History({ warehouseId, timezone, items }: { warehouseId: string; timezone?: string; items: Item[] }) {
  const ledger = (type: 'ADJUSTMENT_LOSS' | 'ADJUSTMENT_GAIN') => ({
    queryKey: [...warehouseKey(warehouseId), 'inventory', 'movements', { type, limit: 200 }],
    queryFn: () => apiRequest(`${warehousePath(warehouseId)}/inventory/movements?type=${type}&limit=200`, { schema: movementListSchema }),
  });
  const losses = useQuery(ledger('ADJUSTMENT_LOSS'));
  const gains = useQuery(ledger('ADJUSTMENT_GAIN'));
  const movements = new Map<string, Movement>([...(losses.data?.items ?? []), ...(gains.data?.items ?? [])].map((movement) => [movement.id, movement]));
  return (
    <Panel title="Adjustment history" flush>
      <Table flush aria-label="Adjustment history">
        <THead>
          <TR>
            <TH>Recorded</TH>
            <TH>Type</TH>
            <TH>SKU</TH>
            <TH>Location</TH>
            <TH className="text-right">Quantity</TH>
            <TH>Reason</TH>
            <TH className="text-right">Unit cost then</TH>
            <TH>By</TH>
          </TR>
        </THead>
        <TBody>
          {items.length === 0 ? <EmptyRow colSpan={8}>No adjustments recorded.</EmptyRow> : null}
          {items.map((item) => {
            const movement = movements.get(item.id);
            const loss = item.type === 'ADJUSTMENT_LOSS';
            return (
              <TR key={item.id}>
                <TD className="whitespace-nowrap">{formatDateTime(movement?.createdAt ?? null, timezone)}</TD>
                <TD>
                  <Badge tone={loss ? 'bad' : 'good'}>{loss ? 'Loss' : 'Gain'}</Badge>
                </TD>
                <TD className="font-mono">{movement?.skuCode ?? '—'}</TD>
                <TD className="font-mono">{(movement?.source ?? movement?.destination)?.locationCode ?? '—'}</TD>
                <NumTD className="font-medium">
                  {loss ? '−' : '+'}
                  {item.quantity}
                </NumTD>
                <TD className="max-w-md break-words">{item.reason}</TD>
                <NumTD>{item.unit_cost_snapshot ?? <span className="text-amber-800">Unknown</span>}</NumTD>
                <TD>{movement?.actor.displayName ?? '—'}</TD>
              </TR>
            );
          })}
        </TBody>
      </Table>
    </Panel>
  );
}

/** Names a list that is longer than the form can read; empty when everything is listed. */
const partOf = (list: FullList<unknown> | undefined, what: string): string => (list && !list.complete ? `Only ${list.items.length} of ${list.total} ${what} are listed. ` : '');

function AdjustmentDialog({ warehouseId, command, onClose, onRecorded }: { warehouseId: string; command: AdjustmentCommand; onClose: () => void; onRecorded: (frozen: boolean) => void }) {
  const base = warehousePath(warehouseId);
  const key = warehouseKey(warehouseId);
  const balances = useQuery({ queryKey: [...key, 'adjustment-balances'], queryFn: () => readAll(`${base}/inventory/balances`, balanceListSchema) });
  const locations = useAllLocations(warehouseId);
  const skus = useSkus(warehouseId, { active: true, limit: 200, offset: 0 });
  const [direction, setDirection] = useState<'LOSS' | 'GAIN'>('LOSS');
  /** The balance as it was when the manager chose it: a later change must be refused, not adopted. */
  const [baseline, setBaseline] = useState<Balance | null>(null);
  const [quantity, setQuantity] = useState('1');
  const [reason, setReason] = useState('');
  const [skuId, setSkuId] = useState('');
  const [locationId, setLocationId] = useState('');
  const [batch, setBatch] = useState('');
  const [expiry, setExpiry] = useState('');
  const [received, setReceived] = useState('');
  const [discovered, setDiscovered] = useState('');

  function submit() {
    let body: unknown;
    if (direction === 'LOSS') {
      if (!baseline) return;
      body = { balanceId: baseline.id, expectedVersion: baseline.version, quantity: Number(quantity), reason };
    } else {
      body = { skuId, locationId, quantity: Number(quantity), reason, batchCode: batch || null, expiryDate: expiry || null, receivedAt: received ? new Date(received).toISOString() : null, discoveredAt: new Date(discovered).toISOString() };
    }
    void command
      .run({ method: 'POST', path: `${base}/inventory/adjustments/${direction.toLowerCase()}`, body }, `Physical ${direction.toLowerCase()} of ${quantity} units`)
      .then((result) => (result ? onRecorded(result.frozen) : undefined));
  }

  return (
    <CommandDialog nativeValidation title="New adjustment" description="Only for a difference you verified physically." submitLabel="Record adjustment" danger={direction === 'LOSS'} command={command.dialog} onClose={onClose} onSubmit={submit}>
      {[balances, locations, skus].map((query, index) => (query.isError ? <ErrorMessage key={index} error={query.error} onRetry={() => void query.refetch()} /> : null))}
      <Field id="adjustment-type" label="Adjustment type">
        <Select id="adjustment-type" value={direction} onChange={(event) => setDirection(event.target.value as typeof direction)}>
          <option value="LOSS">Physical loss</option>
          <option value="GAIN">Physical gain</option>
        </Select>
      </Field>
      {direction === 'LOSS' ? (
        <div className="space-y-2">
          <Field id="adjustment-balance" label="Verified balance" hint={`${partOf(balances.data, 'balances')}Keeps the version you chose. If the stock changes meanwhile, the adjustment is refused: reload, verify and choose again.`}>
            <Select id="adjustment-balance" required value={baseline?.id ?? ''} onChange={(event) => setBaseline(balances.data?.items.find((item) => item.id === event.target.value) ?? null)}>
              <option value="">Choose verified balance</option>
              {balances.data?.items.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.skuCode} · {item.locationCode} · {item.batchCode ?? 'no batch'} · {CONDITION_LABELS[item.condition]} · {item.quantity} units
                </option>
              ))}
            </Select>
          </Field>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => {
              setBaseline(null);
              void balances.refetch();
            }}
          >
            <Icon name="refresh" />
            Reload balances
          </Button>
        </div>
      ) : (
        <>
          <Field id="adjustment-sku" label="Adjustment SKU">
            <Select id="adjustment-sku" required value={skuId} onChange={(event) => setSkuId(event.target.value)}>
              <option value="">Choose SKU</option>
              {skus.data?.items.map((sku) => (
                <option key={sku.id} value={sku.id}>
                  {sku.code} · {sku.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field id="adjustment-location" label="Actual location" hint={partOf(locations.data, 'locations') || undefined}>
            <Select id="adjustment-location" required value={locationId} onChange={(event) => setLocationId(event.target.value)}>
              <option value="">Choose location</option>
              {locations.data?.items.map((location) => (
                <option key={location.id} value={location.id}>
                  {location.code}
                </option>
              ))}
            </Select>
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field id="adjustment-batch" label="Adjustment batch" hint="If the SKU is batch tracked">
              <Input id="adjustment-batch" value={batch} onChange={(event) => setBatch(event.target.value)} />
            </Field>
            <Field id="adjustment-expiry" label="Verified expiry" hint="If the SKU is expiry tracked">
              <Input id="adjustment-expiry" type="date" value={expiry} onChange={(event) => setExpiry(event.target.value)} />
            </Field>
          </div>
          <Field id="adjustment-discovered" label="Actual discovery time">
            <Input id="adjustment-discovered" required type="datetime-local" value={discovered} onChange={(event) => setDiscovered(event.target.value)} />
          </Field>
          <Field id="adjustment-received" label="Verified receipt time" hint="Leave blank when unknown.">
            <Input id="adjustment-received" type="datetime-local" value={received} onChange={(event) => setReceived(event.target.value)} />
          </Field>
        </>
      )}
      <Field id="adjustment-quantity" label="Adjustment quantity" hint={direction === 'LOSS' && baseline ? `${baseline.quantity} recorded there` : undefined}>
        <Input id="adjustment-quantity" type="number" min="1" step="1" required value={quantity} onChange={(event) => setQuantity(event.target.value)} />
      </Field>
      <Field id="adjustment-reason" label="Adjustment reason">
        <Input id="adjustment-reason" required value={reason} onChange={(event) => setReason(event.target.value)} />
      </Field>
    </CommandDialog>
  );
}

function ReconciliationForm({ warehouseId, exceptionId, balance }: { warehouseId: string; exceptionId: string; balance: Pick<Balance, 'id' | 'version' | 'quantity' | 'skuCode' | 'locationCode' | 'condition'> }) {
  const command = useCommand(adjustmentResolvedSchema, warehouseKey(warehouseId));
  // The version the count was made against; only an explicit choice moves it to a newer one.
  const [version, setVersion] = useState(balance.version);
  const [count, setCount] = useState(String(balance.quantity));
  const [reason, setReason] = useState('');
  const outdated = version !== balance.version;
  function submit(event: FormEvent) {
    event.preventDefault();
    command.mutate({ method: 'POST', path: `${warehousePath(warehouseId)}/inventory/adjustments/reconcile`, body: { exceptionId, balanceId: balance.id, expectedVersion: version, observedQuantity: Number(count), reason } });
  }
  return (
    <form aria-label={`Reconcile ${balance.skuCode} at ${balance.locationCode}`} className="space-y-4 rounded-lg border border-l-4 border-l-amber-400 bg-card p-4 shadow-xs" onSubmit={submit}>
      <div className="flex flex-wrap items-baseline justify-between gap-2 text-sm">
        <p className="font-medium">
          <Code>{balance.skuCode}</Code> at <Code>{balance.locationCode}</Code>
        </p>
        <p className="text-muted-foreground">
          {CONDITION_LABELS[balance.condition]} · recorded <span className="font-semibold text-foreground">{balance.quantity}</span> units
        </p>
      </div>
      <div className="grid gap-4 sm:grid-cols-[10rem_1fr]">
        <Field id={`count-${exceptionId}`} label="Verified source count">
          <Input id={`count-${exceptionId}`} type="number" min="0" step="1" required value={count} onChange={(event) => setCount(event.target.value)} />
        </Field>
        <Field id={`reason-${exceptionId}`} label="Reconciliation reason">
          <Input id={`reason-${exceptionId}`} required value={reason} onChange={(event) => setReason(event.target.value)} />
        </Field>
      </div>
      <p className={`text-xs ${outdated ? 'font-medium text-amber-800' : 'text-muted-foreground'}`}>
        {outdated ? 'The recorded stock changed since this form was filled in. Count again, then use the latest balance.' : 'If the count differs from the record, record an adjustment first.'}
      </p>
      {command.error ? <ErrorMessage error={command.error} /> : null}
      <div className="flex flex-wrap gap-2">
        <Button disabled={command.isPending}>Confirm verified source quantity</Button>
        <Button
          type="button"
          variant="outline"
          onClick={() => {
            setVersion(balance.version);
            setCount(String(balance.quantity));
          }}
        >
          Use latest recorded balance
        </Button>
      </div>
    </form>
  );
}
