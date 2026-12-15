import type { DataSource } from 'typeorm';
import { createDataSource } from '../../src/db/data-source.js';

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);

/**
 * Destructive tests may only touch a local database whose name ends in `_test`.
 * This refuses hosted/demo databases even if an environment variable points at one.
 */
export function isolatedTestUrl(variable: 'TEST_DATABASE_URL' | 'TEST_MIGRATION_DATABASE_URL'): string {
  const value = process.env[variable];
  if (!value) throw new Error(`${variable} is required for integration tests (see .env.example).`);
  const url = new URL(value);
  const database = decodeURIComponent(url.pathname.slice(1));
  if (!database.endsWith('_test')) throw new Error(`${variable} must name a database ending in _test (got "${database}").`);
  if (!LOCAL_HOSTS.has(url.hostname)) throw new Error(`${variable} must point at a local host (got "${url.hostname}").`);
  return value;
}

export function createTestDataSource(role: 'runtime' | 'migrator'): DataSource {
  const url = isolatedTestUrl(role === 'runtime' ? 'TEST_DATABASE_URL' : 'TEST_MIGRATION_DATABASE_URL');
  return createDataSource({ url, ssl: false, poolMax: 4 }, `wms-test-${role}`);
}

const DATA_TABLES = [
  'wms.synthetic_demand',
  'wms.package_contents',
  'wms.packages',
  'wms.orders',
  'wms.order_lines',
  'wms.inventory_movements',
  'wms.exceptions',
  'wms.tasks',
  'wms.replenishment_policies',
  'wms.inbound_lines',
  'wms.inbound_orders',
  'wms.commitments',
  'wms.inventory_balances',
  'wms.lots',
  'wms.sku_identifiers',
  'wms.skus',
  'wms.locations',
  'wms.zones',
  'wms.audit_events',
  'wms.operations',
  'wms.user_sessions',
  'wms.warehouse_memberships',
  'wms.users',
  'wms.warehouses',
];

/** Empties every data table (as the owner; the runtime role has no TRUNCATE privilege). */
export async function truncateAll(owner: DataSource): Promise<void> {
  await owner.query(`TRUNCATE ${DATA_TABLES.join(', ')}`);
}
