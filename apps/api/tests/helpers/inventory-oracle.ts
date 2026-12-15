import type { DataSource, EntityManager } from 'typeorm';
import { expect } from 'vitest';
import { CLAIMING_STATUSES_SQL, REMAINING_SQL } from '../../src/modules/inventory/stock-state.js';

/**
 * Inventory invariant oracle (ARCHITECTURE §6, TEST_PLAN "Invariant oracle"). Each check is one
 * read-only SQL query returning the violating rows (empty = holds). Run it after every mutating
 * integration scenario. Later slices append their own checks (order-line equation, unique shipment,
 * package snapshots, ...) by passing `extra` or adding to `CORE_INVARIANTS` in their own branch.
 *
 * "Explicit physical violation" (BP-04): a location referenced by an OPEN exception may exceed its
 * limits; a balance referenced by an OPEN exception is frozen and may carry more S and claims than
 * stock. Both are reported by the read models, not hidden, and are excluded here.
 */
export interface InvariantCheck {
  name: string;
  sql: string;
}

const OPEN_LOCATION_EXCEPTION = `EXISTS (SELECT FROM wms.exceptions e WHERE e.location_id = l.id AND e.status = 'OPEN')`;

const LOCATION_LOAD = `
  SELECT l.id, l.code, l.type, l.unit_capacity, l.max_weight_g,
         coalesce(p.units, 0) + coalesce(u.units, 0) + coalesce(q.units, 0) AS effective_units,
         coalesce(p.grams, 0) + coalesce(q.grams, 0) AS effective_grams,
         coalesce(p.unknown, false) OR coalesce(q.unknown, false) OR coalesce(u.units, 0) > 0 AS weight_unknown,
         cardinality(ARRAY(SELECT DISTINCT unnest(coalesce(p.skus, '{}') || coalesce(q.skus, '{}')))) AS sku_count,
         coalesce(u.units, 0) AS unidentified_units
    FROM wms.locations l
    LEFT JOIN LATERAL (
      SELECT sum(b.quantity) AS units, sum(b.quantity::bigint * s.unit_weight_g) AS grams,
             bool_or(s.unit_weight_g IS NULL) AS unknown, array_agg(DISTINCT lt.sku_id) AS skus
        FROM wms.inventory_balances b JOIN wms.lots lt ON lt.id = b.lot_id JOIN wms.skus s ON s.id = lt.sku_id
       WHERE b.location_id = l.id AND b.quantity > 0) p ON true
    LEFT JOIN LATERAL (
      SELECT sum(${REMAINING_SQL}) AS units, sum(${REMAINING_SQL}::bigint * s.unit_weight_g) AS grams,
             bool_or(s.unit_weight_g IS NULL) AS unknown, array_agg(DISTINCT t.sku_id) AS skus
        FROM wms.tasks t JOIN wms.skus s ON s.id = t.sku_id
       WHERE t.destination_location_id = l.id AND t.status IN ${CLAIMING_STATUSES_SQL} AND ${REMAINING_SQL} > 0) q ON true
    LEFT JOIN LATERAL (
      SELECT sum(e.unidentified_remaining) AS units FROM wms.exceptions e
       WHERE e.location_id = l.id AND e.unidentified_remaining > 0) u ON true`;

