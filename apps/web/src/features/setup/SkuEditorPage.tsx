import { createSkuSchema, skuSchema, updateSkuSchema, type Sku } from '@wms/contracts';
import { useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { Checkbox, Field } from '@/components/field';
import { ErrorMessage, isStale, Loading, NewerVersionNotice, PageHeader } from '@/components/page';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { useCommand } from '@/lib/command';
import { fieldErrors, gramsToKg, joinList, kgToGrams, optionalText, splitList } from '@/lib/form-values';
import { useEditBaseline, useSkuDetail, warehouseKey, warehousePath } from './data';

const LIST_PATH = '/manager/setup/skus';

/** Create (`/new`) or edit (`/:skuId`) one SKU. */
export function SkuEditorPage({ warehouseId }: { warehouseId: string }) {
  const { skuId } = useParams();
  const sku = useSkuDetail(warehouseId, skuId);
  const edit = useEditBaseline(sku.data);
  if (skuId && sku.isPending) return <Loading />;
  if (sku.isError) return <ErrorMessage error={sku.error} onRetry={() => void sku.refetch()} />;
  return (
    // The form edits the version it started from; only Reload (after a conflict) moves to the latest.
    <SkuForm
      key={edit.baseline ? `${edit.baseline.id}:${edit.baseline.version}` : 'new'}
      warehouseId={warehouseId}
      initial={edit.baseline}
      latest={sku.data}
      onReload={() => void sku.refetch().then(({ data }) => data && edit.reset(data))}
    />
  );
}

interface FormState {
  code: string;
  name: string;
  batchTracked: boolean;
  expiryTracked: boolean;
  requiredCapabilities: string;
  unitWeightKg: string;
  unitCost: string;
  identifiers: string;
  active: boolean;
}

function SkuForm({ warehouseId, initial, latest, onReload }: { warehouseId: string; initial?: Sku; latest?: Sku; onReload: () => void }) {
  const navigate = useNavigate();
  const [state, setState] = useState<FormState>(() => ({
    code: initial?.code ?? '',
    name: initial?.name ?? '',
    batchTracked: initial?.batchTracked ?? false,
    expiryTracked: initial?.expiryTracked ?? false,
    requiredCapabilities: joinList(initial?.requiredCapabilities ?? []),
    unitWeightKg: gramsToKg(initial?.unitWeightG ?? null),
    unitCost: initial?.unitCost ?? '',
    identifiers: joinList(initial?.identifiers ?? []),
    active: initial?.active ?? true,
  }));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const save = useCommand(skuSchema, warehouseKey(warehouseId));
  const set = <K extends keyof FormState>(key: K, value: FormState[K]) => setState((current) => ({ ...current, [key]: value }));

  function submit(event: FormEvent) {
    event.preventDefault();
    const unitWeightG = kgToGrams(state.unitWeightKg);
    const local: Record<string, string> = {};
    if (unitWeightG === undefined) local.unitWeightG = 'Enter kilograms with at most 3 decimals, or leave blank if unknown.';
    const config = {
      name: state.name,
      batchTracked: state.batchTracked,
      expiryTracked: state.expiryTracked,
      requiredCapabilities: splitList(state.requiredCapabilities),
      unitWeightG: unitWeightG ?? null,
      unitCost: optionalText(state.unitCost),
      identifiers: splitList(state.identifiers),
    };
    const parsed = initial
      ? updateSkuSchema.safeParse({ ...config, active: state.active, expectedVersion: initial.version })
      : createSkuSchema.safeParse({ ...config, code: state.code });
    const all = { ...(parsed.success ? {} : fieldErrors(parsed.error.issues)), ...local };
    setErrors(all);
    if (!parsed.success || Object.keys(all).length > 0) return;
    save.mutate(
      initial
        ? { method: 'PUT', path: `${warehousePath(warehouseId)}/skus/${initial.id}`, body: parsed.data }
        : { method: 'POST', path: `${warehousePath(warehouseId)}/skus`, body: parsed.data },
      { onSuccess: () => void navigate(LIST_PATH) },
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title={initial ? `SKU ${initial.code}` : 'New SKU'}
        description="The code cannot change after creation. Tracking cannot change once receipt layers exist."
        actions={
          <Button asChild variant="outline">
            <Link to={LIST_PATH}>Back to SKUs</Link>
          </Button>
        }
      />
      {initial && latest && latest.version !== initial.version ? <NewerVersionNotice what="SKU" onReload={onReload} /> : null}
      <form onSubmit={submit} noValidate className="space-y-6">
        <Card>
          <CardHeader>
            <CardTitle>Details</CardTitle>
            <CardDescription>
              Required capabilities must be supported by every location that stores this SKU. Changes that would make stored or incoming stock
              invalid are refused.
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-4 sm:grid-cols-2">
            {initial ? null : (
              <Field id="sku-code" label="Code" error={errors.code}>
                <Input id="sku-code" value={state.code} onChange={(e) => set('code', e.target.value)} className="font-mono uppercase" autoComplete="off" />
              </Field>
            )}
            <Field id="sku-name" label="Name" error={errors.name}>
              <Input id="sku-name" value={state.name} onChange={(e) => set('name', e.target.value)} autoComplete="off" />
            </Field>
            <Field id="sku-capabilities" label="Required capabilities" hint="Comma-separated, e.g. CHILLED." error={errors.requiredCapabilities}>
              <Input id="sku-capabilities" value={state.requiredCapabilities} onChange={(e) => set('requiredCapabilities', e.target.value)} className="uppercase" autoComplete="off" />
            </Field>
            <Field id="sku-weight" label="Unit weight (kg)" hint="Blank means unknown: locations with a weight limit will refuse it." error={errors.unitWeightG}>
              <Input id="sku-weight" inputMode="decimal" value={state.unitWeightKg} onChange={(e) => set('unitWeightKg', e.target.value)} />
            </Field>
            <Field id="sku-cost" label="Unit cost" hint="Used to value authorized losses. Up to 4 decimals." error={errors.unitCost}>
              <Input id="sku-cost" inputMode="decimal" value={state.unitCost} onChange={(e) => set('unitCost', e.target.value)} />
            </Field>
            <Field id="sku-identifiers" label="Scan identifiers" hint="Barcodes besides the SKU code, comma-separated." error={errors.identifiers}>
              <Input id="sku-identifiers" value={state.identifiers} onChange={(e) => set('identifiers', e.target.value)} className="font-mono uppercase" autoComplete="off" />
            </Field>
            <div className="space-y-3 sm:col-span-2">
              <Checkbox id="sku-batch" label="Batch tracked" hint="Every receipt records a batch code." checked={state.batchTracked} onChange={(value) => set('batchTracked', value)} />
              <Checkbox id="sku-expiry" label="Expiry tracked" hint="Every receipt records an expiry date; allocation is first-expiry-first-out." checked={state.expiryTracked} onChange={(value) => set('expiryTracked', value)} />
              {initial ? (
                <Checkbox id="sku-active" label="Active" hint="Only a SKU with no stock and no pending work can be deactivated." checked={state.active} onChange={(value) => set('active', value)} />
              ) : null}
            </div>
          </CardContent>
        </Card>
        {save.isError ? <ErrorMessage error={save.error} onRetry={isStale(save.error) ? onReload : undefined} /> : null}
        <div className="flex gap-2">
          <Button type="submit" disabled={save.isPending}>
            {save.isPending ? 'Saving…' : initial ? 'Save changes' : 'Create SKU'}
          </Button>
          <Button asChild variant="ghost">
            <Link to={LIST_PATH}>Cancel</Link>
          </Button>
        </div>
      </form>
    </div>
  );
}
