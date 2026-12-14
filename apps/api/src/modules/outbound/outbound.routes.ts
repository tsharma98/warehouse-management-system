import { cancelOrderSchema, departureSchema, outboundDetailSchema, outboundTaskSchema, reconcileTaskSchema, recoveryTaskSchema, releaseOrderSchema, roleSchema } from '@wms/contracts';
import { Router } from 'express';
import type { DataSource } from 'typeorm';
import { readSnapshot } from '../../db/read-snapshot.js';
import { authenticate, requireWarehouseRole } from '../../plugins/authenticate.js';
import type { AuthService } from '../auth/auth.service.js';
import { commandHandler, uuidParam } from '../operations/command-route.js';
import type { CommandRunner } from '../operations/run-command.js';
import { getOrder } from '../orders/orders.service.js';
import { cancelOrderCommand, createRecoveryCommand, reconcileOutboundTaskCommand, actualDepartureCommand } from '../recovery/recovery.commands.js';
import { custody, createOutboundTaskCommand, releaseOrderCommand } from './outbound.service.js';
export function outboundRouter(db: DataSource, auth: AuthService, cookie: string, runner: CommandRunner) {
    const r = Router({ mergeParams: true }), member = [authenticate(auth, cookie), requireWarehouseRole(auth, roleSchema.options)], manager = [authenticate(auth, cookie), requireWarehouseRole(auth, ['MANAGER'])];
    const target = (req: Parameters<typeof uuidParam>[0]) => uuidParam(req, 'orderId');
    r.post('/orders/:orderId/release', ...member, commandHandler(runner, releaseOrderCommand, releaseOrderSchema, target));
    r.post('/orders/:orderId/outbound-tasks', ...member, commandHandler(runner, createOutboundTaskCommand, outboundTaskSchema, target));
    r.post('/orders/:orderId/cancel', ...member, commandHandler(runner, cancelOrderCommand, cancelOrderSchema, target));
    r.post('/orders/:orderId/recovery-tasks', ...member, commandHandler(runner, createRecoveryCommand, recoveryTaskSchema, target));
    r.post('/orders/:orderId/reconcile-task', ...member, commandHandler(runner, reconcileOutboundTaskCommand, reconcileTaskSchema, target));
    r.post('/orders/:orderId/actual-departure', ...member, commandHandler(runner, actualDepartureCommand, departureSchema, target));
    r.get('/orders/:orderId/outbound', ...manager, async (req, res) => {
        const warehouseId = req.warehouseAccess!.warehouseId, id = target(req);
        res.json(await readSnapshot(db, async (manager) => {
            await getOrder(manager, warehouseId, id);
            const [o] = await manager.query<{
                packing_location_id: string | null;
            }[]>('SELECT packing_location_id FROM wms.orders WHERE id=$1', [id]);
            const [pkg] = await manager.query<{
                id: string;
                code: string;
                status: string;
                pack_seq: number;
                staging_location_id: string | null;
                shipment_ref: string | null;
            }[]>('SELECT * FROM wms.packages WHERE order_id=$1', [id]);
            const rows = await custody({ manager, warehouse: { id: warehouseId } }, id);
            const tasks = await manager.query<{
                id: string;
                type: string;
                status: string;
                remaining: number;
            }[]>('SELECT id,type,status,planned-confirmed-closed_short AS remaining FROM wms.tasks WHERE order_id=$1 ORDER BY created_at,id', [id]);
            const exceptions = await manager.query<{
                id: string;
                type: string;
                observed: Record<string, unknown> | null;
            }[]>("SELECT id,type,observed FROM wms.exceptions WHERE order_id=$1 AND status='OPEN' ORDER BY created_at,id", [id]);
            return outboundDetailSchema.parse({ orderId: id, packingLocationId: o!.packing_location_id, package: pkg ? { id: pkg.id, code: pkg.code, status: pkg.status, packSeq: pkg.pack_seq, stagingLocationId: pkg.staging_location_id, shipmentRef: pkg.shipment_ref } : null,
                custody: rows.map(b => ({ balanceId: b.id, commitmentId: b.commitment_id, lotId: b.lot_id, skuCode: b.sku_code, batchCode: b.batch_code, expiryDate: b.expiry_date, locationId: b.location_id, locationCode: b.location_code, condition: b.condition, quantity: b.quantity })), tasks, exceptions });
        }));
    });
    return r;
}
