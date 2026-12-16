import { addDays } from '../../src/time.js';
import { CAP, LOCATIONS, SKUS, batchCode, skuByCode, splitAcrossHomes, w, type Category, type LotPlan, type SkuDef } from './catalog.js';

/**
 * The rich demo's operational plan (DATA-01): pure and deterministic, so it can be unit tested and
 * re-derived identically on every run. Executed by populate.ts through the public API.
 */

// ------------------------------------------------------------------ PRNG

/** mulberry32: small deterministic PRNG. */
export function prng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ------------------------------------------------------------------ inbound

export interface ReceiveLayer {
  quantity: number;
  batch: string | null;
  /** Days after the anchor date. */
  expiresIn: number | null;
}

/** What happens to one inbound line. Quantities not listed stay where the last step left them. */
export interface InboundLine {
  sku: string;
  expected: number;
  /** Receipt confirmations by the receipt assignee (one layer per batch). */
  receive: ReceiveLayer[];
  /** QC of each received layer; omitted = no QC task yet (stock waits as PENDING_QC). */
  qc?: { accepted: number; held: number; rejected: number; stage: 'DONE' | 'OPEN' | 'STARTED'; by: string } [];
  /** Putaway of the accepted stock of each layer; omitted = accepted stock waits at the dock. */
  putaway?: 'HOME' | { stage: 'OPEN' | 'STARTED' | 'UNASSIGNED' | 'EXCEPTION'; by: string | null }[];
  /** The receipt task stops short: the worker reports the remainder and the manager closes it. */
  short?: string;
  /** The receipt task is started but not confirmed. */
  receiptStage?: 'OPEN' | 'STARTED' | 'UNASSIGNED';
}

export interface InboundPlan {
  code: string;
  dock: string;
  /** Days after the anchor date. */
  expectedIn: number;
  receiver: string | null;
  lines: InboundLine[];
  close?: string | null;
  unexpected?: (
    | { disposition: 'UNIDENTIFIED'; quantity: number; identifiers: string[]; description: string }
    | { disposition: 'ACCEPTED'; quantity: number; sku: string; note: string }
    | { disposition: 'NOT_ACCEPTED'; quantity: number; sku: string | null; description: string }
  )[];
  /** What the delivery demonstrates. */
  story: string;
}

const DOCK_BY_CAPABILITY: Record<string, string> = { [CAP.CHILLED]: 'RCV-D01', [CAP.CHEMICAL]: 'RCV-D03', [CAP.SECURE]: 'RCV-D04', [CAP.BULKY]: 'RCV-D05' };
export const dockFor = (sku: SkuDef): string => DOCK_BY_CAPABILITY[sku.requiredCapabilities[0] ?? ''] ?? 'RCV-D06';

const layer = (sku: SkuDef, lot: LotPlan): ReceiveLayer => ({ quantity: lot.quantity, batch: batchCode(sku, lot), expiresIn: sku.tracked ? (lot.expiresIn ?? null) : null });

/** Waves A and B: completed deliveries of the catalog lots, grouped by category into 12 purchase orders each. */
const WAVE_GROUPS: { categories: Category[]; slice?: [number, number] }[] = [
  { categories: ['GRO'], slice: [0, 6] },
  { categories: ['GRO'], slice: [6, 12] },
  { categories: ['DAI'], slice: [0, 4] },
  { categories: ['DAI'], slice: [4, 8] },
  { categories: ['PKG'] },
  { categories: ['BEV'] },
  { categories: ['ELE'] },
  { categories: ['APP'] },
  { categories: ['CHM'] },
  { categories: ['PCR'] },
  { categories: ['FSH'] },
  { categories: ['HOM'] },
];

const RECEIVERS = [w(1), w(2), w(3), w(4)];
const INSPECTORS = [w(5), w(6), w(7)];

