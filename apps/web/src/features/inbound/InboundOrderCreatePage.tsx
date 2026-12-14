import { createInboundOrderSchema, inboundOrderSummarySchema } from '@wms/contracts';
import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router';
import { Field } from '@/components/field';
import { Icon } from '@/components/icons';
import { ErrorMessage, PageHeader } from '@/components/page';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { useCommand } from '@/lib/command';
import { fieldErrors, wholeNumber } from '@/lib/form-values';
import { useInventorySummary } from '../inventory/data';
import { useLocations, useSkus, warehouseKey, warehousePath } from '../setup/data';
import { AssigneeSelect } from '../tasks/AssigneeSelect';

interface LineDraft {
  skuId: string;
  quantity: string;
}

/**
 * New inbound expectation: a receiving location, one line per SKU and the worker who will receive
 * it. The server checks that the dock can take the expected quantities (pending incoming claims).
 */
export function InboundOrderCreatePage({ warehouseId }: { warehouseId: string }) {
  const navigate = useNavigate();
  const docks = useLocations(warehouseId, { type: 'RECEIVING', active: true, limit: 200, offset: 0 });
  const skus = useSkus(warehouseId, { active: true, limit: 200, offset: 0 });
  const [code, setCode] = useState('');
  // Today in the warehouse, from the server: not this device's date, and not UTC. Null: not chosen yet.
  const businessDate = useInventorySummary(warehouseId);
  const [chosenDate, setChosenDate] = useState<string | null>(null);
  const expectedDate = chosenDate ?? businessDate.data?.businessDate ?? '';
  const [dock, setDock] = useState('');
  const [assignee, setAssignee] = useState('');
  const [lines, setLines] = useState<LineDraft[]>([{ skuId: '', quantity: '' }]);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const create = useCommand(inboundOrderSummarySchema, warehouseKey(warehouseId));

  const setLine = (index: number, change: Partial<LineDraft>) => setLines((current) => current.map((line, i) => (i === index ? { ...line, ...change } : line)));

  function submit(event: FormEvent) {
    event.preventDefault();
    const parsed = createInboundOrderSchema.safeParse({
      code,
      expectedDate,
      receivingLocationId: dock,
      receiptAssigneeUserId: assignee || null,
      lines: lines.map((line) => ({ skuId: line.skuId, expectedQuantity: wholeNumber(line.quantity) ?? Number.NaN })),
    });
    if (!parsed.success) {
      const lineErrors: Record<string, string> = {};
      for (const issue of parsed.error.issues) {
        if (issue.path[0] === 'lines' && typeof issue.path[1] === 'number') lineErrors[`line-${issue.path[1]}`] ??= issue.message;
      }
      return setErrors({ ...fieldErrors(parsed.error.issues), ...lineErrors });
    }
    setErrors({});
    create.mutate(
      { method: 'POST', path: `${warehousePath(warehouseId)}/inbound-orders`, body: parsed.data },
      { onSuccess: (order) => void navigate(`/manager/inbound/${order.id}`) },
    );
  }

  return (
    <div className="max-w-3xl space-y-5">
      <PageHeader back={{ to: '/manager/inbound', label: 'Inbound' }} title="New inbound expectation" description="What is expected, where it will be received and who receives it." />
      <form onSubmit={submit} className="space-y-5 rounded-lg border bg-card p-5 shadow-xs" noValidate>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field id="inbound-code" label="Reference code" hint="Supplier delivery or ASN number, e.g. PO-1001" error={errors.code}>
            <Input id="inbound-code" value={code} onChange={(e) => setCode(e.target.value)} />
          </Field>
          <Field id="inbound-date" label="Expected date" hint={businessDate.data ? `Today in the warehouse: ${businessDate.data.businessDate}` : businessDate.isError ? 'The date of the warehouse could not be read. Enter the date yourself.' : undefined} error={errors.expectedDate}>
            <Input id="inbound-date" type="date" value={expectedDate} onChange={(e) => setChosenDate(e.target.value)} />
          </Field>
          <Field id="inbound-dock" label="Receiving location" error={errors.receivingLocationId}>
            <Select id="inbound-dock" value={dock} onChange={(e) => setDock(e.target.value)}>
              <option value="">Choose…</option>
              {docks.data?.items
                .filter((location) => !location.blocked)
                .map((location) => (
                  <option key={location.id} value={location.id}>
                    {location.code}
                  </option>
                ))}
            </Select>
          </Field>
          <Field id="inbound-assignee" label="Received by" hint="Can be assigned later from Tasks" error={errors.receiptAssigneeUserId}>
            <AssigneeSelect id="inbound-assignee" warehouseId={warehouseId} value={assignee} onValueChange={setAssignee} />
          </Field>
        </div>
        <fieldset className="space-y-3">
          <legend className="text-sm font-semibold">Expected lines</legend>
          {errors.lines ? <p className="text-xs text-destructive">{errors.lines}</p> : null}
          {lines.map((line, index) => (
            <div key={index} className="grid grid-cols-[1fr_6rem_auto] sm:grid-cols-[1fr_8rem_auto] items-start gap-2">
              <div>
                <Select aria-label={`SKU of line ${index + 1}`} value={line.skuId} onChange={(e) => setLine(index, { skuId: e.target.value })}>
                  <option value="">Choose SKU…</option>
                  {skus.data?.items.map((sku) => (
                    <option key={sku.id} value={sku.id}>
                      {sku.code} · {sku.name}
                    </option>
                  ))}
                </Select>
                {errors[`line-${index}`] ? <p className="mt-1 text-xs text-destructive">{errors[`line-${index}`]}</p> : null}
              </div>
              <Input aria-label={`Expected quantity of line ${index + 1}`} inputMode="numeric" placeholder="Qty" value={line.quantity} onChange={(e) => setLine(index, { quantity: e.target.value })} />
              <Button type="button" variant="ghost" disabled={lines.length === 1} onClick={() => setLines((current) => current.filter((_, i) => i !== index))} aria-label={`Remove line ${index + 1}`}>
                Remove
              </Button>
            </div>
          ))}
          <Button type="button" variant="outline" size="sm" onClick={() => setLines((current) => [...current, { skuId: '', quantity: '' }])}>
            <Icon name="plus" />
            Add line
          </Button>
        </fieldset>
        {create.isError ? <ErrorMessage error={create.error} /> : null}
        <div className="flex gap-2 border-t pt-4">
          <Button type="submit" disabled={create.isPending}>
            Create expectation
          </Button>
          <Button asChild variant="ghost">
            <Link to="/manager/inbound">Cancel</Link>
          </Button>
        </div>
      </form>
    </div>
  );
}
