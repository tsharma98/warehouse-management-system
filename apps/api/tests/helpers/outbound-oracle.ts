import type { InvariantCheck } from './inventory-oracle.js';
export const OUTBOUND_INVARIANTS: InvariantCheck[] = [
    { name: 'cancelled orders have no live commitments or work', sql: `SELECT o.id FROM wms.orders o WHERE o.lifecycle='CANCELLED' AND
  (EXISTS(SELECT FROM wms.commitments c JOIN wms.order_lines l ON l.id=c.order_line_id WHERE l.order_id=o.id AND c.s+c.f+c.d+c.h<>0)
  OR EXISTS(SELECT FROM wms.tasks t WHERE t.order_id=o.id AND t.status IN ('OPEN','IN_PROGRESS','EXCEPTION')))` },
    { name: 'dispatched order and unique complete shipment agree', sql: `SELECT o.id FROM wms.orders o LEFT JOIN wms.packages p ON p.order_id=o.id
  WHERE (o.lifecycle='DISPATCHED') IS DISTINCT FROM (p.status='DISPATCHED') AND (o.lifecycle='DISPATCHED' OR p.id IS NOT NULL)` },
    { name: 'dispatched lines are complete', sql: `SELECT l.id FROM wms.order_lines l JOIN wms.orders o ON o.id=l.order_id LEFT JOIN wms.commitments c ON c.order_line_id=l.id
  WHERE o.lifecycle='DISPATCHED' AND l.active GROUP BY l.id HAVING sum(c.h)<>l.requested OR sum(c.s+c.f+c.d)<>0` },
    { name: 'current packed snapshot equals custody by commitment and layer', sql: `WITH actual AS
  (SELECT p.id,p.pack_seq,c.id AS commitment_id,c.lot_id,sum(b.quantity) AS quantity FROM wms.packages p JOIN wms.order_lines l ON l.order_id=p.order_id
   JOIN wms.commitments c ON c.order_line_id=l.id JOIN wms.inventory_balances b ON b.commitment_id=c.id WHERE p.status IN ('PACKED','STAGED') AND b.quantity>0 GROUP BY p.id,c.id),
  snapshot AS (SELECT s.* FROM wms.package_contents s JOIN wms.packages p ON p.id=s.package_id AND p.pack_seq=s.pack_seq WHERE p.status IN ('PACKED','STAGED'))
  SELECT coalesce(a.id,s.package_id) FROM actual a FULL JOIN snapshot s ON s.package_id=a.id AND s.commitment_id=a.commitment_id AND s.lot_id=a.lot_id WHERE a.quantity IS DISTINCT FROM s.quantity::bigint` },
    { name: 'staged package custody is at its recorded staging destination', sql: `SELECT b.id FROM wms.packages p JOIN wms.order_lines l ON l.order_id=p.order_id JOIN wms.commitments c ON c.order_line_id=l.id JOIN wms.inventory_balances b ON b.commitment_id=c.id WHERE p.status='STAGED' AND b.quantity>0 AND b.location_id IS DISTINCT FROM p.staging_location_id` },
    { name: 'outbound task commitments belong to their order', sql: `SELECT t.id FROM wms.tasks t JOIN wms.commitments c ON c.id=t.commitment_id JOIN wms.order_lines l ON l.id=c.order_line_id WHERE t.order_id IS NOT NULL AND (t.order_id<>l.order_id OR t.warehouse_id<>l.warehouse_id)` },
];
