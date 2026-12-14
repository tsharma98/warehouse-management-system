import { planningReportSchema, type PlanningReport } from '@wms/contracts';
import { useQuery } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import { Icon } from '@/components/icons';
import { Meter, utilizationTone } from '@/components/meter';
import { Badge, CodeLink, Disclosure, ErrorMessage, Loading, Notice, PageHeader, Panel, textLink } from '@/components/page';
import { Stat, StatGrid } from '@/components/stat';
import { Button } from '@/components/ui/button';
import { Select } from '@/components/ui/select';
import { EmptyRow, NumTD, QtyTD, Table, TBody, TD, TH, THead, TR } from '@/components/ui/table';
import { apiRequest } from '@/lib/api';
import { formatKg } from '@/lib/form-values';
import { warehouseKey, warehousePath } from '../setup/data';
import { countBySeverity, Recommendations } from './Recommendations';
import { SettingsForm } from './SettingsForm';
import { byUtilization } from './utilization';

const SECTIONS = [
  ['recommendations', 'Recommendations'],
  ['demand', 'Demand'],
  ['workforce', 'Workforce'],
  ['financials', 'Financials'],
  ['storage', 'Storage'],
  ['assumptions', 'Assumptions'],
] as const;

/** Calculated advice on demand, people, money and space, each with the evidence it rests on. */
export function PlanningPage({ warehouseId, userId }: { warehouseId: string; userId: string }) {
  const [source, setSource] = useState('REAL');
  const query = useQuery({
    queryKey: [...warehouseKey(warehouseId), 'planning', source],
    queryFn: () => apiRequest(`${warehousePath(warehouseId)}/planning/report?historySource=${source}`, { schema: planningReportSchema }),
  });
  const data = query.data;
  return (
    <div className="space-y-5">
      <PageHeader
        title="Warehouse Intelligence Centre"
        description={data ? `Business date ${data.businessDate}, planning through ${data.horizonEnd}. Calculated ${new Date(data.calculatedAt).toLocaleString()}. Nothing here changes stock or work.` : 'Calculated advice for the coming days. Nothing here changes stock or work.'}
        actions={
          <>
            <label htmlFor="demand-evidence" className="text-sm text-muted-foreground">
              Demand evidence
            </label>
            <Select id="demand-evidence" className="w-auto sm:w-72" value={source} onChange={(event) => setSource(event.target.value)}>
              <option value="REAL">Real order history</option>
              <option value="SYNTHETIC">Synthetic demo history (separate)</option>
            </Select>
            <Button variant="outline" disabled={query.isFetching} onClick={() => void query.refetch()}>
              <Icon name="refresh" />
              Refresh calculations
            </Button>
          </>
        }
      />
      {source === 'SYNTHETIC' ? (
        <Notice tone="warn" title="Synthetic demo history">
          <p>The forecast, shortages, workforce and labour cost below use invented demand for demonstration, never mixed with real orders. Stock, open orders, storage and financial values are real.</p>
        </Notice>
      ) : null}
      {query.isPending ? <Loading /> : null}
      {query.isError ? <ErrorMessage error={query.error} onRetry={() => void query.refetch()} /> : null}
      {data ? (
        <>
          <Summary data={data} />
          <nav aria-label="On this page" className="flex gap-x-5 gap-y-1 overflow-x-auto border-b pb-2 text-sm">
            {SECTIONS.map(([id, label]) => (
              <a key={id} href={`#${id}`} className={`${textLink} whitespace-nowrap`}>
                {label}
              </a>
            ))}
          </nav>
          <Panel id="recommendations" title="Recommendations" description="Most severe first. Each links to the screen where an authorized person can act." flush>
            <Recommendations items={data.recommendations} />
          </Panel>
          <Demand data={data} />
          <Workforce workforce={data.workforce} currency={data.financials.currency} />
          <Financials data={data.financials} skus={new Map(data.forecast.map((row) => [row.skuId, row.skuCode]))} />
          <Storage locations={data.locations} />
          <Panel id="assumptions" title="Planning assumptions" description="Leave unknown inputs blank: results that need them stay unavailable instead of guessed. Rates are your assumptions, and every worker is assumed available each planning day.">
            <SettingsForm initial={data.settings} warehouseId={warehouseId} userId={userId} />
          </Panel>
        </>
      ) : null}
    </div>
  );
}

