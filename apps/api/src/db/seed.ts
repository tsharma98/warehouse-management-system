import type { Role } from '@wms/contracts';
import { roleSchema } from '@wms/contracts';
import type { DataSource } from 'typeorm';
import { z } from 'zod';
import { hashPassword } from '../modules/auth/passwords.js';

export const MIN_SEED_PASSWORD_LENGTH = 12;

function isIanaTimeZone(value: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

export const seedInputSchema = z
  .object({
    warehouse: z.object({
      code: z.string().regex(/^[A-Z0-9][A-Z0-9_-]{0,31}$/, 'upper-case letters, digits, _ or -'),
      name: z.string().trim().min(1).max(120),
      timezone: z.string().refine(isIanaTimeZone, 'must be an IANA time zone such as Asia/Kolkata'),
      currency: z.string().regex(/^[A-Z]{3}$/),
    }),
    users: z
      .array(
        z.object({
          username: z.string().regex(/^[a-z0-9][a-z0-9._-]{2,63}$/, 'lower-case, 3-64 characters'),
          displayName: z.string().trim().min(1).max(120),
          password: z.string().min(MIN_SEED_PASSWORD_LENGTH).max(1024),
          role: roleSchema,
        }),
      )
      .min(1),
  })
  .refine((input) => new Set(input.users.map((user) => user.username)).size === input.users.length, {
    message: 'usernames must be distinct',
  });
export type SeedInput = z.infer<typeof seedInputSchema>;

export interface SeedResult {
  warehouseId: string;
  users: { username: string; userId: string; role: Role }[];
}

/**
 * Idempotent synthetic demo setup: one warehouse and its users/memberships. Re-running
 * resets the seeded users' passwords and revokes their sessions. Creates no inventory
 * (operational inventory is seeded through commands in later slices).
 */
export async function seedDemoData(dataSource: DataSource, rawInput: SeedInput): Promise<SeedResult> {
  const input = seedInputSchema.parse(rawInput);
  // Hash outside the transaction to keep it short.
  const hashes = await Promise.all(input.users.map((user) => hashPassword(user.password)));

  return dataSource.transaction(async (manager) => {
    const { warehouse } = input;
    const [warehouseRow] = await manager.query<{ id: string }[]>(
      `INSERT INTO wms.warehouses (code, name, timezone, currency)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (code) DO UPDATE
         SET name = EXCLUDED.name, timezone = EXCLUDED.timezone, currency = EXCLUDED.currency, updated_at = now()
       RETURNING id`,
      [warehouse.code, warehouse.name, warehouse.timezone, warehouse.currency],
    );
    if (!warehouseRow) throw new Error('Warehouse upsert returned no row');

    const users: SeedResult['users'] = [];
    for (const [index, user] of input.users.entries()) {
      const [userRow] = await manager.query<{ id: string }[]>(
        `INSERT INTO wms.users (username, display_name, password_hash)
         VALUES ($1, $2, $3)
         ON CONFLICT (username) DO UPDATE
           SET display_name = EXCLUDED.display_name, password_hash = EXCLUDED.password_hash,
               active = true, updated_at = now()
         RETURNING id`,
        [user.username, user.displayName, hashes[index]],
      );
      if (!userRow) throw new Error('User upsert returned no row');
      await manager.query(
        `UPDATE wms.user_sessions SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL`,
        [userRow.id],
      );
      await manager.query(
        `INSERT INTO wms.warehouse_memberships (warehouse_id, user_id, role)
         VALUES ($1, $2, $3)
         ON CONFLICT (warehouse_id, user_id) DO UPDATE
           SET role = EXCLUDED.role, active = true, updated_at = now()`,
        [warehouseRow.id, userRow.id, user.role],
      );
      users.push({ username: user.username, userId: userRow.id, role: user.role });
    }
    return { warehouseId: warehouseRow.id, users };
  });
}
