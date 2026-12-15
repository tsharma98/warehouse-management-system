import { balanceListSchema, lotListSchema, movementListSchema, movementTypeSchema, stockConditionSchema, type Balance, type Movement, type MovementType, type StockCondition } from '@wms/contracts';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router';
import { Checkbox } from '@/components/field';
import { Icon } from '@/components/icons';
import { Badge, ErrorMessage, Loading, Notice, PageHeader, Pager, Panel, textLink, Toolbar } from '@/components/page';
import { Stat, StatGrid } from '@/components/stat';
import { Tabs } from '@/components/tabs';
import { Button } from '@/components/ui/button';
import { Select } from '@/components/ui/select';
import { EmptyRow, NumTD, QtyTD, Table, TBody, TD, TH, THead, TR } from '@/components/ui/table';
import { apiRequest } from '@/lib/api';
import { CONDITION_LABELS, CONDITION_TONES, MOVEMENT_LABELS, ORIGIN_LABELS, REASON_LABELS } from '@/lib/labels';
import { stockTotals, useInventorySummary } from './data';
import { StockBreakdown, StockSplit } from './StockBreakdown';
import { ZoneDistribution } from './ZoneDistribution';
import { useOverviewPlanning } from '../planning/data';
import { queryString, useLocationDetail, useSkus, warehouseKey, warehousePath } from '../setup/data';

const PAGE = 50;
const TABS = [
  { id: 'stock', label: 'Stock position' },
  { id: 'balances', label: 'Balances' },
  { id: 'movements', label: 'Movements' },
  { id: 'lots', label: 'Receipt layers' },
] as const;
type Tab = (typeof TABS)[number]['id'];

/**
 * Read-only inventory views (FR-005). Stock changes only through operational workflows, so there
 * is deliberately nothing here that edits quantities.
 */
