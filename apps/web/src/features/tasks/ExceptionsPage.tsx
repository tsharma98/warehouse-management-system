import {
  exceptionSchema,
  identifyGoodsSchema,
  removeStockSchema,
  removeUnidentifiedSchema,
  resolveExceptionSchema,
  type WarehouseException,
} from '@wms/contracts';
import { useState, type FormEvent, type ReactNode } from 'react';
import { Link } from 'react-router';
import { Field } from '@/components/field';
import { Badge, ErrorMessage, Loading, PageHeader, Pager } from '@/components/page';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { useCommand } from '@/lib/command';
import { fieldErrors, optionalText, wholeNumber } from '@/lib/form-values';
import { useSkus, warehouseKey, warehousePath } from '../setup/data';
import { CONDITION_LABELS, EXCEPTION_TYPE_LABELS, formatDateTime, TASK_TYPE_LABELS, useExceptions } from './data';

const PAGE = 50;
/** Results these forms do not read (the page refreshes from the server). */
const ANY_RESULT = { parse: (value: unknown) => value };

/**
 * Manager exception queue (BP-12–BP-15): resume a paused task, acknowledge unexpected goods, remove
 * restricted goods, and identify or remove unidentified goods. Nothing here makes stock eligible.
 */
export function ExceptionsPage({ warehouseId, timezone }: { warehouseId: string; timezone?: string }) {
  const [status, setStatus] = useState<'OPEN' | 'RESOLVED' | ''>('OPEN');
  const [offset, setOffset] = useState(0);
  const exceptions = useExceptions(warehouseId, { status: status || undefined, limit: PAGE, offset });
  return (
    <div className="space-y-6">
      <PageHeader
        title="Exceptions"
        description="Reported problems and goods held apart. Unidentified goods stay in restricted custody (counted in location occupancy) until every unit is identified or removed."
      />
      <Select aria-label="Status" className="w-48" value={status} onChange={(e) => { setStatus(e.target.value as 'OPEN' | 'RESOLVED' | ''); setOffset(0); }}>
        <option value="OPEN">Open</option>
        <option value="RESOLVED">Resolved</option>
        <option value="">All</option>
      </Select>
      {exceptions.isPending ? <Loading /> : null}
      {exceptions.isError ? <ErrorMessage error={exceptions.error} onRetry={() => void exceptions.refetch()} /> : null}
      {exceptions.data ? (
        <>
          {exceptions.data.items.length === 0 ? <p className="text-sm text-muted-foreground">No exceptions.</p> : null}
          <ul className="space-y-3" aria-label="Exceptions">
            {exceptions.data.items.map((exception) => (
              <ExceptionCard key={exception.id} warehouseId={warehouseId} exception={exception} timezone={timezone} />
            ))}
          </ul>
          <Pager limit={PAGE} offset={offset} total={exceptions.data.page.total} onChange={setOffset} />
        </>
      ) : null}
    </div>
  );
}

const describe = (value: unknown): string | null => (typeof value === 'string' && value.length > 0 ? value : null);
/** A recorded scalar for display; anything else shows nothing. */
const show = (value: unknown): string => (typeof value === 'string' || typeof value === 'number' ? String(value) : '');