function waveOrders(wave: 'A' | 'B', first: number, expectedIn: number): InboundPlan[] {
  return WAVE_GROUPS.flatMap((group, index) => {
    const skus = group.categories.flatMap((category) => {
      const all = SKUS.filter((sku) => sku.category === category);
      return group.slice ? all.slice(...group.slice) : all;
    });
    const lines: InboundLine[] = skus
      .filter((sku) => sku.lots.some((lot) => lot.wave === wave))
      .map((sku) => {
        const receive = sku.lots.filter((lot) => lot.wave === wave).map((lot) => layer(sku, lot));
        return {
          sku: sku.code,
          expected: receive.reduce((sum, item) => sum + item.quantity, 0),
          receive,
          qc: receive.map((item) => ({ accepted: item.quantity, held: 0, rejected: 0, stage: 'DONE' as const, by: INSPECTORS[index % 3]! })),
          putaway: 'HOME' as const,
        };
      });
    if (lines.length === 0) return [];
    const docks = new Set(lines.map((line) => dockFor(skuByCode(line.sku))));
    if (docks.size !== 1) throw new Error(`Purchase order group ${index} needs more than one dock.`);
    return [{
      code: `PO-${String(first + index).padStart(4, '0')}`,
      dock: [...docks][0]!,
      expectedIn: expectedIn + (index % 3),
      receiver: RECEIVERS[index % 4]!,
      lines,
      close: wave === 'A' ? null : undefined,
      story: wave === 'A' ? 'Completed and closed delivery (wave A opening stock)' : 'Completed delivery, received and stored (wave B replenishment)',
    }];
  });
}

const one = (sku: string, quantity: number, batchSuffix: string, expiresIn: number | null): ReceiveLayer => {
  const def = skuByCode(sku);
  return { quantity, batch: def.tracked ? `${batchCode(def, def.lots[0]!)!.split('-')[0]}-${batchSuffix}` : null, expiresIn: def.tracked ? expiresIn : null };
};
const cLayer = (sku: string): ReceiveLayer => {
  const def = skuByCode(sku);
  return layer(def, def.lots.find((lot) => lot.wave === 'C')!);
};

