import { useState } from 'react';
import { Link } from 'react-router';
import { Badge, ErrorMessage, Loading, PageHeader, Pager } from '@/components/page';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { EmptyRow, NumTD, Table, TBody, TD, TH, THead, TR } from '@/components/ui/table';
import { formatKg } from '@/lib/form-values';
import { useSkus } from './data';

const PAGE = 50;

export function SkusPage({ warehouseId }: { warehouseId: string }) {
  const [status, setStatus] = useState<'active' | 'inactive' | ''>('active');
  const [q, setQ] = useState('');
  const [offset, setOffset] = useState(0);
  const skus = useSkus(warehouseId, {
    active: status === '' ? undefined : status === 'active',
    q: q.trim() || undefined,
    limit: PAGE,
    offset,
  });

  return (
    <div className="space-y-6">
      <PageHeader
        title="SKUs"
        description="Stock-keeping units with tracking rules, required storage capabilities, unit weight, unit cost and scan identifiers."
        actions={
          <Button asChild>
            <Link to="/manager/setup/skus/new">New SKU</Link>
          </Button>
        }
      />
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4" role="search" aria-label="Filter SKUs">
        <Input
          aria-label="Search SKUs"
          placeholder="Search code, name or barcode"
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setOffset(0);
          }}
        />
        <Select
          aria-label="Status"
          value={status}
          onChange={(e) => {
            setStatus(e.target.value as 'active' | 'inactive' | '');
            setOffset(0);
          }}
        >
          <option value="active">Active</option>
          <option value="inactive">Inactive</option>
          <option value="">Active and inactive</option>
        </Select>
      </div>
      {skus.isPending ? <Loading /> : null}
      {skus.isError ? <ErrorMessage error={skus.error} onRetry={() => void skus.refetch()} /> : null}
      {skus.data ? (
        <>
          <Table aria-label="SKUs">
            <THead>
              <TR>
                <TH>Code</TH>
                <TH>Name</TH>
                <TH>Tracking</TH>
                <TH>Requires</TH>
                <TH className="text-right">Unit weight</TH>
                <TH className="text-right">Unit cost</TH>
                <TH>Identifiers</TH>
                <TH>Status</TH>
              </TR>
            </THead>
            <TBody>
              {skus.data.items.length === 0 ? <EmptyRow colSpan={8}>No SKUs match.</EmptyRow> : null}
              {skus.data.items.map((sku) => (
                <TR key={sku.id}>
                  <TD>
                    <Link className="font-mono font-medium text-primary underline-offset-4 hover:underline" to={`/manager/setup/skus/${sku.id}`}>
                      {sku.code}
                    </Link>
                  </TD>
                  <TD>{sku.name}</TD>
                  <TD className="space-x-1 whitespace-nowrap">
                    {sku.batchTracked ? <Badge>Batch</Badge> : null}
                    {sku.expiryTracked ? <Badge>Expiry</Badge> : null}
                    {!sku.batchTracked && !sku.expiryTracked ? <span className="text-muted-foreground">—</span> : null}
                  </TD>
                  <TD className="font-mono text-xs">{sku.requiredCapabilities.join(', ') || '—'}</TD>
                  <NumTD>{sku.unitWeightG === null ? <Badge tone="warn">Unknown</Badge> : formatKg(sku.unitWeightG)}</NumTD>
                  <NumTD>{sku.unitCost ?? '—'}</NumTD>
                  <TD className="font-mono text-xs">{sku.identifiers.join(', ') || '—'}</TD>
                  <TD>{sku.active ? <Badge tone="good">Active</Badge> : <Badge>Inactive</Badge>}</TD>
                </TR>
              ))}
            </TBody>
          </Table>
          <Pager limit={PAGE} offset={offset} total={skus.data.page.total} onChange={setOffset} />
        </>
      ) : null}
    </div>
  );
}