export function ExceptionCard({ warehouseId, exception, timezone }: { warehouseId: string; exception: WarehouseException; timezone?: string }) {
  const observed = exception.observed ?? {};
  const note = describe(observed.note) ?? describe(observed.description);
  const open = exception.status === 'OPEN';
  return (
    <li className="space-y-3 rounded-lg border bg-card p-4" data-exception={exception.id}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="space-y-1">
          <p className="font-semibold">
            {EXCEPTION_TYPE_LABELS[exception.type] ?? exception.type}
            {exception.inboundOrder ? (
              <>
                {' · '}
                <Link className="font-mono underline-offset-4 hover:underline" to={`/manager/inbound/${exception.inboundOrder.id}`}>
                  {exception.inboundOrder.code}
                </Link>
              </>
            ) : null}
          </p>
          <p className="text-xs text-muted-foreground">
            Reported {formatDateTime(exception.createdAt, timezone)}
            {exception.task ? ` · ${TASK_TYPE_LABELS[exception.task.type]} task` : ''}
            {exception.location ? ` · at ${exception.location.code}` : ''}
          </p>
        </div>
        <Badge tone={open ? 'warn' : 'good'}>{open ? 'Open' : 'Resolved'}</Badge>
      </div>
      <dl className="grid grid-cols-[9rem_1fr] gap-y-1 text-sm">
        {note ? (
          <>
            <dt className="text-muted-foreground">Report</dt>
            <dd>“{note}”</dd>
          </>
        ) : null}
        {typeof observed.disposition === 'string' ? (
          <>
            <dt className="text-muted-foreground">Observed</dt>
            <dd>
              {show(observed.quantity)} units · {observed.disposition === 'NOT_ACCEPTED' ? 'refused' : observed.disposition === 'ACCEPTED' ? 'taken in' : 'unidentified'}
              {describe(observed.skuCode) ? ` · ${show(observed.skuCode)}` : ''}
              {Array.isArray(observed.identifiers) && observed.identifiers.length > 0 ? ` · codes ${observed.identifiers.join(', ')}` : ''}
            </dd>
          </>
        ) : null}
        {typeof observed.observedQuantity === 'number' ? (
          <>
            <dt className="text-muted-foreground">Units found</dt>
            <dd>{observed.observedQuantity}</dd>
          </>
        ) : null}
        {exception.balance ? (
          <>
            <dt className="text-muted-foreground">Held stock</dt>
            <dd>
              {exception.balance.quantity} × <span className="font-mono">{exception.balance.skuCode}</span> · {CONDITION_LABELS[exception.balance.condition]} at{' '}
              <span className="font-mono">{exception.balance.locationCode}</span>
            </dd>
          </>
        ) : null}
        {exception.unidentified ? (
          <>
            <dt className="text-muted-foreground">Unidentified units</dt>
            <dd>
              <span className="font-semibold">{exception.unidentified.remaining}</span> remaining of {exception.unidentified.quantity} ·{' '}
              {exception.unidentified.identified} identified · {exception.unidentified.removed} removed · arrived {formatDateTime(exception.arrivalAt, timezone)}
            </dd>
          </>
        ) : null}
        {exception.resolution ? (
          <>
            <dt className="text-muted-foreground">Resolution</dt>
            <dd>
              {show(exception.resolution.outcome)}
              {describe(exception.resolution.reason) ? ` · “${show(exception.resolution.reason)}”` : ''}
              {exception.resolvedBy ? ` · ${exception.resolvedBy.displayName}, ${formatDateTime(exception.resolvedAt, timezone)}` : ''}
            </dd>
          </>
        ) : null}
      </dl>
      {open ? <ExceptionActions warehouseId={warehouseId} exception={exception} /> : null}
    </li>
  );
}

type Action = 'resume' | 'acknowledge' | 'remove-stock' | 'identify' | 'remove-unidentified';

