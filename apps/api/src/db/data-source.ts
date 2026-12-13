import pg from 'pg';
import { DataSource } from 'typeorm';
import { MIGRATIONS } from '../../migrations/index.js';
import type { DatabaseConfig } from '../config.js';
import { ENTITIES, WMS_SCHEMA } from './entities.js';

const DATE_OID = 1082;
const keepAsString = (value: string): string => value;

function getTypeParser(oid: number): (value: string) => unknown {
  if (oid === DATE_OID) return keepAsString;
  return pg.types.getTypeParser(oid, 'text') as (value: string) => unknown;
}

/**
 * Per-pool type parsers (the app uses text-format results only). DATE (OID 1082) stays a
 * `YYYY-MM-DD` string: pg's default parser would build a Date at local midnight, shifting the
 * calendar day in non-UTC time zones. int8 and numeric already arrive as strings and must
 * never be blindly cast (ARCHITECTURE §2).
 */
export const pgTypeParsers: pg.CustomTypesConfig = { getTypeParser };

export function createDataSource(database: DatabaseConfig, applicationName: string): DataSource {
  return new DataSource({
    type: 'postgres',
    url: database.url,
    ssl: database.ssl,
    schema: WMS_SCHEMA,
    entities: ENTITIES,
    migrations: MIGRATIONS,
    migrationsTableName: 'migrations',
    migrationsTransactionMode: 'all',
    synchronize: false,
    migrationsRun: false,
    installExtensions: false,
    logging: false,
    poolSize: database.poolMax,
    connectTimeoutMS: 5_000,
    applicationName,
    extra: { types: pgTypeParsers, idleTimeoutMillis: 30_000 },
  });
}
