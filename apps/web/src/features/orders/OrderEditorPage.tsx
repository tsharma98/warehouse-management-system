import { createOrderSchema, editOrderSchema, orderSchema, type Order } from '@wms/contracts';
import { useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { Icon } from '@/components/icons';
import { Field } from '@/components/field';
import { ErrorMessage, isStale, Loading, NewerVersionNotice, Notice, PageHeader, Panel, textLink } from '@/components/page';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { useCommand } from '@/lib/command';
import { fieldErrors, wholeNumber } from '@/lib/form-values';
import { useInventorySummary } from '../inventory/data';
import { useEditBaseline, useSkus, warehouseKey, warehousePath } from '../setup/data';
import { useOrder } from './data';

/** Create (`/new`) an order or edit (`/:orderId/edit`) the lines of one that is not allocated yet. */
export function OrderEditorPage({ warehouseId }: { warehouseId: string }) {
  const { orderId } = useParams();
  const order = useOrder(warehouseId, orderId);
  // Start from a fresh read, not from what another page cached.
  const latest = order.isFetchedAfterMount ? order.data : undefined;
  const edit = useEditBaseline(latest);
  if (orderId && !order.isFetchedAfterMount) return <Loading />;
  if (order.isError) return <ErrorMessage error={order.error} onRetry={() => void order.refetch()} />;
  // The form edits the version it started from; only Reload (after a conflict) moves to the latest.
  return (
    <OrderForm
      key={edit.baseline ? `${edit.baseline.id}:${edit.baseline.version}` : 'new'}
      warehouseId={warehouseId}
      initial={edit.baseline}
      latest={latest}
      onReload={() => void order.refetch().then(({ data }) => data && edit.reset(data))}
    />
  );
}

interface LineDraft {
  skuId: string;
  quantity: string;
}
const EMPTY_LINE: LineDraft = { skuId: '', quantity: '1' };

function OrderForm({ warehouseId, initial, latest, onReload }: { warehouseId: string; initial?: Order; latest?: Order; onReload: () => void }) {
  const navigate = useNavigate();
  const skus = useSkus(warehouseId, { active: true, limit: 200, offset: 0 });
  const stock = useInventorySummary(warehouseId);
  const save = useCommand(orderSchema, warehouseKey(warehouseId));
  const [code, setCode] = useState('');
  const [lines, setLines] = useState<LineDraft[]>(() => initial?.lines.map((line) => ({ skuId: line.skuId, quantity: String(line.quantity) })) ?? [EMPTY_LINE]);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const back = initial ? `/manager/orders/${initial.id}` : '/manager/orders';

  const setLine = (index: number, change: Partial<LineDraft>) => setLines((current) => current.map((line, i) => (i === index ? { ...line, ...change } : line)));
  const availableOf = (skuId: string) => stock.data?.skus.find((sku) => sku.skuId === skuId)?.available;

  function submit(event: FormEvent) {
    event.preventDefault();
    const items = lines.map((line) => ({ skuId: line.skuId, quantity: wholeNumber(line.quantity) ?? Number.NaN }));
    const parsed = initial ? editOrderSchema.safeParse({ expectedVersion: initial.version, lines: items }) : createOrderSchema.safeParse({ code, lines: items });
    if (!parsed.success) {
      const found = fieldErrors(parsed.error.issues);
      for (const index of lines.keys()) {
        if (found[`lines.${index}.skuId`]) found[`lines.${index}.skuId`] = 'Choose a SKU.';
        if (found[`lines.${index}.quantity`]) found[`lines.${index}.quantity`] = 'Enter a whole number of at least 1.';
      }
      if (found.code) found.code = 'Use letters, digits, dot, dash or underscore (up to 64 characters).';
      return setErrors(found);
    }
    setErrors({});
    save.mutate(
      initial
        ? { method: 'PUT', path: `${warehousePath(warehouseId)}/orders/${initial.id}/lines`, body: parsed.data }
        : { method: 'POST', path: `${warehousePath(warehouseId)}/orders`, body: parsed.data },
      { onSuccess: (order) => void navigate(`/manager/orders/${order.id}`) },
    );
  }

  return (
    <div className="max-w-3xl space-y-5">
      <PageHeader
        title={initial ? `Edit ${initial.code}` : 'New order'}
        description={initial ? `Editing version ${initial.version}. If someone changes the order meanwhile, saving is refused until you reload.` : 'Saving records the demand. Stock is reserved in the next step, when you allocate the order.'}
        back={{ to: back, label: initial ? initial.code : 'Orders' }}
      />
      {initial && latest && latest.version !== initial.version ? <NewerVersionNotice what="order" onReload={onReload} /> : null}
      {skus.data?.items.length === 0 ? (
        <Notice tone="info">
          <p>
            There are no active SKUs to order yet.{' '}
            <Link className={textLink} to="/manager/setup/skus/new">
              Create a SKU
            </Link>
          </p>
        </Notice>
      ) : null}
      <form onSubmit={submit} noValidate className="space-y-5">
        <Panel title="Order">
          <div className="space-y-5">
            {initial ? null : (
              <div className="sm:max-w-xs">
                <Field id="order-code" label="Order code" hint="Unique in this warehouse, e.g. SO-1001" error={errors.code}>
                  <Input id="order-code" className="font-mono uppercase" autoComplete="off" value={code} onChange={(e) => setCode(e.target.value)} />
                </Field>
              </div>
            )}
            <fieldset className="space-y-3">
              <legend className="text-sm font-semibold">Lines</legend>
              {errors.lines ? <p className="text-xs font-medium text-destructive">{errors.lines}</p> : null}
              {lines.map((line, index) => {
                const available = availableOf(line.skuId);
                const lineError = errors[`lines.${index}.skuId`] ?? errors[`lines.${index}.quantity`];
                return (
                  <div key={index} className="grid grid-cols-[1fr_6rem_auto] items-end gap-2">
                    <div className="space-y-1.5">
                      <Label htmlFor={`order-sku-${index}`}>SKU {index + 1}</Label>
                      <Select id={`order-sku-${index}`} value={line.skuId} aria-invalid={Boolean(errors[`lines.${index}.skuId`])} onChange={(e) => setLine(index, { skuId: e.target.value })}>
                        <option value="">Choose SKU…</option>
                        {skus.data?.items.map((sku) => (
                          <option key={sku.id} value={sku.id}>
                            {sku.code} · {sku.name}
                          </option>
                        ))}
                      </Select>
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor={`order-quantity-${index}`}>Quantity {index + 1}</Label>
                      <Input id={`order-quantity-${index}`} inputMode="numeric" className="text-right tabular-nums" value={line.quantity} aria-invalid={Boolean(errors[`lines.${index}.quantity`])} onChange={(e) => setLine(index, { quantity: e.target.value })} />
                    </div>
                    <Button type="button" variant="ghost" size="icon" disabled={lines.length === 1} aria-label={`Remove line ${index + 1}`} onClick={() => setLines((current) => current.filter((_, i) => i !== index))}>
                      <Icon name="close" />
                    </Button>
                    {lineError || available !== undefined ? (
                      <p className={lineError ? 'col-span-3 text-xs font-medium text-destructive' : 'col-span-3 text-xs text-muted-foreground'}>{lineError ?? `${available} available to reserve now`}</p>
                    ) : null}
                  </div>
                );
              })}
              <Button type="button" variant="outline" size="sm" onClick={() => setLines((current) => [...current, EMPTY_LINE])}>
                <Icon name="plus" />
                Add line
              </Button>
            </fieldset>
          </div>
        </Panel>
        {save.isError ? <ErrorMessage error={save.error} onRetry={isStale(save.error) ? onReload : undefined} /> : null}
        <div className="flex gap-2">
          <Button type="submit" disabled={save.isPending}>
            {save.isPending ? 'Saving…' : 'Save order'}
          </Button>
          <Button asChild variant="ghost">
            <Link to={back}>Cancel</Link>
          </Button>
        </div>
      </form>
    </div>
  );
}