const positive = (value: string | null): boolean => value !== null && BigInt(value) > 0n;

function Summary({ data }: { data: PlanningReport }) {
  const { workforce, financials, recommendations } = data;
  const critical = countBySeverity(recommendations, 'CRITICAL');
  const short = data.forecast.filter((row) => positive(row.shortage)).length;
  const known = data.history.confidence !== 'UNAVAILABLE';
  const unavailable = <span className="text-base text-muted-foreground">Unavailable</span>;
  return (
    <StatGrid>
      <Stat label="Critical recommendations" value={critical} tone={critical ? 'bad' : 'neutral'} icon={critical ? 'alert' : undefined} note={`of ${recommendations.length}`} />
      <Stat label="SKUs with a projected shortage" value={known ? short : unavailable} tone={short ? 'warn' : 'neutral'} icon={short ? 'alert' : undefined} note={known ? `of ${data.forecast.length}` : 'needs demand history'} />
      <Stat
        label="Workers required"
        value={workforce.requiredWorkers ?? unavailable}
        tone={positive(workforce.gap) ? 'warn' : 'neutral'}
        icon={positive(workforce.gap) ? 'alert' : undefined}
        note={workforce.requiredWorkers === null ? 'needs rates and history' : `${workforce.availableWorkers ?? 'unknown'} available${positive(workforce.gap) ? `, ${workforce.gap} short` : ''}`}
      />
      <Stat label="Estimated labour cost" value={workforce.labourCost ? workforce.labourCost.display : unavailable} note={workforce.labourCost ? `${financials.currency} over ${workforce.planningDays} days` : 'needs hours and cost'} />
    </StatGrid>
  );
}

const CONFIDENCE = {
  AVAILABLE: { tone: 'good', label: 'Full coverage' },
  LOW: { tone: 'warn', label: 'Low confidence' },
  UNAVAILABLE: { tone: 'bad', label: 'Forecast unavailable' },
} as const;

