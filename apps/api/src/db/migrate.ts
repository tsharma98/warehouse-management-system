import type { DataSource } from 'typeorm';
import { WMS_SCHEMA } from './entities.js';

/**
 * Applies pending migrations. Must run with the migration owner role. The schema is
 * bootstrapped first because TypeORM keeps its migrations table inside it (wms.migrations),
 * away from Supabase's API-exposed public schema. Returns the names of applied migrations.
 */
export async function runMigrations(dataSource: DataSource): Promise<string[]> {
  await dataSource.query(`CREATE SCHEMA IF NOT EXISTS ${WMS_SCHEMA}`);
  const applied = await dataSource.runMigrations({ transaction: 'all' });
  return applied.map((migration) => migration.name);
}
