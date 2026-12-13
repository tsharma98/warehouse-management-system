import { randomUUID } from 'node:crypto';
import type { LoginRequest, MeResponse, Role } from '@wms/contracts';
import { IsNull, type DataSource } from 'typeorm';
import { UserEntity, UserSessionEntity, WarehouseMembershipEntity } from '../../db/entities.js';
import { dummyPasswordHash, verifyPassword } from './passwords.js';
import { generateSessionToken, hashSessionToken } from './session-token.js';

export interface AuthenticatedUser {
  sessionId: string;
  userId: string;
  username: string;
  displayName: string;
}

export interface IssuedSession {
  userId: string;
  token: string;
  expiresAt: Date;
}

export interface AuthService {
  /** Verifies credentials and issues a session; null for any failure (no reason disclosed). */
  login(credentials: LoginRequest): Promise<IssuedSession | null>;
  /** Resolves a token to its user if the session is unrevoked, unexpired and the user is active. */
  resolveSession(token: string): Promise<AuthenticatedUser | null>;
  revokeSession(token: string): Promise<void>;
  getMe(userId: string): Promise<MeResponse>;
  /** The caller's current role in a warehouse, or null without an active membership. */
  findActiveRole(userId: string, warehouseId: string): Promise<Role | null>;
}

export function createAuthService(dataSource: DataSource, sessionTtlHours: number): AuthService {
  const users = dataSource.getRepository(UserEntity);
  const sessions = dataSource.getRepository(UserSessionEntity);
  const memberships = dataSource.getRepository(WarehouseMembershipEntity);

  return {
    async login({ username, password }) {
      const user = await users.findOneBy({ username });
      if (!user || !user.active) {
        await verifyPassword(await dummyPasswordHash(), password);
        return null;
      }
      if (!(await verifyPassword(user.passwordHash, password))) return null;

      const token = generateSessionToken();
      // Expiry is computed from the database clock, the same clock resolveSession compares against.
      const [row] = await dataSource.query<{ expires_at: Date }[]>(
        `INSERT INTO wms.user_sessions (id, user_id, token_hash, expires_at)
         VALUES ($1, $2, $3, now() + make_interval(hours => $4))
         RETURNING expires_at`,
        [randomUUID(), user.id, hashSessionToken(token), sessionTtlHours],
      );
      if (!row) throw new Error('Session insert returned no row');
      return { userId: user.id, token, expiresAt: row.expires_at };
    },

    async resolveSession(token) {
      const [row] = await dataSource.query<
        { session_id: string; user_id: string; username: string; display_name: string }[]
      >(
        `SELECT s.id AS session_id, u.id AS user_id, u.username, u.display_name
           FROM wms.user_sessions s
           JOIN wms.users u ON u.id = s.user_id
          WHERE s.token_hash = $1
            AND s.revoked_at IS NULL
            AND s.expires_at > now()
            AND u.active`,
        [hashSessionToken(token)],
      );
      return row
        ? { sessionId: row.session_id, userId: row.user_id, username: row.username, displayName: row.display_name }
        : null;
    },

    async revokeSession(token) {
      await sessions.update({ tokenHash: hashSessionToken(token), revokedAt: IsNull() }, { revokedAt: () => 'now()' });
    },

    async getMe(userId) {
      const user = await users.findOneByOrFail({ id: userId });
      const rows = await dataSource.query<
        { warehouse_id: string; warehouse_code: string; warehouse_name: string; role: Role }[]
      >(
        `SELECT m.warehouse_id, w.code AS warehouse_code, w.name AS warehouse_name, m.role
           FROM wms.warehouse_memberships m
           JOIN wms.warehouses w ON w.id = m.warehouse_id
          WHERE m.user_id = $1 AND m.active
          ORDER BY w.code`,
        [userId],
      );
      return {
        user: { id: user.id, username: user.username, displayName: user.displayName },
        memberships: rows.map((row) => ({
          warehouseId: row.warehouse_id,
          warehouseCode: row.warehouse_code,
          warehouseName: row.warehouse_name,
          role: row.role,
        })),
      };
    },

    async findActiveRole(userId, warehouseId) {
      const membership = await memberships.findOneBy({ userId, warehouseId, active: true });
      return membership?.role ?? null;
    },
  };
}