/** Scenario deliveries: each demonstrates one inbound state. */
export const SCENARIO_INBOUND: InboundPlan[] = [
  { code: 'PO-0025', dock: 'RCV-D06', expectedIn: -3, receiver: w(2), close: 'Supplier confirmed the remaining 12 units will not be shipped',
    story: 'Short delivery: 48 of 60 received, remainder reported and closed short',
    lines: [{ sku: 'BEV-SODA-750', expected: 60, receive: [one('BEV-SODA-750', 48, 'S1', 170)], qc: [{ accepted: 48, held: 0, rejected: 0, stage: 'DONE', by: w(5) }], putaway: 'HOME', short: 'Supplier shipped 48 of 60; remainder not on the truck' }] },
  { code: 'PO-0026', dock: 'RCV-D06', expectedIn: -2, receiver: w(3),
    story: 'Quality check with held and rejected units (damaged cola bottles)',
    lines: [{ sku: 'BEV-COLA-2L', expected: 72, receive: [one('BEV-COLA-2L', 72, 'Q1', 140)], qc: [{ accepted: 48, held: 16, rejected: 8, stage: 'DONE', by: w(6) }], putaway: 'HOME' }] },
  { code: 'PO-0027', dock: 'RCV-D06', expectedIn: -1, receiver: w(1),
    story: 'Received, awaiting quality check (one inspection assigned, one in progress)',
    lines: [
      { sku: 'GRO-RICE-BAS-5K', expected: 60, receive: [cLayer('GRO-RICE-BAS-5K')], qc: [{ accepted: 0, held: 0, rejected: 0, stage: 'OPEN', by: w(5) }] },
      { sku: 'GRO-DAL-TOOR-1K', expected: 80, receive: [cLayer('GRO-DAL-TOOR-1K')], qc: [{ accepted: 0, held: 0, rejected: 0, stage: 'STARTED', by: w(6) }] },
    ] },
  { code: 'PO-0028', dock: 'RCV-D06', expectedIn: -1, receiver: w(4),
    story: 'Inspected, awaiting putaway (one putaway in progress, one unassigned)',
    lines: [
      { sku: 'GRO-SUGAR-1K', expected: 100, receive: [cLayer('GRO-SUGAR-1K')], qc: [{ accepted: 100, held: 0, rejected: 0, stage: 'DONE', by: w(7) }], putaway: [{ stage: 'STARTED', by: w(9) }] },
      { sku: 'GRO-OIL-SUN-1L', expected: 100, receive: [cLayer('GRO-OIL-SUN-1L')], qc: [{ accepted: 100, held: 0, rejected: 0, stage: 'DONE', by: w(7) }], putaway: [{ stage: 'UNASSIGNED', by: null }] },
    ] },
  { code: 'PO-0029', dock: 'RCV-D06', expectedIn: 0, receiver: w(1),
    story: 'Putaway exception reported by the worker, and a putaway assigned but not started',
    lines: [
      { sku: 'PCR-SOAP-4PK', expected: 40, receive: [one('PCR-SOAP-4PK', 40, 'C1', 700)], qc: [{ accepted: 40, held: 0, rejected: 0, stage: 'DONE', by: w(5) }], putaway: [{ stage: 'EXCEPTION', by: w(10) }] },
      { sku: 'PCR-TPASTE-150', expected: 30, receive: [one('PCR-TPASTE-150', 30, 'C1', 560)], qc: [{ accepted: 30, held: 0, rejected: 0, stage: 'DONE', by: w(5) }], putaway: [{ stage: 'OPEN', by: w(8) }] },
    ] },
  { code: 'PO-0030', dock: 'RCV-D06', expectedIn: 0, receiver: w(2),
    story: 'Receipt in progress (10 of 30) and an unidentified carton held as exception custody',
    lines: [{ sku: 'HOM-CONT-3PC', expected: 30, receive: [one('HOM-CONT-3PC', 10, 'X', null)] }],
    unexpected: [{ disposition: 'UNIDENTIFIED', quantity: 6, identifiers: ['2999990000019'], description: 'Carton of kitchen towels with no matching product' }] },
  { code: 'PO-0031', dock: 'RCV-D01', expectedIn: 1, receiver: w(3),
    story: 'Expected tomorrow: chilled delivery, receipts assigned',
    lines: [{ sku: 'DAI-MILK-TON-1L', expected: 240, receive: [] }, { sku: 'DAI-CURD-400', expected: 120, receive: [] }, { sku: 'DAI-PANEER-200', expected: 80, receive: [] }] },
  { code: 'PO-0032', dock: 'RCV-D04', expectedIn: 1, receiver: null,
    story: 'Expected tomorrow: electronics delivery, receipts unassigned',
    lines: [{ sku: 'ELE-PHONE-65-128', expected: 20, receive: [] }, { sku: 'ELE-EARBUD-TWS', expected: 50, receive: [] }, { sku: 'ELE-CHRG-25W', expected: 60, receive: [] }] },
  { code: 'PO-0033', dock: 'RCV-D05', expectedIn: 2, receiver: null,
    story: 'Expected in two days: appliances, receipts unassigned',
    lines: [{ sku: 'APP-FAN-CEIL-1200', expected: 12, receive: [] }, { sku: 'APP-MIXER-750W', expected: 10, receive: [] }] },
  { code: 'PO-0034', dock: 'RCV-D06', expectedIn: 0, receiver: w(4),
    story: 'Arriving today: receipt started by the worker, nothing confirmed yet',
    lines: [{ sku: 'PKG-NOODLE-4PK', expected: 120, receive: [], receiptStage: 'STARTED' }, { sku: 'PKG-CHIPS-SALT-90', expected: 150, receive: [] }] },
  { code: 'PO-0035', dock: 'RCV-D06', expectedIn: -1, receiver: w(3),
    story: 'Unexpected goods: an extra carton accepted as restricted stock and a damaged one not accepted',
    lines: [{ sku: 'FSH-CAP-BB', expected: 20, receive: [one('FSH-CAP-BB', 20, 'X', null)], qc: [{ accepted: 20, held: 0, rejected: 0, stage: 'DONE', by: w(7) }], putaway: 'HOME' }],
    unexpected: [
      { disposition: 'ACCEPTED', quantity: 5, sku: 'FSH-TSHIRT-M-NVY', note: 'Extra carton not on the order; held as restricted stock until the buyer confirms' },
      { disposition: 'NOT_ACCEPTED', quantity: 3, sku: 'FSH-JEANS-32-BLU', description: 'Three pairs with torn packaging refused at the dock' },
    ] },
];

