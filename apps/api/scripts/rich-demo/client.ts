import { commandResponseSchema, meResponseSchema } from '@wms/contracts';
import { createHash } from 'node:crypto';

/**
 * API client of the rich demo (DATA-01). Every command carries a deterministic Idempotency-Key
 * derived from the fixture version, the warehouse, the actor and a step name, so a second run of
 * `pnpm demo:populate` replays the stored results instead of applying anything twice.
 */

export interface Parser<T> {
  parse(value: unknown): T;
}
export const ANY: Parser<unknown> = { parse: (value) => value };

const LOOPBACK = new Set(['localhost', '127.0.0.1', '[::1]']);

/** The target API: loopback only, so the populate command can never reach a hosted environment. */
export function demoBaseUrl(env: NodeJS.ProcessEnv): string {
  const raw = (env.DEMO_URL ?? `http://localhost:${env.DEMO_PORT ?? '3200'}`).replace(/\/$/, '');
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error('DEMO_URL is not a valid URL.');
  }
  if (!LOOPBACK.has(url.hostname)) throw new Error('DEMO_URL must point at a local loopback application (hosted execution is not authorized).');
  return raw;
}

/** RFC 4122 version-5-style UUID from a name: stable across runs, unique per step. */
export function deterministicKey(...parts: string[]): string {
  const hex = createHash('sha256').update(parts.join('\u001f')).digest('hex').slice(0, 32).split('');
  hex[12] = '5';
  hex[16] = ((parseInt(hex[16]!, 16) & 0x3) | 0x8).toString(16);
  const h = hex.join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string | undefined,
    message: string,
  ) {
    super(message);
  }
}

/** Counts of commands sent through all actors. */
export const tally = { applied: 0, replayed: 0, reads: 0, held: [] as string[] };

export class Actor {
  private constructor(
    private readonly base: string,
    private readonly cookie: string,
    readonly username: string,
    readonly userId: string,
    readonly warehouseId: string,
    private readonly namespace: string,
  ) {}

  static async signIn(base: string, username: string, password: string, namespace: string): Promise<Actor> {
    const response = await fetch(`${base}/api/v1/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: new URL(base).origin },
      body: JSON.stringify({ username, password }),
    });
    if (!response.ok) throw new Error(`Sign-in of ${username} failed with HTTP ${response.status}.`);
    const cookie = response.headers.getSetCookie().map((value) => value.split(';')[0]).join('; ');
    const me = meResponseSchema.parse(await (await fetch(`${base}/api/v1/auth/me`, { headers: { Cookie: cookie } })).json());
    const membership = me.memberships[0];
    if (!membership) throw new Error(`${username} has no warehouse membership.`);
    if (me.memberships.length !== 1) throw new Error(`${username} belongs to ${me.memberships.length} warehouses; the populate users must belong only to the demo warehouse.`);
    return new Actor(base, cookie, username, me.user.id, membership.warehouseId, namespace);
  }

  async get<T>(path: string, schema: Parser<T>): Promise<T> {
    tally.reads++;
    const response = await fetch(`${this.base}/api/v1/warehouses/${this.warehouseId}${path}`, { headers: { Cookie: this.cookie } });
    if (!response.ok) throw new ApiError(response.status, undefined, `GET ${path} failed with HTTP ${response.status}: ${await response.text()}`);
    return schema.parse(await response.json());
  }

  /** A command under the deterministic key of `step`; throws on any error. */
  async run<T>(step: string, path: string, body: unknown, schema: Parser<T>, method: 'POST' | 'PUT' = 'POST'): Promise<T> {
    const key = deterministicKey(this.namespace, this.username, step);
    const response = await fetch(`${this.base}/api/v1/warehouses/${this.warehouseId}${path}`, {
      method,
      headers: { 'Content-Type': 'application/json', Origin: new URL(this.base).origin, 'Idempotency-Key': key, Cookie: this.cookie },
      body: JSON.stringify(body),
    });
    const payload = (await response.json().catch(() => ({}))) as { error?: { code?: string; message?: string } };
    if (response.status >= 400) {
      throw new ApiError(response.status, payload.error?.code, `${method} ${path} (${step}) failed with HTTP ${response.status}: ${JSON.stringify(payload)}`);
    }
    const parsed = commandResponseSchema.parse(payload);
    if (parsed.outcome === 'HELD') tally.held.push(step);
    if (parsed.replayed) tally.replayed++;
    else tally.applied++;
    return schema.parse(parsed.result);
  }
}
