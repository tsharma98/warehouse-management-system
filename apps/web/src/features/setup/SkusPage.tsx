import { useState } from 'react';
import { Link } from 'react-router';
import { Icon } from '@/components/icons';
import { Badge, CodeLink, ErrorMessage, Loading, PageHeader, Pager, Toolbar } from '@/components/page';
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
    <div className="space-y-4">
      <PageHeader
        title="SKUs"
        description="What the warehouse handles: tracking rules, storage requirements, weight, cost and scan codes."
        actions={
          <Button asChild>
            <Link to="/manager/setup/skus/new">
              <Icon name="plus" />
              New SKU
            </Link>
          </Button>
        }
      />
      <Toolbar label="Filter SKUs">
        <Input
          aria-label="Search SKUs"
          className="sm:w-72"
          placeholder="Search code, name or barcode"
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setOffset(0);
          }}
        />
        <Select
          aria-label="Status"
          className="sm:w-48"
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
      </Toolbar>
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
                    <CodeLink to={`/manager/setup/skus/${sku.id}`}>{sku.code}</CodeLink>
                  </TD>
                  <TD>{sku.name}</TD>
                  <TD className="space-x-1 whitespace-nowrap">
                    {sku.batchTracked ? <Badge>Batch</Badge> : null}
                    {sku.expiryTracked ? <Badge>Expiry</Badge> : null}
                    {!sku.batchTracked && !sku.expiryTracked ? <span className="text-muted-foreground">—</span> : null}
                  </TD>
                  <TD className="font-mono text-xs">{sku.requiredCapabilities.join(', ') || '—'}</TD>
                  <NumTD>{sku.unitWeightG === null ? <Badge tone="warn">Unknown</Badge> : formatKg(sku.unitWeightG)}</NumTD>
                  <NumTD>{sku.unitCost ?? <Badge tone="warn">Unknown</Badge>}</NumTD>
                  <TD className="font-mono text-xs">{sku.identifiers.join(', ') || '—'}</TD>
                  <TD>{sku.active ? <Badge dot tone="good">Active</Badge> : <Badge>Inactive</Badge>}</TD>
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