export const INBOUND: InboundPlan[] = [...waveOrders('A', 1, -14), ...waveOrders('B', 13, -7), ...SCENARIO_INBOUND];

/** Units each storage location receives through completed or pending putaway (its peak load). */
export function plannedStorageLoad(): Map<string, number> {
  const load = new Map<string, number>();
  const add = (code: string, quantity: number) => load.set(code, (load.get(code) ?? 0) + quantity);
  for (const order of INBOUND) {
    for (const line of order.lines) {
      if (!line.putaway || !line.qc) continue;
      const sku = skuByCode(line.sku);
      line.qc.forEach((qc) => {
        if (qc.accepted === 0) return;
        if (line.putaway === 'HOME') for (const part of splitAcrossHomes(sku, qc.accepted)) add(part.location, part.quantity);
        else add(sku.homes.at(-1)!, qc.accepted);
      });
    }
  }
  for (const gain of GAINS) add(gain.location, gain.quantity);
  return load;
}

// ------------------------------------------------------------------ storage capacity

/** Locations deliberately filled to their limit, and lightly used ones. */
export const NEAR_CAPACITY = new Set(['FWD-A10', 'CLD-C08', 'ELC-E06', 'HVY-K04', 'GEN-G09', 'RSV-A10', 'CHM-H05']);
const LIGHT = new Set(['RSV-A08', 'RSV-B04', 'GEN-G06', 'HVY-K08', 'ELC-E09']);

/** Unit capacity and weight limit of a storage location, derived from its planned peak load. */
export function storageCapacity(code: string, load: Map<string, number>): { unitCapacity: number; maxWeightG: number | null } {
  const units = load.get(code) ?? 0;
  const near = NEAR_CAPACITY.has(code);
  const factor = near ? 1.04 : LIGHT.has(code) ? 3 : 1.5;
  const unitCapacity = near ? Math.max(1, Math.ceil(units * factor)) : Math.max(40, Math.ceil((units * factor) / 10) * 10);
  const location = LOCATIONS.find((candidate) => candidate.code === code)!;
  const sku = SKUS.find((candidate) => candidate.homes.includes(code));
  // Heavy and cold racks record a weight limit with the same headroom; the rest are unit-limited.
  const weighed = ['HVY', 'CLD'].includes(location.zone) && sku;
  return { unitCapacity, maxWeightG: weighed ? Math.ceil((units * factor * sku.unitWeightG * 1.05) / 1000) * 1000 || 100_000 : null };
}

// ------------------------------------------------------------------ outbound

export type OutboundTarget =
  | 'DISPATCHED' | 'STAGED_DISPATCH_OPEN' | 'STAGED' | 'PACKED' | 'PACKING' | 'PICKING' | 'SHORT_PICK'
  | 'RELEASED_UNASSIGNED' | 'RESERVED' | 'OPEN' | 'HELD' | 'CANCELLED' | 'CANCELLED_RETURNED' | 'CANCELLED_DAMAGED' | 'CANCELLING';

export interface OutboundPlan {
  code: string;
  target: OutboundTarget;
  lines: { sku: string; quantity: number }[];
  picker: string | null;
  packer: string;
  dispatcher: string;
  packing: string;
  staging: string;
}

const BANDS: [number, number, OutboundTarget][] = [
  [1, 140, 'DISPATCHED'], [141, 143, 'STAGED_DISPATCH_OPEN'], [144, 150, 'STAGED'], [151, 160, 'PACKED'], [161, 166, 'PACKING'],
  [167, 178, 'PICKING'], [179, 180, 'SHORT_PICK'], [181, 212, 'RESERVED'], [213, 240, 'OPEN'], [241, 248, 'HELD'],
  [249, 250, 'CANCELLED'], [251, 252, 'CANCELLED_RETURNED'], [253, 253, 'CANCELLED_DAMAGED'], [254, 254, 'CANCELLING'], [255, 260, 'RELEASED_UNASSIGNED'],
];
export const targetOf = (n: number): OutboundTarget => BANDS.find(([from, to]) => n >= from && n <= to)![2];

