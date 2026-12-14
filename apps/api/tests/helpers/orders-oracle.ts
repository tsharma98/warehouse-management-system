import type { InvariantCheck } from './inventory-oracle.js';
/** Consuming-slice checks, composed with the frozen inventory oracle. R is history, not demand. */
export const ORDER_INVARIANTS: InvariantCheck[] = [
    { name: 'order demand conserves S + F + D + H without counting R', sql: `
    SELECT l.id FROM wms.order_lines l JOIN wms.orders o ON o.id=l.order_id
    LEFT JOIN wms.commitments c ON c.order_line_id=l.id
    GROUP BY l.id,o.lifecycle HAVING
      coalesce(sum(c.s::bigint+c.f+c.d+c.h),0)>l.requested
      OR (l.active AND o.lifecycle IN ('RESERVED','RELEASED') AND coalesce(sum(c.s::bigint+c.f+c.d+c.h),0)<>l.requested)
      OR ((NOT l.active OR o.lifecycle='OPEN') AND coalesce(sum(c.s::bigint+c.f+c.d+c.h),0)<>0)` },
    { name: 'commitments reference same warehouse and SKU demand', sql: `
    SELECT c.id FROM wms.commitments c JOIN wms.order_lines l ON l.id=c.order_line_id
    JOIN wms.lots lt ON lt.id=c.lot_id WHERE c.warehouse_id<>l.warehouse_id OR lt.sku_id<>l.sku_id` },
    { name: 'replacement lineage retains its order line and releases replaced demand', sql: `
    SELECT old.id FROM wms.commitments old JOIN wms.commitments replacement ON replacement.replaces_commitment_id=old.id
    GROUP BY old.id HAVING bool_or(replacement.order_line_id<>old.order_line_id OR replacement.warehouse_id<>old.warehouse_id)
      OR sum(replacement.q)>old.r` },
];
