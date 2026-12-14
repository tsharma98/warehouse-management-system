import type { Location, LocationList, Sku, SkuList, ZoneList, locationListQuerySchema, skuListQuerySchema } from '@wms/contracts';
import type { EntityManager } from 'typeorm';
import type { z } from 'zod';
import { locationLoadSql, toLocationLoad, type LocationLoadRow } from '../inventory/stock-state.js';
import { LOCATION_COLUMNS, SKU_COLUMNS, toLocationRecord, toSkuRecord, type LocationRow, type SkuRow } from './catalog.repository.js';
import { toLocationDto, toSkuDto } from './catalog.dto.js';

/** Master-data read models. Run inside `readSnapshot`, so a page, its total and its loads agree. */

type LocationQuery = z.infer<typeof locationListQuerySchema>;
type SkuQuery = z.infer<typeof skuListQuerySchema>;

const likePattern = (q: string) => `%${q.replace(/[\\%_]/g, (match) => `\\${match}`)}%`;

export async function listZones(db: EntityManager, warehouseId: string): Promise<ZoneList> {
  const rows = await db.query<{ id: string; code: string; name: string; version: number; location_count: number }[]>(
    `SELECT z.id, z.code, z.name, z.version,
            (SELECT count(*)::int FROM wms.locations l WHERE l.zone_id = z.id) AS location_count
       FROM wms.zones z WHERE z.warehouse_id = $1 ORDER BY z.code`,
    [warehouseId],
  );
  return {
    items: rows.map((row) => ({ id: row.id, code: row.code, name: row.name, version: row.version, locationCount: row.location_count })),
  };
}

async function locationsWithLoad(db: EntityManager, warehouseId: string, rows: LocationRow[]): Promise<Location[]> {
  if (rows.length === 0) return [];
  const loads = await db.query<LocationLoadRow[]>(locationLoadSql('l.id = ANY($2::uuid[])'), [warehouseId, rows.map((row) => row.id)]);
  const byId = new Map(loads.map((load) => [load.location_id, toLocationLoad(load)]));
  return rows.map((row) => {
    const load = byId.get(row.id);
    if (!load) throw new Error(`Missing load for location ${row.id}`);
    return toLocationDto(toLocationRecord(row), load);
  });
}

export async function listLocations(db: EntityManager, warehouseId: string, query: LocationQuery): Promise<LocationList> {
  const params: unknown[] = [warehouseId];
  const where = ['l.warehouse_id = $1'];
  if (query.zoneId) where.push(`l.zone_id = $${params.push(query.zoneId)}`);
  if (query.type) where.push(`l.type = $${params.push(query.type)}`);
  if (query.active !== undefined) where.push(`l.active = $${params.push(query.active)}`);
  if (query.q) where.push(`l.code ILIKE $${params.push(likePattern(query.q))}`);
  const filter = where.join(' AND ');
  const [count] = await db.query<{ n: number }[]>(`SELECT count(*)::int AS n FROM wms.locations l WHERE ${filter}`, params);
  const rows = await db.query<LocationRow[]>(
    `SELECT ${LOCATION_COLUMNS} FROM wms.locations l JOIN wms.zones z ON z.id = l.zone_id
      WHERE ${filter} ORDER BY l.code LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
    [...params, query.limit, query.offset],
  );
  return {
    items: await locationsWithLoad(db, warehouseId, rows),
    page: { limit: query.limit, offset: query.offset, total: count?.n ?? 0 },
  };
}

export async function getLocation(db: EntityManager, warehouseId: string, locationId: string): Promise<Location | undefined> {
  const rows = await db.query<LocationRow[]>(
    `SELECT ${LOCATION_COLUMNS} FROM wms.locations l JOIN wms.zones z ON z.id = l.zone_id WHERE l.warehouse_id = $1 AND l.id = $2`,
    [warehouseId, locationId],
  );
  return (await locationsWithLoad(db, warehouseId, rows))[0];
}

export async function listSkus(db: EntityManager, warehouseId: string, query: SkuQuery): Promise<SkuList> {
  const params: unknown[] = [warehouseId];
  const where = ['s.warehouse_id = $1'];
  if (query.active !== undefined) where.push(`s.active = $${params.push(query.active)}`);
  if (query.q) {
    const index = params.push(likePattern(query.q));
    where.push(`(s.code ILIKE $${index} OR s.name ILIKE $${index}
                 OR EXISTS (SELECT FROM wms.sku_identifiers i WHERE i.sku_id = s.id AND i.active AND i.identifier ILIKE $${index}))`);
  }
  const filter = where.join(' AND ');
  const [count] = await db.query<{ n: number }[]>(`SELECT count(*)::int AS n FROM wms.skus s WHERE ${filter}`, params);
  const rows = await db.query<SkuRow[]>(
    `SELECT ${SKU_COLUMNS} FROM wms.skus s WHERE ${filter} ORDER BY s.code LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
    [...params, query.limit, query.offset],
  );
  return {
    items: rows.map((row) => toSkuDto(toSkuRecord(row))),
    page: { limit: query.limit, offset: query.offset, total: count?.n ?? 0 },
  };
}

export async function getSku(db: EntityManager, warehouseId: string, skuId: string): Promise<Sku | undefined> {
  const [row] = await db.query<SkuRow[]>(`SELECT ${SKU_COLUMNS} FROM wms.skus s WHERE s.warehouse_id = $1 AND s.id = $2`, [
    warehouseId,
    skuId,
  ]);
  return row ? toSkuDto(toSkuRecord(row)) : undefined;
}