function Demand({ data }: { data: PlanningReport }) {
  const { history } = data;
  const rows = data.forecast.map((row) => ({ ...row, demand: row.forecastUnits === null ? null : BigInt(row.forecastUnits) + BigInt(row.unbackedBacklog) }));
  rows.sort((a, b) => Number(BigInt(b.shortage ?? '0') - BigInt(a.shortage ?? '0')) || a.skuCode.localeCompare(b.skuCode));
  // One scale for every SKU, so bar lengths can be compared between rows.
  const max = rows.reduce((top, row) => [BigInt(row.available), row.demand ?? 0n].reduce((a, b) => (a > b ? a : b), top), 0n);
  return (
    <Panel id="demand" title="Demand forecast" flush>
      <div className="space-y-2.5 px-4 py-3 text-sm">
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <Badge tone={history.source === 'SYNTHETIC' ? 'warn' : 'info'} data-testid="history-source">
            {history.source === 'SYNTHETIC' ? 'Synthetic demo history' : 'Real order history'}
          </Badge>
          <Badge tone={CONFIDENCE[history.confidence].tone} data-testid="history-confidence">
            {CONFIDENCE[history.confidence].label}
          </Badge>
          <span className="text-muted-foreground">
            {history.units} units in {history.distinctOrders} orders · {history.coveredDays} of {history.requestedDays} days covered ({history.start} to {history.end})
          </span>
        </p>
        {history.confidence !== 'AVAILABLE' ? (
          <Notice tone="warn" role="status">
            <p>{history.confidence === 'LOW' ? 'Insufficient history: low confidence; uses covered days only.' : 'Forecast unavailable: establish contiguous historical coverage. Missing days are not zero.'}</p>
          </Notice>
        ) : null}
        <Legend
          items={[
            ['bg-chart-available', 'Available stock'],
            ['bg-chart-demand', 'Forecast demand'],
            ['bg-chart-backlog', 'Open orders without stock'],
          ]}
        />
      </div>
      <Table flush aria-label="Demand forecast" className="border-t">
        <THead>
          <TR>
            <TH>SKU</TH>
            <TH className="text-right">History</TH>
            <TH className="text-right">Forecast</TH>
            <TH className="text-right">Available</TH>
            <TH className="text-right" title="Open order units without reserved stock">
              Unbacked backlog
            </TH>
            <TH className="text-right">Invalid backing</TH>
            <TH className="text-right">Shortage</TH>
            <TH>Stock against demand</TH>
          </TR>
        </THead>
        <TBody>
          {rows.length === 0 ? (
            <EmptyRow colSpan={8}>
              No SKUs configured.{' '}
              <Link className={textLink} to="/manager/setup/skus">
                Set up SKUs
              </Link>
            </EmptyRow>
          ) : null}
          {rows.map((row) => (
            <TR key={row.skuId}>
              <TD className="font-mono font-medium">{row.skuCode}</TD>
              <QtyTD value={row.historicalUnits} />
              <NumTD>{row.forecastUnits ?? <Unavailable />}</NumTD>
              <QtyTD value={row.available} />
              <QtyTD value={row.unbackedBacklog} />
              <QtyTD value={row.invalidBacking} className={positive(row.invalidBacking) ? 'text-amber-800' : undefined} />
              {row.shortage === null ? (
                <NumTD>
                  <Unavailable />
                </NumTD>
              ) : (
                <QtyTD value={row.shortage} className={positive(row.shortage) ? 'font-semibold text-red-700' : undefined} />
              )}
              <TD className="w-1/4 min-w-44 align-middle">
                <DemandBars available={row.available} forecast={row.forecastUnits} backlog={row.unbackedBacklog} demand={row.demand} max={max} />
              </TD>
            </TR>
          ))}
        </TBody>
      </Table>
      <Explanation>
        Forecast = historical units ÷ covered days × planning days × (1 + uplift), rounded up; it excludes current orders. Shortage = forecast + unbacked backlog − available, never below zero. Expected receipts are not counted.
      </Explanation>
    </Panel>
  );
}

const Unavailable = () => <span className="text-muted-foreground">Unavailable</span>;

function Legend({ items }: { items: [color: string, label: string][] }) {
  return (
    <ul className="flex flex-wrap gap-x-5 gap-y-1 text-[0.8125rem] text-muted-foreground">
      {items.map(([color, label]) => (
        <li key={label} className="flex items-center gap-1.5">
          <span aria-hidden="true" className={`size-2.5 rounded-sm ${color}`} />
          {label}
        </li>
      ))}
    </ul>
  );
}

function DemandBars({ available, forecast, backlog, demand, max }: { available: string; forecast: string | null; backlog: string; demand: bigint | null; max: bigint }) {
  if (demand === null || forecast === null) return <Unavailable />;
  const bar = (value: bigint, color: string, title: string) => (value > 0n ? <div className={`h-2 min-w-0.5 rounded-r-sm ${color}`} style={{ width: `${max === 0n ? 0 : Number((value * 1000n) / max) / 10}%` }} title={title} /> : null);
  return (
    <div className="space-y-0.5" role="img" aria-label={`Available ${available}; demand plus backlog ${demand}`}>
      <div className="flex h-2">{bar(BigInt(available), 'bg-chart-available', `Available: ${available}`)}</div>
      <div className="flex h-2 gap-0.5">
        {bar(BigInt(forecast), 'bg-chart-demand', `Forecast: ${forecast}`)}
        {bar(BigInt(backlog), 'bg-chart-backlog', `Open orders without stock: ${backlog}`)}
      </div>
    </div>
  );
}

const OPERATION_LABELS = { receiving: 'Receiving', putaway: 'Putaway', picking: 'Picking', packing: 'Packing (orders)' } as const;

