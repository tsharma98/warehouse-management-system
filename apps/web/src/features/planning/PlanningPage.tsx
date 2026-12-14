import { useState } from 'react';
import { Link } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { planningReportSchema, planningSettingsSchema, updatePlanningSettingsSchema, type PlanningReport, type PlanningSettings } from '@wms/contracts';
import { apiRequest } from '@/lib/api';
import { usePendingCommand } from '@/lib/pending-command';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Card, CardHeader, CardTitle, CardContent } from '@/components/ui/card';
import { Table, THead, TBody, TR, TH, TD } from '@/components/ui/table';
const labels: Record<keyof Omit<PlanningSettings, 'version'>, string> = { lookbackDays: 'Lookback days', horizonDays: 'Planning days', upliftPct: 'Seasonal / promotional uplift %', nearExpiryDays: 'Near-expiry days', historyStartDate: 'Real history coverage begins', productiveHoursPerDay: 'Productive hours per worker per day', availableWorkers: 'Available workers every day', receivingRate: 'Receiving units/hour', putawayRate: 'Putaway units/hour', pickingRate: 'Picking units/hour', packingRate: 'Packing orders/hour', hourlyLabourCost: 'Labour cost/hour', currency: 'Reporting currency' };
function Settings({ initial, warehouseId, userId }: {
    initial: PlanningSettings;
    warehouseId: string;
    userId: string;
}) {
    const [draft, setDraft] = useState(initial), [error, setError] = useState('');
    const save = usePendingCommand({ userId, scope: `planning-settings:${warehouseId}`, operationsPath: `/api/v1/warehouses/${warehouseId}/operations`, schema: planningSettingsSchema, invalidate: ['warehouses', warehouseId] });
    return <form className="space-y-3" onSubmit={e => { e.preventDefault(); void (async () => { setError(''); const { version, ...values } = draft; const parsed = updatePlanningSettingsSchema.safeParse({ ...values, expectedVersion: version }); if (!parsed.success) {
        setError(parsed.error.issues.map(i => `${i.path.join('.')}: ${i.message}`).join('; '));
        return;
    } try {
        const next = await save.run({ method: 'POST', path: `/api/v1/warehouses/${warehouseId}/planning/settings`, body: parsed.data }, 'Save planning settings');
        if (next)
            setDraft(next);
    }
    catch (e) {
        setError((e as Error).message);
    } })(); }}>
    <p className="text-sm text-muted-foreground">Confirm that real history is complete from the coverage date, including zero-demand days. Leave unknown inputs blank. Rates are your assumptions; every worker is assumed available each planning day.</p>
    <fieldset disabled={!!save.pending} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{(Object.keys(labels) as (keyof typeof labels)[]).map(k => <label key={k} className="space-y-1 text-sm">{labels[k]}<Input aria-label={labels[k]} type={k === 'historyStartDate' ? 'date' : 'text'} value={draft[k] ?? ''} onChange={e => { const value = e.target.value; setDraft({ ...draft, [k]: ['lookbackDays', 'horizonDays', 'nearExpiryDays', 'availableWorkers'].includes(k) ? value === '' ? null : Number(value) : value === '' ? null : value }); }}/></label>)}</fieldset>
    {initial.version !== draft.version ? <p role="status">Settings changed since this form loaded. Reload before saving.</p> : null}
    {error ? <p role="alert">{error}</p> : null}
    {save.error ? <p role="alert">{save.error instanceof Error ? save.error.message : 'Unable to save settings.'}</p> : null}
    {save.pending ? <div role="status">Pending settings request. Retry sends the same saved request.<Button type="button" disabled={save.busy} onClick={() => { void save.retry().then(result => { if (result)
        setDraft(result); }); }}>Retry pending settings</Button></div> : null}
    {save.settled ? <p role="status">Planning settings saved.</p> : null}
    <Button disabled={save.busy || !!save.pending}>Save planning settings</Button>{' '}<Button type="button" variant="outline" disabled={!!save.pending} onClick={() => { setDraft(initial); setError(''); }}>Reload settings</Button>
  </form>;
}
function Financials({ data }: {
    data: PlanningReport['financials'];
}) { return <Card><CardHeader><CardTitle>Financial estimates · {data.currency}</CardTitle></CardHeader><CardContent className="space-y-3"><p className="text-sm text-muted-foreground">Current configured SKU costs; loss uses immutable event cost snapshots. Known subtotals only. Physical, damaged and near-expiry values overlap and are not additive losses. No accounting valuation or currency conversion.</p><Table aria-label="Financial estimates"><THead><TR><TH>Estimate</TH><TH>Known value</TH><TH>Exact subtotal</TH><TH>Unknown cost units</TH></TR></THead><TBody>{(['physical', 'available', 'damaged', 'nearExpiry', 'loss'] as const).map(k => <TR key={k}><TD>{({physical:'Physical stock',available:'Available stock',damaged:'Damaged stock',nearExpiry:'Near-expiry stock',loss:'Recorded losses'})[k]}</TD><TD>{data[k].display}</TD><TD>{data[k].exact}</TD><TD>{data[k].unknownUnits}</TD></TR>)}</TBody></Table><p>Unidentified physical units without SKU cost: {data.unidentifiedUnits}</p><details><summary>Loss event cost evidence ({data.losses.length})</summary>{data.losses.map(l => <p key={l.movementId} className="break-all text-sm">{l.occurredAt} · {l.skuId} · {l.quantity} × {l.unitCostSnapshot ?? 'unknown'} · movement {l.movementId} · operation {l.operationId}</p>)}</details></CardContent></Card>; }
export function PlanningPage({ warehouseId, userId }: {
    warehouseId: string;
    userId: string;
}) {
    const [source, setSource] = useState('REAL');
    const query = useQuery({ queryKey: ['warehouses', warehouseId, 'planning', source], queryFn: () => apiRequest(`/api/v1/warehouses/${warehouseId}/planning/report?historySource=${source}`, { schema: planningReportSchema }) });
    const data = query.data;
    return <div className="space-y-6"><div className="flex flex-wrap items-center justify-between gap-3"><h1 className="text-2xl font-semibold">Warehouse Intelligence Centre</h1><Button variant="outline" onClick={() => void query.refetch()}>Refresh calculations</Button></div>
    <label className="block max-w-sm text-sm">Demand evidence<Select aria-label="Demand evidence" value={source} onChange={e => setSource(e.target.value)}><option value="REAL">Real order history</option><option value="SYNTHETIC">Synthetic demo history (separate)</option></Select></label>
    {query.isPending ? <p role="status">Loading planning data…</p> : null}{query.isError ? <p role="alert">{query.error.message}</p> : null}
    {data ? <><p className="text-sm text-muted-foreground">Calculated {data.calculatedAt} · warehouse business date {data.businessDate} · planning through {data.horizonEnd}. Recommendations require manager review and authorized actions.</p>
      <Card><CardHeader><CardTitle>Planning assumptions</CardTitle></CardHeader><CardContent><Settings initial={data.settings} warehouseId={warehouseId} userId={userId}/></CardContent></Card>
      <Card><CardHeader><CardTitle>Demand forecast</CardTitle></CardHeader><CardContent className="space-y-3"><p>{data.history.source} · {data.history.confidence} · {data.history.coveredDays}/{data.history.requestedDays} covered completed days (requested {data.history.start}–{data.history.end}; covered {data.history.coverageStartDate??'none'}–{data.history.coverageEndDate??'none'}) · {data.history.units} units across {data.history.distinctOrders} distinct orders.</p><p className="text-sm text-muted-foreground">Forecast = ceil(historical units / covered days × planning days × (1 + uplift/100)). Additional future demand excludes current orders. Shortage = max(0, forecast + unbacked backlog − available). Future receipts are excluded.</p>{data.history.confidence !== 'AVAILABLE' ? <p role="status">{data.history.confidence === 'LOW' ? 'Insufficient history: low confidence; uses covered days only.' : 'Forecast unavailable: establish contiguous historical coverage. Missing days are not zero.'}</p> : null}
      <div className="overflow-x-auto"><Table aria-label="Demand forecast"><THead><TR>{['SKU', 'History', 'Forecast', 'Available', 'Unbacked backlog', 'Invalid backing', 'Shortage', 'Demand comparison'].map(h => <TH key={h}>{h}</TH>)}</TR></THead><TBody>{data.forecast.map(f => <TR key={f.skuId}><TD>{f.skuCode}</TD><TD>{f.historicalUnits}</TD><TD>{f.forecastUnits ?? 'Unavailable'}</TD><TD>{f.available}</TD><TD>{f.unbackedBacklog}</TD><TD>{f.invalidBacking}</TD><TD>{f.shortage ?? 'Unavailable'}</TD><TD><DemandBar available={f.available} demand={f.forecastUnits === null ? null : (BigInt(f.forecastUnits) + BigInt(f.unbackedBacklog)).toString()}/></TD></TR>)}</TBody></Table></div>{data.forecast.length === 0 ? <p>No SKUs configured. <Link to="/manager/setup/skus">Set up SKUs</Link>.</p> : null}</CardContent></Card>
      <Card><CardHeader><CardTitle>Workforce plan</CardTitle></CardHeader><CardContent className="space-y-3"><p>{data.workforce.planningDays} days · forecast orders {data.workforce.forecastOrders ?? 'Unavailable'} · existing unpacked/repack orders {data.workforce.existingOrders}.</p><p className="text-sm text-muted-foreground">Forecast packing uses historical units per distinct order across SKUs. Staffing = ceil(total hours / (productive hours/day × planning days)). Receiving is due/overdue expected remainder; putaway includes accepted awaiting placement and expected inbound once. Picking excludes valid picked custody. Task counts do not duplicate order workload.</p><Table aria-label="Workforce plan"><THead><TR><TH>Operation</TH><TH>Known workload</TH><TH>Additional forecast</TH><TH>Rate</TH><TH>Hours</TH></TR></THead><TBody>{data.workforce.operations.map(o => <TR key={o.operation}><TD>{o.operation}</TD><TD>{o.knownWorkload}</TD><TD>{o.forecastWorkload ?? 'Unavailable'}</TD><TD>{o.rate ?? 'Unknown'}</TD><TD>{o.hours ?? 'Unavailable'}</TD></TR>)}</TBody></Table><p>Known-workload hours with configured rates: {data.workforce.knownHours}. Total hours: {data.workforce.totalHours ?? 'Unavailable'}. Required workers: {data.workforce.requiredWorkers ?? 'Unavailable'} · available: {data.workforce.availableWorkers ?? 'Unknown'} · gap: {data.workforce.gap ?? 'Unavailable'}.</p><p>Estimated labour cost: {data.workforce.labourCost ? `${data.financials.currency} ${data.workforce.labourCost.display} (exact calculation rounded to four decimals: ${data.workforce.labourCost.exact})` : 'Unavailable'}.</p>{data.workforce.limitations.map(l => <p key={l} className="text-sm text-amber-800">{l}</p>)}</CardContent></Card>
      <Financials data={data.financials}/>
      <Card><CardHeader><CardTitle>Storage utilization</CardTitle></CardHeader><CardContent><Table aria-label="Storage utilization"><THead><TR><TH>Location</TH><TH>Physical + unidentified + pending</TH><TH>Effective units / limit</TH><TH>Unit utilization</TH><TH>Effective grams / limit</TH><TH>Weight utilization</TH></TR></THead><TBody>{data.locations.map(l => <TR key={l.locationId}><TD><Link to={`/manager/setup/locations/${l.locationId}`}>{l.code}</Link></TD><TD>{l.physicalUnits} + {l.unidentifiedUnits} + {l.pendingUnits}</TD><TD>{l.effectiveUnits} / {l.unitCapacity ?? 'No limit'}</TD><TD>{l.unitUtilizationPct === null ? 'Unknown / unconfigured' : `${l.unitUtilizationPct}%`}</TD><TD>{l.effectiveGrams ?? 'Unknown'} / {l.maxWeightGrams ?? 'No limit'}</TD><TD>{l.weightUtilizationPct === null ? 'Unknown / unconfigured' : `${l.weightUtilizationPct}%`}</TD></TR>)}</TBody></Table>{data.locations.length===0?<p>No locations configured.</p>:null}</CardContent></Card>
      <Card><CardHeader><CardTitle>Recommendations</CardTitle></CardHeader><CardContent className="space-y-3">{data.recommendations.length === 0 ? <p>No recommendation triggers in the current evidence. Check unavailable calculations above.</p> : null}{data.recommendations.map(r => <article key={r.id} className="rounded border p-3"><p className="font-medium">{r.severity} · {r.rule}</p><p>{r.evidence}</p><p className="break-all text-xs text-muted-foreground">Entity {r.entityId}</p><Link className="underline" to={r.actionHref}>{r.recommendation}</Link></article>)}</CardContent></Card>
    </> : null}</div>;
}
function DemandBar({ available, demand }: {
    available: string;
    demand: string | null;
}) { if (demand === null)
    return <span>Unavailable</span>; const a = BigInt(available), d = BigInt(demand), m = a > d ? a : d; const pct = (n: bigint) => m === 0n ? 0 : Number(n * 100n / m); return <div className="min-w-28 space-y-1" role="img" aria-label={`Available ${available}; demand plus backlog ${demand}`}><div className="h-2 rounded bg-emerald-600" style={{ width: `${pct(a)}%` }}/><div className="h-2 rounded bg-amber-500" style={{ width: `${pct(d)}%` }}/><span className="text-xs">Stock / demand</span></div>; }
