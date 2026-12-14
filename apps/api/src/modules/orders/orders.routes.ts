import { allocationCommand } from './orders.service.js';
import { releasedWork } from '../outbound/outbound.service.js';
import { createOrderSchema, editOrderSchema, orderActionSchema, roleSchema } from '@wms/contracts';
import { Router } from 'express';
import type { DataSource } from 'typeorm';
import { readSnapshot } from '../../db/read-snapshot.js';
import { authenticate, requireWarehouseRole } from '../../plugins/authenticate.js';
import type { AuthService } from '../auth/auth.service.js';
import { commandHandler, uuidParam } from '../operations/command-route.js';
import type { CommandRunner } from '../operations/run-command.js';
import { localDate, type Clock } from '../../time.js';
import { createOrderCommand, editOrderCommand, reserveOrderCommand,  revalidateOrderCommand, orderWithEligibility } from './orders.service.js';
export function ordersRouter(db: DataSource, auth: AuthService, cookie: string, runner: CommandRunner, clock: Clock) {
    const r = Router({ mergeParams: true });
    const manager = [authenticate(auth, cookie), requireWarehouseRole(auth, ['MANAGER'])];
    const member = [authenticate(auth, cookie), requireWarehouseRole(auth, roleSchema.options)];
    r.post('/orders', ...member, commandHandler(runner, createOrderCommand, createOrderSchema, () => 'orders'));
    r.put('/orders/:orderId/lines', ...member, commandHandler(runner, editOrderCommand, editOrderSchema, req => uuidParam(req, 'orderId')));
    for (const [path, command] of [['reserve', reserveOrderCommand], ['reallocate', allocationCommand(true,releasedWork)], ['revalidate', revalidateOrderCommand]] as const)
        r.post(`/orders/:orderId/${path}`, ...member, commandHandler(runner, command, orderActionSchema, req => uuidParam(req, 'orderId')));
    const read = async (warehouseId: string, id?: string) => readSnapshot(db, async (manager) => {
        const [w] = await manager.query<{
            id: string;
            code: string;
            timezone: string;
            currency: string;
        }[]>('SELECT id,code,timezone,currency FROM wms.warehouses WHERE id=$1', [warehouseId]);
        const ctx = { manager, warehouse: w!, businessDate: localDate(clock.now(), w!.timezone) };
        if (id)
            return orderWithEligibility(ctx, id);
        const rows = await manager.query<{
            id: string;
        }[]>('SELECT id FROM wms.orders WHERE warehouse_id=$1 ORDER BY created_at DESC,id LIMIT 200', [warehouseId]);
        const items = [];
        for (const o of rows) items.push(await orderWithEligibility(ctx, o.id));
        return { items };
    });
    r.get('/orders', ...manager, async (req, res) => { res.json(await read(req.warehouseAccess!.warehouseId)); });
    r.get('/orders/:orderId', ...manager, async (req, res) => { res.json(await read(req.warehouseAccess!.warehouseId, uuidParam(req, 'orderId'))); });
    return r;
}