function Workforce({ workforce, currency }: { workforce: PlanningReport['workforce']; currency: string }) {
  const most = Math.max(0, ...workforce.operations.map((operation) => Number(operation.hours ?? 0)));
  const short = positive(workforce.gap);
  return (
    <Panel id="workforce" title="Workforce plan" description={`${workforce.planningDays} planning days · ${workforce.forecastOrders ?? 'unavailable'} forecast orders · ${workforce.existingOrders} open orders still to pack`} flush>
      <dl className="grid gap-4 px-4 py-3 sm:grid-cols-3 lg:grid-cols-5">
        <Figure label="Total hours" value={workforce.totalHours} />
        <Figure label="Required workers" value={workforce.requiredWorkers} />
        <Figure label="Available workers" value={workforce.availableWorkers} missing="Unknown" />
        <Figure label="Staffing gap" value={workforce.gap} bad={short} />
        <Figure label="Labour cost" value={workforce.labourCost ? `${currency} ${workforce.labourCost.display}` : null} title={workforce.labourCost ? `Exact: ${workforce.labourCost.exact}` : undefined} />
      </dl>
      {workforce.limitations.length > 0 ? (
        <div className="px-4 pb-3">
          <Notice tone="warn" title="What this plan leaves out">
            <ul className="list-disc space-y-0.5 pl-4">
              {workforce.limitations.map((limitation) => (
                <li key={limitation}>{limitation}</li>
              ))}
            </ul>
          </Notice>
        </div>
      ) : null}
      <Table flush aria-label="Workforce plan" className="border-t">
        <THead>
          <TR>
            <TH>Operation</TH>
            <TH className="text-right">Known workload</TH>
            <TH className="text-right">Additional forecast</TH>
            <TH className="text-right">Rate per hour</TH>
            <TH className="text-right">Hours</TH>
            <TH>Hours compared</TH>
          </TR>
        </THead>
        <TBody>
          {workforce.operations.map((operation) => (
            <TR key={operation.operation}>
              <TD className="font-medium">{OPERATION_LABELS[operation.operation]}</TD>
              <QtyTD value={operation.knownWorkload} />
              <NumTD>{operation.forecastWorkload ?? <Unavailable />}</NumTD>
              <NumTD>{operation.rate ?? <Badge tone="warn">Unknown</Badge>}</NumTD>
              <NumTD className="font-medium">{operation.hours ?? <Unavailable />}</NumTD>
              <TD className="w-1/4 min-w-36 align-middle">{operation.hours === null ? null : <Meter className="h-2" value={Number(operation.hours)} total={most} label={`${OPERATION_LABELS[operation.operation]}: ${operation.hours} hours`} />}</TD>
            </TR>
          ))}
        </TBody>
      </Table>
      <Explanation>
        Workers = total hours ÷ (productive hours × planning days), rounded up. Known-workload hours with configured rates: {workforce.knownHours}. Receiving counts what is due or overdue; putaway also counts goods waiting at the dock; picking excludes what is already picked. Forecast packing uses historical units per order.
      </Explanation>
    </Panel>
  );
}

function Figure({ label, value, missing = 'Unavailable', bad = false, title }: { label: string; value: string | null; missing?: string; bad?: boolean; title?: string }) {
  return (
    <div title={title}>
      <dt className="text-[0.8125rem] text-muted-foreground">{label}</dt>
      <dd className={value === null ? 'text-sm text-muted-foreground' : `text-lg font-semibold tabular-nums ${bad ? 'text-red-700' : ''}`}>{value ?? missing}</dd>
    </div>
  );
}

const Explanation = ({ children }: { children: ReactNode }) => <p className="border-t px-4 py-2.5 text-xs leading-5 text-muted-foreground">{children}</p>;

const ESTIMATES = {
  physical: ['Physical stock', 'All identified goods in the building'],
  available: ['Available stock', 'Can be reserved now'],
  damaged: ['Damaged stock', 'Still in the building'],
  nearExpiry: ['Near-expiry stock', 'Expires within the near-expiry days'],
  loss: ['Recorded losses', 'At the cost when each loss was recorded'],
} as const;

