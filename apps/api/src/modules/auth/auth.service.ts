import { randomUUID } from 'node:crypto';
import type { LoginRequest, MeResponse, Role } from '@wms/contracts';
import { IsNull, type DataSource, type EntityManager } from 'typeorm';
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

export interface LoginResult {
  session: IssuedSession;
  me: MeResponse;
}

type Queryable = Pick<EntityManager, 'query'>;

async function buildMe(db: Queryable, user: MeResponse['user']): Promise<MeResponse> {
  const rows = await db.query<{ warehouse_id: string; warehouse_code: string; warehouse_name: string; role: Role }[]>(
    `SELECT m.warehouse_id, w.code AS warehouse_code, w.name AS warehouse_name, m.role
       FROM wms.warehouse_memberships m
       JOIN wms.warehouses w ON w.id = m.warehouse_id
      WHERE m.user_id = $1 AND m.active
      ORDER BY w.code`,
    [user.id],
  );
  return {
    user,
    memberships: rows.map((row) => ({
      warehouseId: row.warehouse_id,
      warehouseCode: row.warehouse_code,
      warehouseName: row.warehouse_name,
      role: row.role,
    })),
  };
}

export interface AuthService {
  /**
   * Verifies credentials and issues a session; null for any failure (no reason disclosed).
   * `replacedToken` is the session this browser already holds: it is revoked in the same
   * transaction that issues the new session, so either both changes commit or neither does.
   * The response body is built inside that transaction too; nothing is committed if it fails.
   */
  login(credentials: LoginRequest, replacedToken?: string | null): Promise<LoginResult | null>;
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
    async login({ username, password }, replacedToken) {
      // Argon2 runs before the transaction, so no database lock is held while hashing.
      const user = await users.findOneBy({ username });
      if (!user || !user.active) {
        await verifyPassword(await dummyPasswordHash(), password);
        return null;
      }
      const verifiedHash = user.passwordHash;
      if (!(await verifyPassword(verifiedHash, password))) return null;

      return dataSource.transaction(async (manager) => {
        // Lock protocol (D-031): the user row before any session row. FOR SHARE conflicts with every
        // UPDATE of the user row (password reset, deactivation). A reset that committed after the
        // verification above is seen here and rejected; a reset that starts now waits until this
        // session is committed, and its revocation then includes it.
        const [current] = await manager.query<
          { id: string; username: string; display_name: string; password_hash: string; active: boolean }[]
        >(`SELECT id, username, display_name, password_hash, active FROM wms.users WHERE id = $1 FOR SHARE`, [user.id]);
        // Every reset stores a new salted Argon2 hash, so an unchanged hash means unchanged credentials.
        if (!current?.active || current.password_hash !== verifiedHash) return null;

        // A new sign-in replaces any session this browser already held.
        if (replacedToken) {
          await manager.query(
            `UPDATE wms.user_sessions SET revoked_at = statement_timestamp()
              WHERE token_hash = $1 AND revoked_at IS NULL`,
            [hashSessionToken(replacedToken)],
          );
        }

        const token = generateSessionToken();
        // Expiry is computed from the database clock, the same clock resolveSession compares against.
        const [row] = await manager.query<{ expires_at: Date }[]>(
          `INSERT INTO wms.user_sessions (id, user_id, token_hash, expires_at)
           VALUES ($1, $2, $3, now() + make_interval(hours => $4))
           RETURNING expires_at`,
          [randomUUID(), current.id, hashSessionToken(token), sessionTtlHours],
        );
        if (!row) throw new Error('Session insert returned no row');
        const me = await buildMe(manager, {
          id: current.id,
          username: current.username,
          displayName: current.display_name,
        });
        return { session: { userId: current.id, token, expiresAt: row.expires_at }, me };
      });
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
      // Revocation time is when the revoking statement runs (D-031), never an earlier transaction start.
      await sessions.update(
        { tokenHash: hashSessionToken(token), revokedAt: IsNull() },
        { revokedAt: () => 'statement_timestamp()' },
      );
    },

    async getMe(userId) {
      const user = await users.findOneByOrFail({ id: userId });
      return buildMe(dataSource, { id: user.id, username: user.username, displayName: user.displayName });
    },

    async findActiveRole(userId, warehouseId) {
      const membership = await memberships.findOneBy({ userId, warehouseId, active: true });
      return membership?.role ?? null;
    },
  };
}