export function InventoryPage({ warehouseId, timezone }: { warehouseId: string; timezone?: string }) {
  const [params, setParams] = useSearchParams();
  const search = params.toString();
  // The router changes the address a moment later. The arrow keys move the focus at once, so the
  // chosen tab is shown at once too, until the address has followed.
  const [chosen, setChosen] = useState<{ tab: Tab; at: string } | null>(null);
  if (chosen && chosen.at !== search) setChosen(null);
  const tab: Tab = chosen?.tab ?? TABS.find((item) => item.id === params.get('tab'))?.id ?? 'stock';
  // Links from the floor plan and the product rows open a list for one place or product.
  const skuId = params.get('sku') ?? '';
  const locationId = params.get('location') ?? undefined;
  const open = (next: Record<string, string>) => setParams(next, { replace: true });
  const select = (next: Tab) => {
    if (next !== tab) setChosen({ tab: next, at: search });
    open(next === 'stock' ? {} : { tab: next });
  };
  const place = locationId ? <PlaceFilter warehouseId={warehouseId} locationId={locationId} onClear={() => open({ tab, ...(skuId ? { sku: skuId } : {}) })} /> : null;
  return (
    <div className="space-y-4">
      <PageHeader title="Inventory" description="Every unit, movement and receipt. Read-only: stock changes only through recorded warehouse work and authorized adjustments." />
      <Tabs label="Inventory views" idPrefix="" items={TABS} value={tab} onChange={select} />
      <div role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`}>
        {tab === 'stock' ? <StockPosition warehouseId={warehouseId} /> : null}
        {tab === 'balances' ? <Balances key={`${skuId}/${locationId}`} warehouseId={warehouseId} timezone={timezone} initialSkuId={skuId} locationId={locationId} place={place} /> : null}
        {tab === 'movements' ? <Movements key={`${skuId}/${locationId}`} warehouseId={warehouseId} timezone={timezone} initialSkuId={skuId} locationId={locationId} place={place} /> : null}
        {tab === 'lots' ? <Lots warehouseId={warehouseId} timezone={timezone} /> : null}
      </div>
    </div>
  );
}

interface ListProps {
  warehouseId: string;
  timezone?: string;
  initialSkuId: string;
  locationId: string | undefined;
  place: ReactNode;
}

function PlaceFilter({ warehouseId, locationId, onClear }: { warehouseId: string; locationId: string; onClear: () => void }) {
  const location = useLocationDetail(warehouseId, locationId);
  return (
    <span className="inline-flex items-center gap-1 rounded-md border border-control-border bg-card py-1 pl-3 pr-1 text-sm">
      Only at <span className="font-mono font-medium">{location.data?.code ?? '…'}</span>
      <Button type="button" variant="ghost" size="icon" className="size-9 sm:size-7" aria-label="Show every location" onClick={onClear}>
        <Icon name="close" />
      </Button>
    </span>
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
  const summary = useInventorySummary(warehouseId);
  // Only for the expiry note. Without it the table stays complete.
  const planning = useOverviewPlanning(warehouseId);
  const expiring = new Map(planning.data?.forecast.map((row) => [row.skuId, Number(row.nearExpiry)]));
  const totals = summary.data ? stockTotals(summary.data) : undefined;
  return (
    <QueryState query={summary}>
      {summary.data && totals ? (
        <div className="space-y-4">
          <StatGrid>
            <Stat label="Physical inventory" value={totals.physical} note="identified units" />
            <Stat label="Available stock" value={totals.available} note="can be reserved now" />
            <Stat label="Reserved stock" value={totals.reserved} note="in storage, for orders" />
            <Stat label="Unidentified custody" value={summary.data.unidentified.units} note="not in physical inventory" tone={summary.data.unidentified.units > 0 ? 'warn' : 'neutral'} />
          </StatGrid>
          {summary.data.unidentified.units > 0 ? (
            <Notice tone="warn" role="status">
              <p>
                {summary.data.unidentified.units} unidentified units in {summary.data.unidentified.exceptions} open {summary.data.unidentified.exceptions === 1 ? 'exception' : 'exceptions'}: accountable custody, never available.{' '}
                <Link className={textLink} to="/manager/exceptions">
                  Review exceptions
                </Link>
              </p>
            </Notice>
          ) : null}
          <div className="grid items-start gap-4 xl:grid-cols-2">
            <Panel title="What the stock can be used for" description="Physical units by state">
              <StockBreakdown totals={totals} />
            </Panel>
            <ZoneDistribution warehouseId={warehouseId} />
          </div>
          <p className="text-sm text-muted-foreground">
            Business date <span className="font-medium text-foreground">{summary.data.businessDate}</span>. Stock expiring on or before this date is expired and not available.
          </p>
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
                    {sku.physical > 0 ? (
                      <>
                        <StockSplit totals={stockTotals({ skus: [sku] })} label={`${sku.skuCode} by state`} />
                        <Link className={`${textLink} text-xs`} to={`/manager/floor-plan?colour=product&sku=${sku.skuId}`} aria-label={`Where is it? ${sku.skuCode}`}>
                          Where is it?
                        </Link>
                      </>
                    ) : null}
                  </TD>
                  <QtyTD value={sku.physical} className="font-medium" />
                  <QtyTD value={sku.eligible} />
                  <QtyTD value={sku.reserved}>{sku.reservedIneligible > 0 ? <span className="block text-xs text-amber-800">{sku.reservedIneligible} need revalidation</span> : null}</QtyTD>
                  <QtyTD value={sku.available} className="font-semibold" />
                  <QtyTD value={sku.fulfilmentCustody}>{sku.fulfilmentCustodyExpired > 0 ? <span className="block text-xs text-amber-800">{sku.fulfilmentCustodyExpired} expired</span> : null}</QtyTD>
                  <QtyTD value={sku.byCondition.PENDING_QC} />
                  <QtyTD value={sku.restricted} />
                  <QtyTD value={sku.expired} className={sku.expired > 0 ? 'text-amber-800' : undefined}>{expiring.get(sku.skuId) ? <span className="block whitespace-nowrap text-xs text-amber-800">{expiring.get(sku.skuId)} within {planning.data?.settings.nearExpiryDays} days</span> : null}</QtyTD>
                  <QtyTD value={sku.frozen} className={sku.frozen > 0 ? 'text-amber-800' : undefined} />
                  <QtyTD value={sku.deficit} className={sku.deficit > 0 ? 'font-semibold text-red-700' : undefined} />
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
    <Select aria-label="SKU" className="sm:w-64" value={value} onChange={(e) => onChange(e.target.value)}>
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

function Balances({ warehouseId, timezone, initialSkuId, locationId, place }: ListProps) {
  const [skuId, setSkuId] = useState(initialSkuId);
  const [condition, setCondition] = useState<StockCondition | ''>('');
  const [includeEmpty, setIncludeEmpty] = useState(false);
  const [offset, setOffset] = useState(0);
  const filters = { skuId: skuId || undefined, locationId, condition: condition || undefined, includeEmpty: includeEmpty || undefined, limit: PAGE, offset };
  const balances = useQuery({
    queryKey: [...warehouseKey(warehouseId), 'inventory', 'balances', filters],
    queryFn: () => apiRequest(`${warehousePath(warehouseId)}/inventory/balances${queryString(filters)}`, { schema: balanceListSchema }),
    placeholderData: keepPreviousData,
  });
  return (
    <div className="space-y-4">
      <Toolbar label="Filter balances">
        {place}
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
          className="sm:w-44"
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
      </Toolbar>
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
                      <Badge tone={CONDITION_TONES[balance.condition]}>{CONDITION_LABELS[balance.condition]}</Badge>
                      {balance.commitmentId ? <span className="block text-xs text-muted-foreground">order custody</span> : null}
                    </TD>
                    <QtyTD value={balance.quantity} className="font-medium" />
                    <QtyTD value={balance.reserved} />
                    <QtyTD value={balance.claimed} />
                    <QtyTD value={balance.available} className="font-semibold" />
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

function Movements({ warehouseId, timezone, initialSkuId, locationId, place }: ListProps) {
  const [skuId, setSkuId] = useState(initialSkuId);
  const [type, setType] = useState<MovementType | ''>('');
  const [offset, setOffset] = useState(0);
  const filters = { skuId: skuId || undefined, locationId, type: type || undefined, limit: PAGE, offset };
  const movements = useQuery({
    queryKey: [...warehouseKey(warehouseId), 'inventory', 'movements', filters],
    queryFn: () => apiRequest(`${warehousePath(warehouseId)}/inventory/movements${queryString(filters)}`, { schema: movementListSchema }),
    placeholderData: keepPreviousData,
  });
  return (
    <div className="space-y-4">
      <Toolbar label="Filter movements">
        {place}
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
          className="sm:w-52"
          value={type}
          onChange={(e) => {
            setType(e.target.value as MovementType | '');
            setOffset(0);
          }}
        >
          <option value="">All movement types</option>
          {movementTypeSchema.options.map((option) => (
            <option key={option} value={option}>
              {MOVEMENT_LABELS[option]}
            </option>
          ))}
        </Select>
      </Toolbar>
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
                      <Badge>{MOVEMENT_LABELS[movement.type]}</Badge>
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
      <Toolbar label="Filter receipt layers">
        <SkuFilter
          warehouseId={warehouseId}
          value={skuId}
          onChange={(value) => {
            setSkuId(value);
            setOffset(0);
          }}
        />
      </Toolbar>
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
                    <QtyTD value={lot.physical} />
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