function Financials({ data, skus }: { data: PlanningReport['financials']; skus: ReadonlyMap<string, string> }) {
  return (
    <Panel id="financials" title={`Financial estimates · ${data.currency}`} description="Estimates from configured unit costs, not an accounting valuation. The rows overlap: do not add them up." flush>
      <Table flush aria-label="Financial estimates">
        <THead>
          <TR>
            <TH>Estimate</TH>
            <TH className="text-right">Known value</TH>
            <TH className="text-right">Exact subtotal</TH>
            <TH>Units without a cost</TH>
          </TR>
        </THead>
        <TBody>
          {(Object.keys(ESTIMATES) as (keyof typeof ESTIMATES)[]).map((key) => (
            <TR key={key}>
              <TD>
                <span className="font-medium">{ESTIMATES[key][0]}</span>
                <span className="block text-xs text-muted-foreground">{ESTIMATES[key][1]}</span>
              </TD>
              <NumTD className="font-semibold">{data[key].display}</NumTD>
              <NumTD className="text-muted-foreground">{data[key].exact}</NumTD>
              <TD>{positive(data[key].unknownUnits) ? <Badge tone="warn">{data[key].unknownUnits} not valued</Badge> : <span className="text-muted-foreground">None</span>}</TD>
            </TR>
          ))}
        </TBody>
      </Table>
      <div className="space-y-3 border-t p-4">
        {positive(data.unidentifiedUnits) ? <p className="text-sm">{data.unidentifiedUnits} unidentified units are in custody and have no value here until they are identified.</p> : null}
        <Disclosure title={`Cost evidence of recorded losses (${data.losses.length})`}>
          {data.losses.length === 0 ? <p className="text-sm text-muted-foreground">No losses recorded.</p> : null}
          <ul className="space-y-1.5 text-sm">
            {data.losses.map((loss) => (
              <li key={loss.movementId}>
                {new Date(loss.occurredAt).toLocaleString()} · <span className="font-mono">{skus.get(loss.skuId) ?? loss.skuId}</span> · {loss.quantity} × {loss.unitCostSnapshot ?? 'unknown cost'}
                <span className="block break-all font-mono text-xs text-muted-foreground">
                  movement {loss.movementId} · operation {loss.operationId}
                </span>
              </li>
            ))}
          </ul>
        </Disclosure>
      </div>
    </Panel>
  );
}

function Storage({ locations }: { locations: PlanningReport['locations'] }) {
  return (
    <Panel id="storage" title="Storage utilization" description="Fullest first. Load = stored + unidentified + already directed there." flush>
      <Table flush aria-label="Storage utilization">
        <THead>
          <TR>
            <TH>Location</TH>
            <TH className="text-right">Stored</TH>
            <TH className="text-right">Unidentified</TH>
            <TH className="text-right">Incoming</TH>
            <TH>Units / capacity</TH>
            <TH>Weight / limit</TH>
          </TR>
        </THead>
        <TBody>
          {locations.length === 0 ? <EmptyRow colSpan={6}>No locations configured.</EmptyRow> : null}
          {byUtilization(locations).map((location) => (
            <TR key={location.locationId}>
              <TD>
                <CodeLink to={`/manager/setup/locations/${location.locationId}`}>{location.code}</CodeLink>
              </TD>
              <QtyTD value={location.physicalUnits} />
              <QtyTD value={location.unidentifiedUnits} />
              <QtyTD value={location.pendingUnits} />
              <Utilization what="units" pct={location.unitUtilizationPct} text={`${location.effectiveUnits} / ${location.unitCapacity ?? 'no limit'}`} />
              <Utilization
                what="weight"
                pct={location.weightUtilizationPct}
                text={`${location.effectiveGrams === null ? 'Unknown' : formatKg(Number(location.effectiveGrams))} / ${location.maxWeightGrams === null ? 'no limit' : formatKg(Number(location.maxWeightGrams))}`}
              />
            </TR>
          ))}
        </TBody>
      </Table>
    </Panel>
  );
}

function Utilization({ what, pct, text }: { what: string; pct: string | null; text: string }) {
  return (
    <TD className="min-w-44">
      <span className="flex justify-between gap-3 tabular-nums">
        <span>{text}</span>
        {pct === null ? null : <span className="font-medium">{pct}%</span>}
      </span>
      {pct === null ? null : <Meter className="mt-1" value={Number(pct)} total={100} tone={utilizationTone(Number(pct), 100)} label={`${pct}% of ${what}`} />}
    </TD>
  );
}
