import {
  balanceListSchema,
  inventorySummarySchema,
  lotListSchema,
  movementListSchema,
  movementTypeSchema,
  stockConditionSchema,
  type Balance,
  type IneligibilityReason,
  type LotOrigin,
  type Movement,
  type MovementType,
  type StockCondition,
} from '@wms/contracts';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { Checkbox } from '@/components/field';
import { Badge, ErrorMessage, Loading, PageHeader, Pager } from '@/components/page';
import { Select } from '@/components/ui/select';
import { EmptyRow, NumTD, Table, TBody, TD, TH, THead, TR } from '@/components/ui/table';
import { apiRequest } from '@/lib/api';
import { cn } from '@/lib/utils';
import { queryString, useSkus, warehouseKey, warehousePath } from '../setup/data';

const PAGE = 50;
const TABS = [
  { id: 'stock', label: 'Stock position' },
  { id: 'balances', label: 'Balances' },
  { id: 'movements', label: 'Movements' },
  { id: 'lots', label: 'Receipt layers' },
] as const;
type Tab = (typeof TABS)[number]['id'];

const CONDITION_LABELS: Record<StockCondition, string> = {
  PENDING_QC: 'Pending QC',
  ACCEPTED: 'Accepted',
  QC_HOLD: 'QC hold',
  REJECTED: 'Rejected',
  DAMAGED: 'Damaged',
  RESTRICTED: 'Restricted',
};

const REASON_LABELS: Record<IneligibilityReason, string> = {
  NOT_ACCEPTED: 'Not accepted',
  NOT_STORAGE: 'Not in storage',
  LOCATION_INACTIVE: 'Location inactive',
  LOCATION_BLOCKED: 'Location blocked',
  INCOMPATIBLE_LOCATION: 'Incompatible location',
  COMMITTED_CUSTODY: 'Order custody',
  EXPIRED: 'Expired',
  FROZEN: 'Frozen (open exception)',
  MISSING_METADATA: 'Tracking data missing',
};

const ORIGIN_LABELS: Record<LotOrigin, string> = {
  RECEIPT: 'Receipt',
  IDENTIFICATION: 'Identified goods',
  ADJUSTMENT: 'Adjustment',
};

/**
 * Read-only inventory views (FR-005). Stock changes only through operational workflows, so there
 * is deliberately nothing here that edits quantities.
 */