export const CORE_INVARIANTS: InvariantCheck[] = [
  {
    name: 'INV-01 balances are nonnegative',
    sql: `SELECT id, quantity FROM wms.inventory_balances WHERE quantity < 0`,
  },
  {
    name: 'ledger projection equals every balance',
    sql: `SELECT b.id, b.quantity, coalesce(i.n, 0) - coalesce(o.n, 0) AS projected
            FROM wms.inventory_balances b
            LEFT JOIN (SELECT destination_balance_id AS id, sum(quantity) AS n FROM wms.inventory_movements GROUP BY 1) i ON i.id = b.id
            LEFT JOIN (SELECT source_balance_id AS id, sum(quantity) AS n FROM wms.inventory_movements GROUP BY 1) o ON o.id = b.id
           WHERE b.quantity <> coalesce(i.n, 0) - coalesce(o.n, 0)`,
  },
  {
    name: 'balance version counts its movements',
    sql: `SELECT b.id, b.version, (SELECT count(*) FROM wms.inventory_movements m
                                   WHERE m.source_balance_id = b.id OR m.destination_balance_id = b.id) AS movements
            FROM wms.inventory_balances b
           WHERE b.version <> (SELECT count(*) FROM wms.inventory_movements m
                                WHERE m.source_balance_id = b.id OR m.destination_balance_id = b.id)`,
  },
  {
    name: 'movements: positive, one lot, endpoint shape by type',
    sql: `SELECT m.id, m.type FROM wms.inventory_movements m
            LEFT JOIN wms.inventory_balances sb ON sb.id = m.source_balance_id
            LEFT JOIN wms.inventory_balances db ON db.id = m.destination_balance_id
           WHERE m.quantity <= 0
              OR (sb.id IS NOT NULL AND sb.lot_id <> m.lot_id) OR (db.id IS NOT NULL AND db.lot_id <> m.lot_id)
              OR (m.type IN ('RECEIPT', 'ADJUSTMENT_GAIN', 'IDENTIFICATION') AND (sb.id IS NOT NULL OR db.id IS NULL))
              OR (m.type IN ('DISPATCH', 'ADJUSTMENT_LOSS', 'REMOVAL') AND (sb.id IS NULL OR db.id IS NOT NULL))
              OR (m.type IN ('QC', 'PUTAWAY', 'PICK', 'STAGE', 'RECOVERY', 'RESTRICTION', 'REPLENISHMENT') AND (sb.id IS NULL OR db.id IS NULL))`,
  },
  {
    name: 'D-020 Q = S + F + D + H + R, nonnegative',
    sql: `SELECT id, q, s, f, d, h, r FROM wms.commitments
           WHERE q <> s + f + d + h + r OR least(s, f, d, h, r) < 0 OR q <= 0`,
  },
  {
    name: 'INV-05 F equals associated physical custody',
    sql: `SELECT c.id, c.f, coalesce(sum(b.quantity), 0) AS custody
            FROM wms.commitments c LEFT JOIN wms.inventory_balances b ON b.commitment_id = c.id
           GROUP BY c.id, c.f HAVING c.f <> coalesce(sum(b.quantity), 0)`,
  },
  {
    name: 'S is backed by uncommitted storage custody of the same lot',
    sql: `SELECT c.id FROM wms.commitments c JOIN wms.inventory_balances b ON b.id = c.source_balance_id
           WHERE c.s > 0 AND (b.commitment_id IS NOT NULL OR b.lot_id <> c.lot_id)`,
  },
  {
    name: 'executable S + independent claims ≤ stock (unless frozen)',
    sql: `SELECT b.id, b.quantity, coalesce(rs.s, 0) AS reserved, coalesce(cl.n, 0) AS claimed
            FROM wms.inventory_balances b
            LEFT JOIN (SELECT source_balance_id, sum(s) AS s FROM wms.commitments GROUP BY 1) rs ON rs.source_balance_id = b.id
            LEFT JOIN (SELECT t.source_balance_id, sum(${REMAINING_SQL}) AS n FROM wms.tasks t
                        WHERE t.type <> 'PICK' AND t.status IN ${CLAIMING_STATUSES_SQL} GROUP BY 1) cl ON cl.source_balance_id = b.id
           WHERE coalesce(rs.s, 0) + coalesce(cl.n, 0) > b.quantity
             AND NOT EXISTS (SELECT FROM wms.exceptions e WHERE e.balance_id = b.id AND e.status = 'OPEN')`,
  },
  {
    name: 'task remaining is nonnegative',
    sql: `SELECT id FROM wms.tasks t WHERE ${REMAINING_SQL} < 0`,
  },
  {
    name: 'INV-07 unit capacity incl. unidentified and pending (unless explicit violation)',
    sql: `SELECT ld.id, ld.code, ld.effective_units, ld.unit_capacity FROM (${LOCATION_LOAD}) ld
            JOIN wms.locations l ON l.id = ld.id
           WHERE ld.unit_capacity IS NOT NULL AND ld.effective_units > ld.unit_capacity AND NOT ${OPEN_LOCATION_EXCEPTION}`,
  },
  {
    name: 'INV-15 weight incl. pending, unknown fails closed (unless explicit violation)',
    sql: `SELECT ld.id, ld.code, ld.effective_grams, ld.max_weight_g, ld.weight_unknown FROM (${LOCATION_LOAD}) ld
            JOIN wms.locations l ON l.id = ld.id
           WHERE ld.max_weight_g IS NOT NULL AND ld.effective_units > 0
             AND (ld.weight_unknown OR ld.effective_grams > ld.max_weight_g) AND NOT ${OPEN_LOCATION_EXCEPTION}`,
  },
  {
    name: 'STORAGE holds one SKU incl. pending (unless explicit violation)',
    sql: `SELECT ld.id, ld.code, ld.sku_count FROM (${LOCATION_LOAD}) ld JOIN wms.locations l ON l.id = ld.id
           WHERE ld.type = 'STORAGE' AND (ld.sku_count > 1 OR (ld.unidentified_units > 0 AND ld.sku_count > 0))
             AND NOT ${OPEN_LOCATION_EXCEPTION}`,
  },
  {
    name: 'unidentified custody: identified counter equals IDENTIFICATION movements',
    sql: `SELECT e.id, e.unidentified_identified, coalesce(sum(m.quantity), 0) AS moved
            FROM wms.exceptions e
            LEFT JOIN wms.inventory_movements m ON m.exception_id = e.id AND m.type = 'IDENTIFICATION'
           GROUP BY e.id HAVING e.unidentified_identified <> coalesce(sum(m.quantity), 0)`,
  },
  {
    // D-035: only an ADJUSTMENT layer of an expiry-controlled SKU may lack mandatory metadata.
    name: 'BP-11 lot tracking metadata and one expiry per SKU batch',
    sql: `SELECT lt.id FROM wms.lots lt JOIN wms.skus s ON s.id = lt.sku_id
           WHERE (NOT s.batch_tracked AND lt.batch_code IS NOT NULL) OR (NOT s.expiry_tracked AND lt.expiry_date IS NOT NULL)
              OR (((s.batch_tracked AND lt.batch_code IS NULL) OR (s.expiry_tracked AND lt.expiry_date IS NULL))
                  AND NOT (lt.origin = 'ADJUSTMENT' AND s.expiry_tracked))
              OR EXISTS (SELECT FROM wms.lots o WHERE o.sku_id = lt.sku_id AND o.batch_code = lt.batch_code
                           AND o.expiry_date <> lt.expiry_date)`,
  },
  {
    name: 'D-035 provenance: identified layers keep the arrival time and enter restricted custody; receipts only into receipt layers',
    sql: `SELECT lt.id FROM wms.lots lt
           WHERE lt.origin = 'IDENTIFICATION' AND NOT EXISTS (
                   SELECT FROM wms.exceptions e WHERE e.id = lt.provenance_exception_id AND e.arrival_at = lt.received_at)
          UNION ALL
          SELECT m.id FROM wms.inventory_movements m
            JOIN wms.lots lt ON lt.id = m.lot_id
            JOIN wms.inventory_balances b ON b.id = m.destination_balance_id
           WHERE (m.type = 'IDENTIFICATION' AND (lt.provenance_exception_id IS DISTINCT FROM m.exception_id
                                                 OR b.condition <> 'RESTRICTED' OR b.commitment_id IS NOT NULL))
              OR (m.type = 'RECEIPT' AND lt.origin <> 'RECEIPT')`,
  },
  {
    name: 'history rows reference a committed operation of the same warehouse',
    sql: `SELECT 'movement' AS kind, m.id FROM wms.inventory_movements m JOIN wms.operations o ON o.id = m.operation_id
           WHERE o.warehouse_id <> m.warehouse_id
          UNION ALL
          SELECT 'lot', lt.id FROM wms.lots lt JOIN wms.operations o ON o.id = lt.operation_id WHERE o.warehouse_id <> lt.warehouse_id
          UNION ALL
          SELECT 'commitment', c.id FROM wms.commitments c JOIN wms.operations o ON o.id = c.operation_id
           WHERE o.warehouse_id <> c.warehouse_id`,
  },
];

export interface InvariantViolation {
  name: string;
  rows: unknown[];
}

export async function inventoryViolations(
  db: DataSource | EntityManager,
  extra: InvariantCheck[] = [],
): Promise<InvariantViolation[]> {
  const violations: InvariantViolation[] = [];
  for (const check of [...CORE_INVARIANTS, ...extra]) {
    const rows = await db.query<unknown[]>(check.sql);
    if (rows.length > 0) violations.push({ name: check.name, rows });
  }
  return violations;
}

export async function expectInventoryInvariants(db: DataSource | EntityManager, extra: InvariantCheck[] = []): Promise<void> {
  expect(await inventoryViolations(db, extra)).toEqual([]);
}
