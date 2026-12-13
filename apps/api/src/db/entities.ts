import { EntitySchema } from 'typeorm';
import type { Role } from '@wms/contracts';

/** Every application table lives in the private `wms` schema (D-025). */
export const WMS_SCHEMA = 'wms';

// EntitySchema (not decorators) keeps the entities usable from esbuild-based tooling
// (tsx, Vitest) without emitDecoratorMetadata. Column types are always explicit.

export interface WarehouseRecord {
  id: string;
  code: string;
  name: string;
  timezone: string;
  currency: string;
  createdAt: Date;
  updatedAt: Date;
}

export const WarehouseEntity = new EntitySchema<WarehouseRecord>({
  name: 'Warehouse',
  schema: WMS_SCHEMA,
  tableName: 'warehouses',
  columns: {
    id: { type: 'uuid', primary: true },
    code: { type: 'text' },
    name: { type: 'text' },
    timezone: { type: 'text' },
    currency: { type: 'text' },
    createdAt: { type: 'timestamptz', name: 'created_at', createDate: true },
    updatedAt: { type: 'timestamptz', name: 'updated_at', updateDate: true },
  },
});

export interface UserRecord {
  id: string;
  username: string;
  displayName: string;
  passwordHash: string;
  active: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export const UserEntity = new EntitySchema<UserRecord>({
  name: 'User',
  schema: WMS_SCHEMA,
  tableName: 'users',
  columns: {
    id: { type: 'uuid', primary: true },
    username: { type: 'text' },
    displayName: { type: 'text', name: 'display_name' },
    passwordHash: { type: 'text', name: 'password_hash' },
    active: { type: 'boolean' },
    createdAt: { type: 'timestamptz', name: 'created_at', createDate: true },
    updatedAt: { type: 'timestamptz', name: 'updated_at', updateDate: true },
  },
});

export interface UserSessionRecord {
  id: string;
  userId: string;
  tokenHash: string;
  createdAt: Date;
  expiresAt: Date;
  revokedAt: Date | null;
}

export const UserSessionEntity = new EntitySchema<UserSessionRecord>({
  name: 'UserSession',
  schema: WMS_SCHEMA,
  tableName: 'user_sessions',
  columns: {
    id: { type: 'uuid', primary: true },
    userId: { type: 'uuid', name: 'user_id' },
    tokenHash: { type: 'text', name: 'token_hash' },
    createdAt: { type: 'timestamptz', name: 'created_at', createDate: true },
    expiresAt: { type: 'timestamptz', name: 'expires_at' },
    revokedAt: { type: 'timestamptz', name: 'revoked_at', nullable: true },
  },
});

export interface WarehouseMembershipRecord {
  id: string;
  warehouseId: string;
  userId: string;
  role: Role;
  active: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export const WarehouseMembershipEntity = new EntitySchema<WarehouseMembershipRecord>({
  name: 'WarehouseMembership',
  schema: WMS_SCHEMA,
  tableName: 'warehouse_memberships',
  columns: {
    id: { type: 'uuid', primary: true },
    warehouseId: { type: 'uuid', name: 'warehouse_id' },
    userId: { type: 'uuid', name: 'user_id' },
    role: { type: 'text' },
    active: { type: 'boolean' },
    createdAt: { type: 'timestamptz', name: 'created_at', createDate: true },
    updatedAt: { type: 'timestamptz', name: 'updated_at', updateDate: true },
  },
});

export const ENTITIES = [WarehouseEntity, UserEntity, UserSessionEntity, WarehouseMembershipEntity];