/** Units of a SKU that become storable ACCEPTED stock (wave A and B putaways plus scenario putaways completed). */
export function storedStock(): Map<string, number> {
  const stock = new Map<string, number>();
  for (const order of INBOUND) {
    for (const line of order.lines) {
      if (line.putaway !== 'HOME' || !line.qc) continue;
      stock.set(line.sku, (stock.get(line.sku) ?? 0) + line.qc.reduce((sum, qc) => sum + qc.accepted, 0));
    }
  }
  return stock;
}

/** Share of stored stock the generated demand may use, leaving visible stock in every home. */
export const DEMAND_SHARE = 0.7;
const PICKERS = [w(11), w(12), w(13), w(14), w(15), w(16)];
const HELD_LINES: { sku: string; quantity: number }[][] = [
  [{ sku: 'ELE-PHONE-67-256', quantity: 40 }], [{ sku: 'APP-INDUCT-2000W', quantity: 35 }, { sku: 'HOM-PAN-NS-24', quantity: 2 }],
  [{ sku: 'HOM-DINNER-18PC', quantity: 30 }], [{ sku: 'APP-FAN-TBL-400', quantity: 25 }], [{ sku: 'ELE-SPKR-BT', quantity: 40 }, { sku: 'ELE-CABLE-USBC', quantity: 2 }],
  [{ sku: 'FSH-SHOE-RUN-9', quantity: 90 }], [{ sku: 'GRO-OIL-MUS-5L', quantity: 120 }], [{ sku: 'CHM-BLEACH-1L', quantity: 140 }],
];

export function outboundPlan(): OutboundPlan[] {
  const random = prng(20261216);
  const budget = new Map([...storedStock()].map(([sku, units]) => [sku, Math.floor(units * DEMAND_SHARE)]));
  const weights = SKUS.map((sku) => sku.velocity);
  const total = weights.reduce((sum, value) => sum + value, 0);
  const pickSku = (): SkuDef => {
    let roll = random() * total;
    for (const [index, sku] of SKUS.entries()) {
      roll -= weights[index]!;
      if (roll <= 0) return sku;
    }
    return SKUS.at(-1)!;
  };
  const orders: OutboundPlan[] = [];
  for (let n = 1; n <= 260; n++) {
    const target = targetOf(n);
    let lines: { sku: string; quantity: number }[];
    if (target === 'HELD') {
      lines = HELD_LINES[n - 241]!;
    } else {
      const lineCount = ['CANCELLED_RETURNED', 'CANCELLED_DAMAGED', 'CANCELLING'].includes(target) ? 1 : 1 + Math.floor(random() * 4);
      const chosen = new Map<string, number>();
      for (let attempt = 0; chosen.size < lineCount && attempt < 40; attempt++) {
        const sku = pickSku();
        if (chosen.has(sku.code)) continue;
        const fast = sku.velocity >= 8;
        const quantity = 1 + Math.floor(random() * (fast ? 4 : 2));
        if ((budget.get(sku.code) ?? 0) < quantity) continue;
        chosen.set(sku.code, quantity);
      }
      lines = [...chosen].map(([sku, quantity]) => ({ sku, quantity }));
      for (const line of lines) budget.set(line.sku, budget.get(line.sku)! - line.quantity);
    }
    orders.push({
      code: `SO-${String(n).padStart(5, '0')}`,
      target,
      lines,
      picker: target === 'RELEASED_UNASSIGNED' ? null : PICKERS[n % PICKERS.length]!,
      packer: n % 2 === 0 ? w(17) : w(18),
      dispatcher: n % 2 === 0 ? w(19) : w(20),
      packing: `PCK-${String((n % 8) + 1).padStart(2, '0')}`,
      staging: `DSP-L${String((n % 10) + 1).padStart(2, '0')}`,
    });
  }
  return orders;
}

