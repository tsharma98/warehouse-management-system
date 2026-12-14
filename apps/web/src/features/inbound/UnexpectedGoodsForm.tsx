import { exceptionSchema, reportUnexpectedGoodsSchema } from '@wms/contracts';
import { useState, type FormEvent } from 'react';
import { Field } from '@/components/field';
import { ErrorMessage } from '@/components/page';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { useCommand } from '@/lib/command';
import { fieldErrors, optionalText, splitList, wholeNumber } from '@/lib/form-values';
import type { usePendingCommand } from '@/lib/pending-command';
import { warehouseKey, warehousePath } from '../setup/data';
import { QuantityField, ScanField } from '@/components/scan-field';

/** Excess or unexpected goods with a delivery (BP-12–BP-14): never received against the line. */
export function UnexpectedGoodsForm({ warehouseId, orderId, skuBatch, taskCommand }: { warehouseId: string; orderId: string; skuBatch: boolean; taskCommand?: ReturnType<typeof usePendingCommand<unknown>> }) {
  const [disposition, setDisposition] = useState<'ACCEPTED' | 'NOT_ACCEPTED' | 'UNIDENTIFIED'>('ACCEPTED');
  const [values, setValues] = useState<Record<string, string>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const report = useCommand(exceptionSchema, warehouseKey(warehouseId));
  const set = (name: string) => (value: string) => setValues((current) => ({ ...current, [name]: value }));
  const text = (name: string) => values[name] ?? '';

  async function submit(event: FormEvent) {
    event.preventDefault();
    const quantity = wholeNumber(text('quantity')) ?? Number.NaN;
    const body =
      disposition === 'ACCEPTED'
        ? { disposition, quantity, skuScan: text('sku'), batchCode: optionalText(text('batch'))?.toUpperCase() ?? null, expiryDate: optionalText(text('expiry')), note: optionalText(text('note')) }
        : disposition === 'NOT_ACCEPTED'
          ? { disposition, quantity, skuScan: optionalText(text('sku')), description: text('note') }
          : { disposition, quantity, identifiers: splitList(text('identifiers')).map((item) => item.toUpperCase()), description: text('note') };
    const parsed = reportUnexpectedGoodsSchema.safeParse(body);
    if (!parsed.success) return setErrors(fieldErrors(parsed.error.issues));
    setErrors({});
    const request = { method: 'POST' as const, path: `${warehousePath(warehouseId)}/inbound-orders/${orderId}/unexpected-goods`, body: parsed.data };
    if (taskCommand) {
      const result = await taskCommand.run(request, `Report ${parsed.data.quantity} unexpected units`);
      if (result) setValues({});
    } else {
      report.mutate(request, { onSuccess: () => setValues({}) });
    }
  }

  return (
    <form onSubmit={(event) => void submit(event)} className="space-y-3" aria-label="Report unexpected goods">
      <p className="text-sm text-muted-foreground">Goods beyond the expected quantity, or not on this delivery. They are kept apart (restricted) until a manager decides.</p>
      <Field id="unexpected-disposition" label="What happened?">
        <Select id="unexpected-disposition" value={disposition} onChange={(e) => setDisposition(e.target.value as typeof disposition)}>
          <option value="ACCEPTED">Taken in: a known item (scan it)</option>
          <option value="UNIDENTIFIED">Taken in: cannot identify the item</option>
          <option value="NOT_ACCEPTED">Refused: sent back with the driver</option>
        </Select>
      </Field>
      <QuantityField id="unexpected-quantity" label="Quantity" value={text('quantity')} onChange={set('quantity')} error={errors.quantity} />
      {disposition !== 'UNIDENTIFIED' ? (
        <ScanField id="unexpected-sku" label={disposition === 'ACCEPTED' ? 'Scan item' : 'Scan item (optional)'} value={text('sku')} onChange={set('sku')} error={errors.skuScan} />
      ) : (
        <ScanField id="unexpected-identifiers" label="Codes seen on the goods (optional)" value={text('identifiers')} onChange={set('identifiers')} error={errors.identifiers} />
      )}
      {disposition === 'ACCEPTED' ? (
        <>
          <ScanField id="unexpected-batch" label={skuBatch ? 'Batch' : 'Batch (if tracked)'} value={text('batch')} onChange={set('batch')} error={errors.batchCode} />
          <Field id="unexpected-expiry" label="Expiry date (if tracked)" error={errors.expiryDate}>
            <Input id="unexpected-expiry" type="date" value={text('expiry')} onChange={(e) => set('expiry')(e.target.value)} />
          </Field>
        </>
      ) : null}
      <Field id="unexpected-note" label={disposition === 'ACCEPTED' ? 'Note (optional)' : 'Description'} error={errors.note ?? errors.description}>
        <Input id="unexpected-note" value={text('note')} onChange={(e) => set('note')(e.target.value)} />
      </Field>
      {report.isError ? <ErrorMessage error={report.error} /> : null}
      {report.isSuccess ? (
        <p role="status" className="text-sm text-emerald-800">
          Reported. A manager will review it.
        </p>
      ) : null}
      <Button type="submit" variant="outline" disabled={report.isPending || Boolean(taskCommand?.pending)}>
        Report unexpected goods
      </Button>
    </form>
  );
}