export function InventoryPage({ warehouseId, timezone }: { warehouseId: string; timezone?: string }) {
  const [tab, setTab] = useState<Tab>('stock');
  return (
    <div className="space-y-6">
      <PageHeader
        title="Inventory"
        description="Physical, eligible, reserved and available stock, every movement and every receipt layer. Read-only: stock changes only through receiving, putaway, picking, dispatch and authorized adjustments."
      />
      <div role="tablist" aria-label="Inventory views" className="flex flex-wrap gap-1 border-b">
        {TABS.map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            id={`tab-${item.id}`}
            aria-selected={tab === item.id}
            aria-controls={`panel-${item.id}`}
            onClick={() => setTab(item.id)}
            className={cn(
              '-mb-px border-b-2 px-3 py-2 text-sm font-medium transition-colors',
              tab === item.id ? 'border-primary text-foreground' : 'border-transparent text-muted-foreground hover:text-foreground',
            )}
          >
            {item.label}
          </button>
        ))}
      </div>
      <div role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`}>
        {tab === 'stock' ? <StockPosition warehouseId={warehouseId} /> : null}
        {tab === 'balances' ? <Balances warehouseId={warehouseId} timezone={timezone} /> : null}
        {tab === 'movements' ? <Movements warehouseId={warehouseId} timezone={timezone} /> : null}
        {tab === 'lots' ? <Lots warehouseId={warehouseId} timezone={timezone} /> : null}
      </div>
    </div>
  );
}

/** A missing receipt time means an adjustment layer whose receipt age is unknown (D-035). */
function formatTime(iso: string | null, timezone?: string): string {
  if (iso === null) return 'Unknown';
  return new Date(iso).toLocaleString(undefined, { timeZone: timezone, dateStyle: 'medium', timeStyle: 'short' });
}

function QueryState({ query, children }: { query: { isPending: boolean; isError: boolean; error: unknown; refetch: () => unknown }; children: ReactNode }) {
  if (query.isPending) return <Loading />;
  if (query.isError) return <ErrorMessage error={query.error} onRetry={() => void query.refetch()} />;
  return <>{children}</>;
}

// ---------------------------------------------------------------- stock position

function StockPosition({ warehouseId }: { warehouseId: string }) {
  const summary = useQuery({
    queryKey: [...warehouseKey(warehouseId), 'inventory', 'summary'],
    queryFn: () => apiRequest(`${warehousePath(warehouseId)}/inventory/summary`, { schema: inventorySummarySchema }),
  });
  return (
    <QueryState query={summary}>
      {summary.data ? (
        <div className="space-y-4">
          <p className="text-sm text-muted-foreground">
            Business date <span className="font-medium text-foreground">{summary.data.businessDate}</span>. Stock expiring on or before this date is
            expired and not available.
          </p>
          {summary.data.unidentified.units > 0 ? (
            <p role="status" className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">
              {summary.data.unidentified.units} unidentified units in {summary.data.unidentified.exceptions} open{' '}
              {summary.data.unidentified.exceptions === 1 ? 'exception' : 'exceptions'}: accountable custody, never available.
            </p>
          ) : null}
          <Table aria-label="Stock position by SKU">
            <THead>
              <TR>
                <TH>SKU</TH>
                <TH className="text-right">Physical</TH>
                <TH className="text-right">Eligible</TH>
                <TH className="text-right">Reserved</TH>
                <TH className="text-right">Available</TH>
                <TH className="text-right">Order custody</TH>
                <TH className="text-right">Pending QC</TH>
                <TH className="text-right">Restricted</TH>
                <TH className="text-right">Expired</TH>
                <TH className="text-right">Frozen</TH>
                <TH className="text-right">Deficit</TH>
              </TR>
            </THead>
            <TBody>
              {summary.data.skus.length === 0 ? <EmptyRow colSpan={11}>No SKUs configured.</EmptyRow> : null}
              {summary.data.skus.map((sku) => (
                <TR key={sku.skuId} data-sku={sku.skuCode}>
                  <TD>
                    <span className="font-mono font-medium">{sku.skuCode}</span>
                    <span className="block text-xs text-muted-foreground">{sku.skuName}</span>
                  </TD>
                  <NumTD>{sku.physical}</NumTD>
                  <NumTD>{sku.eligible}</NumTD>
                  <NumTD>
                    {sku.reserved}
                    {sku.reservedIneligible > 0 ? <span className="block text-xs text-amber-700">{sku.reservedIneligible} need revalidation</span> : null}
                  </NumTD>
                  <NumTD className="font-semibold">{sku.available}</NumTD>
                  <NumTD>
                    {sku.fulfilmentCustody}
                    {sku.fulfilmentCustodyExpired > 0 ? <span className="block text-xs text-amber-700">{sku.fulfilmentCustodyExpired} expired</span> : null}
                  </NumTD>
                  <NumTD>{sku.byCondition.PENDING_QC}</NumTD>
                  <NumTD>{sku.restricted}</NumTD>
                  <NumTD className={sku.expired > 0 ? 'text-amber-700' : undefined}>{sku.expired}</NumTD>
                  <NumTD className={sku.frozen > 0 ? 'text-amber-700' : undefined}>{sku.frozen}</NumTD>
                  <NumTD className={sku.deficit > 0 ? 'font-semibold text-destructive' : undefined}>{sku.deficit}</NumTD>
                </TR>
              ))}
            </TBody>
          </Table>
        </div>
      ) : null}
    </QueryState>
  );
}

// ---------------------------------------------------------------- balances

function SkuFilter({ warehouseId, value, onChange }: { warehouseId: string; value: string; onChange: (skuId: string) => void }) {
  const skus = useSkus(warehouseId, { limit: 200, offset: 0 });
  return (
    <Select aria-label="SKU" value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="">All SKUs</option>
      {skus.data?.items.map((sku) => (
        <option key={sku.id} value={sku.id}>
          {sku.code} · {sku.name}
        </option>
      ))}
    </Select>
  );
}

function balanceStatus(balance: Balance): ReactNode {
  if (balance.eligible) return <Badge tone="good">Eligible</Badge>;
  return (
    <span className="flex flex-wrap gap-1">
      {balance.ineligibleReasons.map((reason) => (
        <Badge key={reason} tone={reason === 'EXPIRED' || reason === 'FROZEN' ? 'warn' : 'neutral'}>
          {REASON_LABELS[reason]}
        </Badge>
      ))}
    </span>
  );
}

function Balances({ warehouseId, timezone }: { warehouseId: string; timezone?: string }) {
  const [skuId, setSkuId] = useState('');
  const [condition, setCondition] = useState<StockCondition | ''>('');
  const [includeEmpty, setIncludeEmpty] = useState(false);
  const [offset, setOffset] = useState(0);
  const filters = { skuId: skuId || undefined, condition: condition || undefined, includeEmpty: includeEmpty || undefined, limit: PAGE, offset };
  const balances = useQuery({
    queryKey: [...warehouseKey(warehouseId), 'inventory', 'balances', filters],
    queryFn: () => apiRequest(`${warehousePath(warehouseId)}/inventory/balances${queryString(filters)}`, { schema: balanceListSchema }),
    placeholderData: keepPreviousData,
  });
  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 lg:items-center" role="search" aria-label="Filter balances">
        <SkuFilter
          warehouseId={warehouseId}
          value={skuId}
          onChange={(value) => {
            setSkuId(value);
            setOffset(0);
          }}
        />
        <Select
          aria-label="Condition"
          value={condition}
          onChange={(e) => {
            setCondition(e.target.value as StockCondition | '');
            setOffset(0);
          }}
        >
          <option value="">All conditions</option>
          {stockConditionSchema.options.map((option) => (
            <option key={option} value={option}>
              {CONDITION_LABELS[option]}
            </option>
          ))}
        </Select>
        <Checkbox id="balances-empty" label="Show empty balances" checked={includeEmpty} onChange={setIncludeEmpty} />
      </div>
      <QueryState query={balances}>
        {balances.data ? (
          <>
            <Table aria-label="Balances">
              <THead>
                <TR>
                  <TH>SKU</TH>
                  <TH>Location</TH>
                  <TH>Batch</TH>
                  <TH>Expiry</TH>
                  <TH>Received</TH>
                  <TH>Condition</TH>
                  <TH className="text-right">Quantity</TH>
                  <TH className="text-right">Reserved</TH>
                  <TH className="text-right">Claimed</TH>
                  <TH className="text-right">Available</TH>
                  <TH>Status</TH>
                </TR>
              </THead>
              <TBody>
                {balances.data.items.length === 0 ? <EmptyRow colSpan={11}>No stock matches.</EmptyRow> : null}
                {balances.data.items.map((balance) => (
                  <TR key={balance.id}>
                    <TD className="font-mono">{balance.skuCode}</TD>
                    <TD className="font-mono">{balance.locationCode}</TD>
                    <TD className="font-mono">{balance.batchCode ?? '—'}</TD>
                    <TD className="whitespace-nowrap">{balance.expiryDate ?? '—'}</TD>
                    <TD className="whitespace-nowrap">{formatTime(balance.receivedAt, timezone)}</TD>
                    <TD>
                      {CONDITION_LABELS[balance.condition]}
                      {balance.commitmentId ? <span className="block text-xs text-muted-foreground">order custody</span> : null}
                    </TD>
                    <NumTD>{balance.quantity}</NumTD>
                    <NumTD>{balance.reserved}</NumTD>
                    <NumTD>{balance.claimed}</NumTD>
                    <NumTD className="font-semibold">{balance.available}</NumTD>
                    <TD>{balanceStatus(balance)}</TD>
                  </TR>
                ))}
              </TBody>
            </Table>
            <Pager limit={PAGE} offset={offset} total={balances.data.page.total} onChange={setOffset} />
          </>
        ) : null}
      </QueryState>
    </div>
  );
}

// ---------------------------------------------------------------- movements

const endpoint = (side: Movement['source']) =>
  side ? (
    <>
      <span className="font-mono">{side.locationCode}</span>
      <span className="block text-xs text-muted-foreground">
        {CONDITION_LABELS[side.condition]}
        {side.commitmentId ? ' · order custody' : ''}
      </span>
    </>
  ) : (
    <span className="text-muted-foreground">—</span>
  );

function Movements({ warehouseId, timezone }: { warehouseId: string; timezone?: string }) {
  const [skuId, setSkuId] = useState('');
  const [type, setType] = useState<MovementType | ''>('');
  const [offset, setOffset] = useState(0);
  const filters = { skuId: skuId || undefined, type: type || undefined, limit: PAGE, offset };
  const movements = useQuery({
    queryKey: [...warehouseKey(warehouseId), 'inventory', 'movements', filters],
    queryFn: () => apiRequest(`${warehousePath(warehouseId)}/inventory/movements${queryString(filters)}`, { schema: movementListSchema }),
    placeholderData: keepPreviousData,
  });
  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4" role="search" aria-label="Filter movements">
        <SkuFilter
          warehouseId={warehouseId}
          value={skuId}
          onChange={(value) => {
            setSkuId(value);
            setOffset(0);
          }}
        />
        <Select
          aria-label="Movement type"
          value={type}
          onChange={(e) => {
            setType(e.target.value as MovementType | '');
            setOffset(0);
          }}
        >
          <option value="">All movement types</option>
          {movementTypeSchema.options.map((option) => (
            <option key={option} value={option}>
              {option.replace('_', ' ').toLowerCase()}
            </option>
          ))}
        </Select>
      </div>
      <QueryState query={movements}>
        {movements.data ? (
          <>
            <Table aria-label="Movements">
              <THead>
                <TR>
                  <TH>Time</TH>
                  <TH>Type</TH>
                  <TH>SKU</TH>
                  <TH>Batch / expiry</TH>
                  <TH className="text-right">Quantity</TH>
                  <TH>From</TH>
                  <TH>To</TH>
                  <TH>By</TH>
                </TR>
              </THead>
              <TBody>
                {movements.data.items.length === 0 ? <EmptyRow colSpan={8}>No movements recorded.</EmptyRow> : null}
                {movements.data.items.map((movement) => (
                  <TR key={movement.id}>
                    <TD className="whitespace-nowrap">{formatTime(movement.createdAt, timezone)}</TD>
                    <TD>
                      <Badge>{movement.type.replace('_', ' ')}</Badge>
                      {movement.unitCostSnapshot !== null ? <span className="block text-xs text-muted-foreground">@ {movement.unitCostSnapshot}</span> : null}
                    </TD>
                    <TD className="font-mono">{movement.skuCode}</TD>
                    <TD className="text-xs">
                      {movement.batchCode ?? '—'}
                      {movement.expiryDate ? <span className="block text-muted-foreground">exp. {movement.expiryDate}</span> : null}
                    </TD>
                    <NumTD>{movement.quantity}</NumTD>
                    <TD>{endpoint(movement.source)}</TD>
                    <TD>{endpoint(movement.destination)}</TD>
                    <TD>
                      {movement.actor.displayName}
                      <span className="block font-mono text-xs text-muted-foreground">{movement.command}</span>
                    </TD>
                  </TR>
                ))}
              </TBody>
            </Table>
            <Pager limit={PAGE} offset={offset} total={movements.data.page.total} onChange={setOffset} />
          </>
        ) : null}
      </QueryState>
    </div>
  );
}

// ---------------------------------------------------------------- receipt layers

function Lots({ warehouseId, timezone }: { warehouseId: string; timezone?: string }) {
  const [skuId, setSkuId] = useState('');
  const [offset, setOffset] = useState(0);
  const filters = { skuId: skuId || undefined, limit: PAGE, offset };
  const lots = useQuery({
    queryKey: [...warehouseKey(warehouseId), 'inventory', 'lots', filters],
    queryFn: () => apiRequest(`${warehousePath(warehouseId)}/lots${queryString(filters)}`, { schema: lotListSchema }),
    placeholderData: keepPreviousData,
  });
  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4" role="search" aria-label="Filter receipt layers">
        <SkuFilter
          warehouseId={warehouseId}
          value={skuId}
          onChange={(value) => {
            setSkuId(value);
            setOffset(0);
          }}
        />
      </div>
      <QueryState query={lots}>
        {lots.data ? (
          <>
            <Table aria-label="Receipt layers">
              <THead>
                <TR>
                  <TH>Received</TH>
                  <TH>Origin</TH>
                  <TH>SKU</TH>
                  <TH>Batch</TH>
                  <TH>Expiry</TH>
                  <TH className="text-right">Physical</TH>
                </TR>
              </THead>
              <TBody>
                {lots.data.items.length === 0 ? <EmptyRow colSpan={6}>No receipt layers yet.</EmptyRow> : null}
                {lots.data.items.map((lot) => (
                  <TR key={lot.id}>
                    <TD className="whitespace-nowrap">{formatTime(lot.receivedAt, timezone)}</TD>
                    <TD className="whitespace-nowrap">
                      {ORIGIN_LABELS[lot.origin]}
                      {lot.discoveredAt ? <span className="block text-xs text-muted-foreground">Found {formatTime(lot.discoveredAt, timezone)}</span> : null}
                    </TD>
                    <TD className="font-mono">{lot.skuCode}</TD>
                    <TD className="font-mono">{lot.batchCode ?? '—'}</TD>
                    <TD className="whitespace-nowrap">
                      {lot.expiryDate ?? '—'} {lot.expired ? <Badge tone="warn">Expired</Badge> : null}
                    </TD>
                    <NumTD>{lot.physical}</NumTD>
                  </TR>
                ))}
              </TBody>
            </Table>
            <Pager limit={PAGE} offset={offset} total={lots.data.page.total} onChange={setOffset} />
          </>
        ) : null}
      </QueryState>
    </div>
  );
}