// ------------------------------------------------------------------ end-of-run adjustments

export const LOSS = { sku: 'CHM-BLEACH-1L', location: 'CHM-H03', quantity: 3, reason: 'SYNTHETIC DEMO: three bleach bottles leaked in the rack and were discarded' };
export const GAINS = [
  { sku: 'FSH-CAP-BB', location: 'GEN-G06', quantity: 4, batch: null as string | null, expiresIn: null as number | null, reason: 'SYNTHETIC DEMO: four caps found behind the shelf during a cycle count' },
];
/** Locations blocked at the end (empty, so no reserved stock or open work is affected). */
export const BLOCKED = ['CHM-H08', 'CLD-C12'];

// ------------------------------------------------------------------ demand history

export interface HistoryRow {
  date: string;
  sku: string;
  orderKey: string;
  units: number;
}

/** Synthetic seasonal multipliers, by days before the anchor date (1 = yesterday). */
export function seasonalFactor(sku: SkuDef, daysAgo: number, weekday: number): number {
  const weekend = weekday === 0 || weekday === 6;
  let factor = weekend ? (['GRO', 'DAI', 'BEV', 'PKG'].includes(sku.category) ? 1.25 : 0.85) : 1;
  if (daysAgo >= 15 && daysAgo <= 28 && ['GRO', 'PKG', 'APP', 'HOM'].includes(sku.category)) factor *= 1.4; // festive season
  if (daysAgo <= 7 && sku.category === 'ELE') factor *= 3; // electronics sale
  if (daysAgo >= 43 && daysAgo <= 56 && sku.category === 'FSH') factor *= 2.5; // fashion clearance
  if (daysAgo <= 21 && sku.category === 'BEV') factor *= 1.4; // summer beverages
  return factor;
}

/**
 * 90 days of synthetic daily demand, aggregated into 13 weekly buckets dated at the bucket's last
 * day (the upload is limited to 1000 rows). Lookbacks that are multiples of 7 days are exact.
 */
export function demandHistory(anchor: string): { coverageStart: string; coverageEnd: string; rows: HistoryRow[] } {
  const random = prng(90);
  const days = 91; // 13 whole weeks ending yesterday
  const rows: HistoryRow[] = [];
  for (const sku of SKUS) {
    for (let week = 0; week < 13; week++) {
      let units = 0;
      for (let d = 0; d < 7; d++) {
        const daysAgo = days - week * 7 - d;
        const date = addDays(anchor, -daysAgo);
        const weekday = new Date(`${date}T00:00:00Z`).getUTCDay();
        const mean = sku.velocity * seasonalFactor(sku, daysAgo, weekday);
        units += Math.max(0, Math.round(mean * (0.75 + random() * 0.5)));
      }
      if (units === 0) continue;
      const end = addDays(anchor, -(days - week * 7 - 6));
      rows.push({ date: end, sku: sku.code, orderKey: `SYN-W${String(week + 1).padStart(2, '0')}-${sku.category}`, units });
    }
  }
  return { coverageStart: addDays(anchor, -days), coverageEnd: addDays(anchor, -1), rows };
}

/** The four promotional examples: read-only forecast runs with report overrides. */
export const PROMOTIONS = [
  { name: 'Festive season uplift', query: 'lookbackDays=28&upliftPct=30', focus: 'GRO', note: 'Grocery and packaged food ran 40% above baseline 15–28 days ago; plan the next festival with a 30% uplift.' },
  { name: 'Electronics sale', query: 'lookbackDays=7&upliftPct=15', focus: 'ELE', note: 'The last 7 days carried a 3× electronics sale; a 7-day lookback projects it forward.' },
  { name: 'Fashion clearance', query: 'lookbackDays=56&upliftPct=0', focus: 'FSH', note: 'Clearance 43–56 days ago lifts a 56-day lookback above the 28-day default.' },
  { name: 'Summer beverages', query: 'lookbackDays=21&upliftPct=20', focus: 'BEV', note: 'Beverages ran 40% higher over the last 21 days; a further 20% uplift covers the heatwave.' },
];