function ExceptionActions({ warehouseId, exception }: { warehouseId: string; exception: WarehouseException }) {
  const [action, setAction] = useState<Action | null>(null);
  if (exception.outboundOrder) return <Link className="underline" to={`/manager/orders?order=${exception.outboundOrder.id}`}>Verify order {exception.outboundOrder.code} and reconcile outbound work</Link>;
  if (exception.type === 'ADJUSTMENT_RECONCILIATION') return <Link className="underline" to="/manager/adjustments">Count the stock and reconcile it in Adjustments</Link>;
  const available: [Action, string][] = [];
  if (exception.type === 'TASK_DISCREPANCY') available.push(['resume', 'Resume task']);
  if (exception.type === 'UNEXPECTED_GOODS') {
    if (exception.balance && exception.balance.quantity > 0) available.push(['remove-stock', 'Remove goods']);
    available.push(['acknowledge', 'Acknowledge']);
  }
  if (exception.type === 'UNIDENTIFIED_GOODS') available.push(['identify', 'Identify units'], ['remove-unidentified', 'Remove units']);
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        {available.map(([id, label]) => (
          <Button key={id} type="button" size="sm" variant={action === id ? 'default' : 'outline'} onClick={() => setAction(action === id ? null : id)}>
            {label}
          </Button>
        ))}
      </div>
      {exception.type === 'TASK_DISCREPANCY' ? (
        <p className="text-xs text-muted-foreground">To stop the task instead, close it short from Tasks (the remainder is closed and its claim released).</p>
      ) : null}
      {action === 'resume' || action === 'acknowledge' ? (
        <ResolveForm warehouseId={warehouseId} exception={exception} outcome={action === 'resume' ? 'RESUME' : 'ACKNOWLEDGED'} onDone={() => setAction(null)} />
      ) : null}
      {action === 'remove-stock' && exception.balance ? (
        <QuantityReasonForm
          warehouseId={warehouseId}
          label="Remove from custody"
          path={`/inbound/balances/${exception.balance.id}/remove`}
          max={exception.balance.quantity}
          schema={removeStockSchema}
          onDone={() => setAction(null)}
        />
      ) : null}
      {action === 'remove-unidentified' && exception.unidentified ? (
        <QuantityReasonForm
          warehouseId={warehouseId}
          label="Remove unidentified units"
          path={`/exceptions/${exception.id}/remove-unidentified`}
          max={exception.unidentified.remaining}
          schema={removeUnidentifiedSchema}
          onDone={() => setAction(null)}
        />
      ) : null}
      {action === 'identify' && exception.unidentified ? (
        <IdentifyForm warehouseId={warehouseId} exception={exception} onDone={() => setAction(null)} />
      ) : null}
    </div>
  );
}

function FormRow({ onSubmit, children }: { onSubmit: (event: FormEvent) => void; children: ReactNode }) {
  return (
    <form onSubmit={onSubmit} className="grid gap-3 rounded-md border bg-muted/40 p-3 sm:grid-cols-[repeat(auto-fit,minmax(10rem,1fr))] sm:items-end">
      {children}
    </form>
  );
}

function ResolveForm({ warehouseId, exception, outcome, onDone }: { warehouseId: string; exception: WarehouseException; outcome: 'RESUME' | 'ACKNOWLEDGED'; onDone: () => void }) {
  const [reason, setReason] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const resolve = useCommand(exceptionSchema, warehouseKey(warehouseId));
  function submit(event: FormEvent) {
    event.preventDefault();
    const parsed = resolveExceptionSchema.safeParse({ outcome, reason });
    if (!parsed.success) return setErrors(fieldErrors(parsed.error.issues));
    setErrors({});
    resolve.mutate({ method: 'POST', path: `${warehousePath(warehouseId)}/exceptions/${exception.id}/resolve`, body: parsed.data }, { onSuccess: onDone });
  }
  return (
    <FormRow onSubmit={submit}>
      <Field id={`resolve-${exception.id}`} label="Reason" error={errors.reason}>
        <Input id={`resolve-${exception.id}`} value={reason} onChange={(e) => setReason(e.target.value)} />
      </Field>
      <Button type="submit" disabled={resolve.isPending}>
        {outcome === 'RESUME' ? 'Resume task' : 'Acknowledge'}
      </Button>
      {resolve.isError ? <ErrorMessage error={resolve.error} /> : null}
    </FormRow>
  );
}

