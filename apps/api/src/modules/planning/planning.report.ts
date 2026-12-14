import type { PlanningQuery, PlanningReport } from '@wms/contracts';
import type { EntityManager } from 'typeorm';
import { addDays, localDate } from '../../time.js';
import { balanceStateSql, locationLoadSql, toLocationLoad, type LocationLoadRow } from '../inventory/stock-state.js';
import { settings } from './planning.settings.js';
import { Exact, max0 } from './exact.js';
type Row = Record<string, string | null>;
const bi = (n: string | number | bigint | null | undefined) => BigInt(n ?? 0);
const sum = (ns: bigint[]) => ns.reduce((a, b) => a + b, 0n);
const days = (a: string, b: string) => Math.max(0, Math.round((Date.parse(b) - Date.parse(a)) / 86400000) + 1);
/** Entire report is evaluated in the caller's READ ONLY REPEATABLE READ transaction. */
export async function report(db: EntityManager, id: string, now: Date, q: PlanningQuery): Promise<PlanningReport> {
    const config = await settings(db, id);
    const [wh] = await db.query<{
        timezone: string;
        synthetic_start_date: string | null;
        synthetic_end_date: string | null;
    }[]>('SELECT timezone,synthetic_start_date,synthetic_end_date FROM wms.warehouses WHERE id=$1', [id]);
    const today = localDate(now, wh!.timezone), lookback = q.lookbackDays ?? config.lookbackDays, horizon = q.horizonDays ?? config.horizonDays, uplift = q.upliftPct ?? config.upliftPct;
    const start = addDays(today, -lookback), end = addDays(today, -1), horizonEnd = addDays(today, horizon - 1);
    const coverageStart = q.historySource === 'REAL' ? config.historyStartDate : wh!.synthetic_start_date;
    const coverageEnd = q.historySource === 'REAL' ? end : wh!.synthetic_end_date;
    const coveredStart = coverageStart && coverageStart > start ? coverageStart : start;
    const coveredEnd = coverageEnd && coverageEnd < end ? coverageEnd : end;
    const covered = coverageStart && coverageEnd ? days(coveredStart, coveredEnd) : 0;
    const historySql = q.historySource === 'REAL'
        ? `SELECT l.sku_id,l.requested::text AS units,o.id::text AS order_key,o.demand_date FROM wms.orders o JOIN wms.order_lines l ON l.order_id=o.id WHERE o.warehouse_id=$1 AND l.active AND o.lifecycle <> 'CANCELLED'`
        : `SELECT sku_id,units::text, demand_date::text||'/'||order_key AS order_key,demand_date FROM wms.synthetic_demand WHERE warehouse_id=$1 AND operation_id=(SELECT synthetic_operation_id FROM wms.warehouses WHERE id=$1)`;
    const history = covered ? await db.query<{
        sku_id: string;
        units: string;
        order_key: string;
    }[]>(`SELECT * FROM (${historySql}) h WHERE demand_date BETWEEN $2::date AND $3::date`, [id, coveredStart, coveredEnd]) : [];
    const historicalUnits = sum(history.map(r => bi(r.units))), distinct = BigInt(new Set(history.map(r => r.order_key)).size);
    const bySku = new Map<string, bigint>();
    for (const r of history)
        bySku.set(r.sku_id, (bySku.get(r.sku_id) ?? 0n) + bi(r.units));
    const stock = await db.query<Row[]>(`SELECT s.id,s.code,s.unit_cost,
    coalesce(sum(b.quantity),0)::text AS physical,
    coalesce(sum(CASE WHEN cardinality(b.ineligible_reasons)=0 THEN greatest(0,b.quantity-b.reserved-b.claimed) ELSE 0 END),0)::text AS available,
    coalesce(sum(b.quantity) FILTER(WHERE b.condition='DAMAGED'),0)::text AS damaged,
    coalesce(sum(b.quantity) FILTER(WHERE b.expiry_date>$2::date AND b.expiry_date<=$3::date),0)::text AS near_expiry,
    coalesce(sum(b.quantity) FILTER(WHERE cardinality(b.ineligible_reasons)=0 AND b.expiry_date>$2::date AND b.expiry_date<=$3::date),0)::text AS eligible_near_expiry,
    coalesce(sum(b.quantity) FILTER(WHERE b.expiry_date<=$2::date),0)::text AS expired
    FROM wms.skus s LEFT JOIN (${balanceStateSql('$2')}) b ON b.sku_id=s.id AND b.warehouse_id=$1
    WHERE s.warehouse_id=$1 GROUP BY s.id ORDER BY s.code`, [id, today, addDays(today, config.nearExpiryDays)]);
    // S must still be executable. F is valid picked custody when accepted, compatible, unfrozen,
    // unexpired and in packing/staging; it need not be eligible STORAGE available for new allocation.
    const lines = await db.query<Row[]>(`WITH bs AS (${balanceStateSql('$2')}), backs AS (
    SELECT c.order_line_id,sum(c.h)::numeric AS shipped,
      sum(CASE WHEN cardinality(sb.ineligible_reasons)=0 THEN c.s ELSE 0 END)::numeric AS valid_s,
      sum(c.s)::numeric AS s,sum(c.f)::numeric AS f,sum(c.d)::numeric AS deficit,
      sum(coalesce(fb.valid_f,0))::numeric AS valid_f
    FROM wms.commitments c LEFT JOIN bs sb ON sb.id=c.source_balance_id
    LEFT JOIN LATERAL (SELECT sum(b.quantity) AS valid_f FROM bs b WHERE b.commitment_id=c.id
      AND b.location_type IN ('PACKING','STAGING')
      AND cardinality(array_remove(array_remove(b.ineligible_reasons,'NOT_STORAGE'),'COMMITTED_CUSTODY'))=0) fb ON true
    WHERE c.warehouse_id=$1 GROUP BY c.order_line_id)
    SELECT l.id,l.sku_id,o.id AS order_id, o.code AS order_code, l.requested::text,
      greatest(0,l.requested-coalesce(b.shipped,0)-coalesce(b.valid_s,0)-coalesce(b.valid_f,0))::text AS unbacked,
      greatest(0,l.requested-coalesce(b.shipped,0)-coalesce(b.valid_f,0))::text AS picking,
      (coalesce(b.s,0)+coalesce(b.f,0)-coalesce(b.valid_s,0)-coalesce(b.valid_f,0))::text AS invalid,
      coalesce(b.deficit,0)::text AS deficit,
      CASE WHEN p.status IN ('PACKED','STAGED') AND p.pack_seq>0 AND coalesce(b.valid_f,0)=l.requested THEN 'yes' ELSE 'no' END AS packed
    FROM wms.order_lines l JOIN wms.orders o ON o.id=l.order_id LEFT JOIN backs b ON b.order_line_id=l.id LEFT JOIN wms.packages p ON p.order_id=o.id
    WHERE l.warehouse_id=$1 AND l.active AND o.lifecycle IN ('OPEN','RESERVED','RELEASED')`, [id, today]);
    const forecasts = stock.map(s => {
        const hist = bySku.get(s.id!) ?? 0n;
        const projected = covered ? new Exact(hist, BigInt(covered)).mul(new Exact(BigInt(horizon))).mul(new Exact(1n).add(Exact.decimal(uplift).div(new Exact(100n)))).ceil() : null;
        const relevant = lines.filter(l => l.sku_id === s.id), backlog = sum(relevant.map(l => bi(l.unbacked)));
        return { skuId: s.id!, skuCode: s.code!, historicalUnits: hist.toString(), forecastUnits: projected?.toString() ?? null, available: s.available!, unbackedBacklog: backlog.toString(), invalidBacking: sum(relevant.map(l => bi(l.invalid))).toString(), shortage: projected === null ? null : max0(projected + backlog - bi(s.available)).toString(), nearExpiry: s.near_expiry!, expired: s.expired!, deficit: sum(relevant.map(l => bi(l.deficit))).toString() };
    });
    const totalForecast = covered ? sum(forecasts.map(f => bi(f.forecastUnits))) : null;
    const forecastOrders = totalForecast === null || historicalUnits === 0n || distinct === 0n ? null : new Exact(totalForecast * distinct, historicalUnits).ceil();
    const orderIds = new Set(lines.map(l => l.order_id));
    const existingPacking = BigInt([...orderIds].filter(order => lines.some(l => l.order_id === order && l.packed !== 'yes')).length);
    const [inbound] = await db.query<Row[]>(`SELECT coalesce(sum(l.expected-l.received-l.closed_short),0)::text AS units FROM wms.inbound_lines l JOIN wms.inbound_orders o ON o.id=l.inbound_order_id WHERE l.warehouse_id=$1 AND o.closed_at IS NULL AND o.expected_date<=$2::date`, [id, horizonEnd]);
    const [putaway] = await db.query<Row[]>(`SELECT coalesce(sum(b.quantity),0)::text AS units FROM (${balanceStateSql('$2')}) b WHERE b.warehouse_id=$1 AND b.condition='ACCEPTED' AND b.commitment_id IS NULL AND b.location_type IN ('RECEIVING','QC')`, [id, today]);
    const workloads = [bi(inbound!.units), bi(inbound!.units) + bi(putaway!.units), sum(lines.map(l => bi(l.picking))), existingPacking];
    const rates = [config.receivingRate, config.putawayRate, config.pickingRate, config.packingRate];
    const additional = [0n, 0n, totalForecast, forecastOrders];
    const names = ['receiving', 'putaway', 'picking', 'packing'] as const;
    let knownHours = new Exact(0n), totalHours = new Exact(0n);
    const limitations: string[] = [];
    const operations = names.map((operation, i) => {
        const rate = rates[i]!, known = workloads[i]!, future = additional[i]!;
        if (!rate)
            limitations.push(`Missing ${operation} productivity rate.`);
        if (future === null)
            limitations.push(`Unavailable ${operation} forecast: missing demand or distinct-order evidence.`);
        if (rate)
            knownHours = knownHours.add(new Exact(known).div(Exact.decimal(rate)));
        const hours = rate && future !== null ? new Exact(known + future).div(Exact.decimal(rate)) : null;
        if (hours)
            totalHours = totalHours.add(hours);
        return { operation, knownWorkload: known.toString(), forecastWorkload: future?.toString() ?? null, rate, hours: hours?.format(4) ?? null, exactHours: hours?.fraction() ?? null };
    });
    const complete = operations.every(o => o.hours !== null);
    if (!config.productiveHoursPerDay)
        limitations.push('Missing productive hours per day.');
    if (config.availableWorkers === null)
        limitations.push('Missing available worker count.');
    const required = complete && config.productiveHoursPerDay ? totalHours.div(Exact.decimal(config.productiveHoursPerDay).mul(new Exact(BigInt(horizon)))).ceil() : null;
    const labour = complete && config.hourlyLabourCost !== null ? totalHours.mul(Exact.decimal(config.hourlyLabourCost)) : null;
    const gap = required !== null && config.availableWorkers !== null ? max0(required - BigInt(config.availableWorkers)) : null;
    const money = (key: string) => { let amount = new Exact(0n), unknown = 0n; for (const s of stock) {
        const units = bi(s[key]);
        if (s.unit_cost === null)
            unknown += units;
        else
            amount = amount.add(new Exact(units).mul(Exact.decimal(s.unit_cost!)));
    } return { exact: amount.format(4), display: amount.format(2), unknownUnits: unknown.toString() }; };
    const losses = await db.query<{
        movementId: string;
        operationId: string;
        skuId: string;
        quantity: string;
        unitCostSnapshot: string | null;
        occurredAt: Date;
    }[]>(`SELECT m.id AS "movementId",m.operation_id AS "operationId",l.sku_id AS "skuId",m.quantity::text,m.unit_cost_snapshot AS "unitCostSnapshot",m.created_at AS "occurredAt" FROM wms.inventory_movements m JOIN wms.lots l ON l.id=m.lot_id WHERE m.warehouse_id=$1 AND m.type='ADJUSTMENT_LOSS' ORDER BY m.created_at,m.id`, [id]);
    let loss = new Exact(0n), unknownLoss = 0n;
    for (const l of losses) {
        if (l.unitCostSnapshot === null)
            unknownLoss += bi(l.quantity);
        else
            loss = loss.add(new Exact(bi(l.quantity)).mul(Exact.decimal(l.unitCostSnapshot)));
    }
    const [unknown] = await db.query<Row[]>('SELECT coalesce(sum(unidentified_remaining),0)::text AS units FROM wms.exceptions WHERE warehouse_id=$1', [id]);
    const loads = await db.query<LocationLoadRow[]>(locationLoadSql(), [id]);
    const locations = await db.query<{
        id: string;
        code: string;
        unit_capacity: number | null;
        max_weight_g: string | null;
    }[]>('SELECT id,code,unit_capacity,max_weight_g FROM wms.locations WHERE warehouse_id=$1 ORDER BY code', [id]);
    const utilization = (n: bigint | null, limit: bigint | null) => n === null || limit === null ? null : limit === 0n ? (n === 0n ? '0.00' : null) : new Exact(n * 100n, limit).format(2);
    const locationResults = locations.map(l => { const load = toLocationLoad(loads.find(x => x.location_id === l.id)!); return { locationId: l.id, code: l.code, physicalUnits: load.physicalUnits.toString(), pendingUnits: load.pendingUnits.toString(), unidentifiedUnits: load.unidentifiedUnits.toString(), effectiveUnits: load.effectiveUnits.toString(), effectiveGrams: load.effectiveGrams?.toString() ?? null, unitCapacity: l.unit_capacity?.toString() ?? null, maxWeightGrams: l.max_weight_g, unitUtilizationPct: utilization(load.effectiveUnits, l.unit_capacity === null ? null : bi(l.unit_capacity)), weightUtilizationPct: utilization(load.effectiveGrams, l.max_weight_g === null ? null : bi(l.max_weight_g)) }; });
    const recommendations: PlanningReport['recommendations'] = [];
    function recommend(rule: string, entityId: string, severity: 'INFO' | 'WARNING' | 'CRITICAL', evidence: string, recommendation: string, actionHref: string) { recommendations.push({ id: `${rule}/${entityId}`, rule, entityId, severity, evidence, recommendation, actionHref }); }
    for (const f of forecasts) {
        if (bi(f.shortage) > 0n)
            recommend('SHORTAGE', f.skuId, 'WARNING', `SKU ${f.skuCode}: forecast ${f.forecastUnits} + unbacked backlog ${f.unbackedBacklog} - available ${f.available} = shortage ${f.shortage}.`, 'Review inbound requirements.', '/manager/inbound');
        const s = stock.find(s => s.id === f.skuId)!;
        if (bi(f.nearExpiry) > 0n)
            recommend('NEAR_EXPIRY', f.skuId, 'WARNING', `SKU ${f.skuCode}: ${f.nearExpiry} physical units expire after ${today} through ${addDays(today, config.nearExpiryDays)}; ${s.eligible_near_expiry} units are eligible for FEFO allocation.`, 'Prioritize eligible FEFO allocation.', '/manager/orders');
        if (bi(f.expired) > 0n)
            recommend('EXPIRED', f.skuId, 'CRITICAL', `SKU ${f.skuCode}: ${f.expired} expired physical units.`, 'Inspect and reconcile restricted stock.', '/manager/adjustments');
    }
    for (const order of orderIds) {
        const deficit = sum(lines.filter(l => l.order_id === order).map(l => bi(l.deficit)));
        if (deficit > 0n)
            recommend('DEFICIT', order!, 'CRITICAL', `Order ${lines.find(l => l.order_id === order)!.order_code}: ${deficit} commitment deficit units.`, 'Review and reallocate the affected order.', `/manager/orders?order=${order}`);
    }
    if (gap !== null && gap > 0n)
        recommend('LABOUR_GAP', id, 'WARNING', `Required ${required}, available ${config.availableWorkers}, gap ${gap} over ${horizon} days.`, 'Review staffing and manual assignments.', '/manager/tasks');
    for (const l of locationResults)
        for (const [kind, units, limit] of [['UNIT', l.effectiveUnits, l.unitCapacity], ['WEIGHT', l.effectiveGrams, l.maxWeightGrams]] as const) {
            if (units === null || limit === null)
                continue;
            const n = bi(units), d = bi(limit);
            if (n * 100n < d * 85n || (d === 0n && n === 0n))
                continue;
            recommend(`CAPACITY_${kind}`, l.locationId, n > d ? 'CRITICAL' : 'WARNING', `${l.code}: effective ${units}/${limit} ${kind === 'UNIT' ? 'units' : 'grams'}, including pending incoming.`, n > d ? 'Reconcile physical placement.' : n === d ? 'Prevent capacity-increasing moves; valid claim conversion remains subject to operational validation.' : 'Review alternate storage.', `/manager/setup/locations/${l.locationId}`);
        }
    const exceptions = await db.query<{
        id: string;
        type: string;
    }[]>("SELECT id,type FROM wms.exceptions WHERE warehouse_id=$1 AND status='OPEN' ORDER BY id", [id]);
    for (const e of exceptions)
        recommend('DISCREPANCY', e.id, 'WARNING', `Open ${e.type.toLowerCase().replaceAll('_', ' ')} exception.`, 'Investigate and verify custody.', '/manager/exceptions');
    return { calculatedAt: now.toISOString(), businessDate: today, horizonEnd, settings: { ...config, lookbackDays: lookback, horizonDays: horizon, upliftPct: uplift }, history: { source: q.historySource, start, end, coverageStartDate: covered ? coveredStart : null, coverageEndDate: covered ? coveredEnd : null, coveredDays: covered, requestedDays: lookback, confidence: covered === 0 ? 'UNAVAILABLE' : covered < lookback ? 'LOW' : 'AVAILABLE', units: historicalUnits.toString(), distinctOrders: distinct.toString() }, forecast: forecasts, workforce: { planningDays: horizon, forecastOrders: forecastOrders?.toString() ?? null, existingOrders: existingPacking.toString(), operations, knownHours: knownHours.format(4), totalHours: complete ? totalHours.format(4) : null, requiredWorkers: required?.toString() ?? null, availableWorkers: config.availableWorkers?.toString() ?? null, gap: gap?.toString() ?? null, labourCost: labour ? { exact: labour.format(4), display: labour.format(2) } : null, limitations }, financials: { currency: config.currency, physical: money('physical'), available: money('available'), damaged: money('damaged'), nearExpiry: money('near_expiry'), loss: { exact: loss.format(4), display: loss.format(2), unknownUnits: unknownLoss.toString() }, unidentifiedUnits: unknown!.units!, losses: losses.map(l => ({ ...l, occurredAt: l.occurredAt.toISOString() })) }, locations: locationResults, recommendations };
}