function QuantityReasonForm({
  warehouseId,
  label,
  path,
  max,
  schema,
  onDone,
}: {
  warehouseId: string;
  label: string;
  path: string;
  max: number;
  schema: typeof removeStockSchema;
  onDone: () => void;
}) {
  const [quantity, setQuantity] = useState(String(max));
  const [reason, setReason] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const command = useCommand(ANY_RESULT, warehouseKey(warehouseId));
  function submit(event: FormEvent) {
    event.preventDefault();
    const parsed = schema.safeParse({ quantity: wholeNumber(quantity) ?? Number.NaN, reason });
    if (!parsed.success) return setErrors(fieldErrors(parsed.error.issues));
    setErrors({});
    command.mutate({ method: 'POST', path: `${warehousePath(warehouseId)}${path}`, body: parsed.data }, { onSuccess: onDone });
  }
  return (
    <FormRow onSubmit={submit}>
      <Field id={`${path}-quantity`} label={`Quantity (max ${max})`} error={errors.quantity}>
        <Input id={`${path}-quantity`} inputMode="numeric" value={quantity} onChange={(e) => setQuantity(e.target.value)} />
      </Field>
      <Field id={`${path}-reason`} label="Reason (verified removal)" error={errors.reason}>
        <Input id={`${path}-reason`} value={reason} onChange={(e) => setReason(e.target.value)} />
      </Field>
      <Button type="submit" disabled={command.isPending}>
        {label}
      </Button>
      {command.isError ? <ErrorMessage error={command.error} /> : null}
    </FormRow>
  );
}

function IdentifyForm({ warehouseId, exception, onDone }: { warehouseId: string; exception: WarehouseException; onDone: () => void }) {
  const skus = useSkus(warehouseId, { active: true, limit: 200, offset: 0 });
  const [skuId, setSkuId] = useState('');
  const [batch, setBatch] = useState('');
  const [expiry, setExpiry] = useState('');
  const [quantity, setQuantity] = useState(String(exception.unidentified?.remaining ?? ''));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const identify = useCommand(exceptionSchema, warehouseKey(warehouseId));
  const sku = skus.data?.items.find((item) => item.id === skuId);
  function submit(event: FormEvent) {
    event.preventDefault();
    const parsed = identifyGoodsSchema.safeParse({
      skuId,
      batchCode: optionalText(batch)?.toUpperCase() ?? null,
      expiryDate: optionalText(expiry),
      quantity: wholeNumber(quantity) ?? Number.NaN,
    });
    if (!parsed.success) return setErrors(fieldErrors(parsed.error.issues));
    setErrors({});
    identify.mutate({ method: 'POST', path: `${warehousePath(warehouseId)}/exceptions/${exception.id}/identify`, body: parsed.data }, { onSuccess: onDone });
  }
  return (
    <FormRow onSubmit={submit}>
      <Field id={`identify-sku-${exception.id}`} label="SKU" error={errors.skuId}>
        <Select id={`identify-sku-${exception.id}`} value={skuId} onChange={(e) => setSkuId(e.target.value)}>
          <option value="">Choose…</option>
          {skus.data?.items.map((item) => (
            <option key={item.id} value={item.id}>
              {item.code} · {item.name}
            </option>
          ))}
        </Select>
      </Field>
      {sku?.batchTracked ? (
        <Field id={`identify-batch-${exception.id}`} label="Batch" error={errors.batchCode}>
          <Input id={`identify-batch-${exception.id}`} value={batch} onChange={(e) => setBatch(e.target.value)} />
        </Field>
      ) : null}
      {sku?.expiryTracked ? (
        <Field id={`identify-expiry-${exception.id}`} label="Expiry date" error={errors.expiryDate}>
          <Input id={`identify-expiry-${exception.id}`} type="date" value={expiry} onChange={(e) => setExpiry(e.target.value)} />
        </Field>
      ) : null}
      <Field id={`identify-quantity-${exception.id}`} label="Quantity" error={errors.quantity}>
        <Input id={`identify-quantity-${exception.id}`} inputMode="numeric" value={quantity} onChange={(e) => setQuantity(e.target.value)} />
      </Field>
      <Button type="submit" disabled={identify.isPending}>
        Identify (stays restricted)
      </Button>
      {identify.isError ? <ErrorMessage error={identify.error} /> : null}
    </FormRow>
  );
}
