import { isIP } from 'node:net';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';

export type AppEnv = 'development' | 'test' | 'production';
export type TrustProxySetting = false | number | string[];

export interface DatabaseConfig {
  url: string;
  /** `false` disables TLS; otherwise the server certificate is always verified. */
  ssl: false | { rejectUnauthorized: true; ca?: string };
  poolMax: number;
}

export interface AppConfig {
  env: AppEnv;
  port: number;
  database: DatabaseConfig;
  /** Exact origins (scheme://host[:port]) allowed to send state-changing requests. */
  allowedOrigins: readonly string[];
  trustProxy: TrustProxySetting;
  session: { ttlHours: number; cookieName: string; secureCookie: boolean };
  loginRateLimit: { max: number; windowMs: number };
  /** Directory of the built SPA, or null when the API runs without serving it. */
  webDistDir: string | null;
}

export class ConfigError extends Error {
  override name = 'ConfigError';
}

type Env = Record<string, string | undefined>;

const SESSION_COOKIE_NAME = 'wms_session';
const DEFAULT_DEV_ORIGINS = ['http://localhost:5173', 'http://localhost:3000'];
const DEFAULT_WEB_DIST_DIR = fileURLToPath(new URL('../web/dist', apiPackageRoot()));

/** apps/api/, whether running from src/config.ts or the compiled dist/src/config.js. */
function apiPackageRoot(): URL {
  const here = new URL('.', import.meta.url);
  return here.pathname.endsWith('/dist/src/') ? new URL('../../', here) : new URL('../', here);
}

const optionalText = z
  .string()
  .optional()
  .transform((value) => (value === undefined || value.trim() === '' ? undefined : value.trim()));

const appEnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  APP_ORIGINS: optionalText,
  TRUST_PROXY: optionalText,
  SESSION_TTL_HOURS: z.coerce.number().int().min(1).max(168).default(12),
  LOGIN_RATE_LIMIT_MAX: z.coerce.number().int().min(1).max(1000).default(10),
  LOGIN_RATE_LIMIT_WINDOW_MINUTES: z.coerce.number().int().min(1).max(1440).default(15),
  WEB_DIST_DIR: optionalText,
});

const databaseEnvSchema = z.object({
  DATABASE_SSL: z.enum(['disable', 'verify-full']).optional(),
  DATABASE_SSL_CA: optionalText,
  DATABASE_POOL_MAX: z.coerce.number().int().min(1).max(50).default(10),
});

function parse<T extends z.ZodType>(schema: T, env: Env): z.infer<T> {
  const result = schema.safeParse(env);
  if (!result.success) {
    const problems = result.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`);
    throw new ConfigError(`Invalid environment configuration:\n  ${problems.join('\n  ')}`);
  }
  return result.data;
}

/**
 * Database settings for one connection URL variable. TLS is configured only through
 * DATABASE_SSL so it cannot be silently weakened by `sslmode` in a URL.
 */
export function loadDatabaseConfig(env: Env, urlVariable: string): DatabaseConfig {
  const url = env[urlVariable]?.trim();
  if (!url) throw new ConfigError(`${urlVariable} is required.`);
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new ConfigError(`${urlVariable} is not a valid connection URL.`);
  }
  if (parsed.protocol !== 'postgres:' && parsed.protocol !== 'postgresql:') {
    throw new ConfigError(`${urlVariable} must use the postgres:// scheme.`);
  }
  for (const param of ['sslmode', 'ssl', 'sslrootcert', 'sslcert', 'sslkey']) {
    if (parsed.searchParams.has(param)) {
      throw new ConfigError(`${urlVariable} must not contain "${param}"; configure TLS with DATABASE_SSL instead.`);
    }
  }

  const values = parse(databaseEnvSchema, env);
  const production = env.NODE_ENV === 'production';
  if (production && values.DATABASE_SSL === undefined) {
    throw new ConfigError('DATABASE_SSL must be set explicitly in production (verify-full or disable).');
  }
  const mode = values.DATABASE_SSL ?? 'disable';
  if (mode === 'disable') return { url, ssl: false, poolMax: values.DATABASE_POOL_MAX };
  const ca = values.DATABASE_SSL_CA?.replaceAll('\\n', '\n');
  return { url, ssl: ca ? { rejectUnauthorized: true, ca } : { rejectUnauthorized: true }, poolMax: values.DATABASE_POOL_MAX };
}

export function parseAllowedOrigins(raw: string): string[] {
  const origins = raw
    .split(',')
    .map((value) => value.trim())
    .filter((value) => value.length > 0);
  if (origins.length === 0) throw new ConfigError('APP_ORIGINS must list at least one origin.');
  for (const origin of origins) {
    let parsed: URL;
    try {
      parsed = new URL(origin);
    } catch {
      throw new ConfigError(`APP_ORIGINS entry "${origin}" is not a valid origin.`);
    }
    if ((parsed.protocol !== 'http:' && parsed.protocol !== 'https:') || parsed.origin !== origin) {
      throw new ConfigError(`APP_ORIGINS entry "${origin}" must be an exact origin such as https://wms.example.com.`);
    }
  }
  return origins;
}

const TRUST_PROXY_KEYWORDS = new Set(['loopback', 'linklocal', 'uniquelocal']);

/**
 * Proxy trust is opt-in. Only a hop count or explicit addresses/subnets are accepted:
 * `true` would let any client spoof X-Forwarded-For and evade per-IP rate limits.
 */
export function parseTrustProxy(raw: string | undefined): TrustProxySetting {
  if (raw === undefined || raw === 'false') return false;
  if (/^\d+$/.test(raw)) {
    const hops = Number(raw);
    if (hops < 1 || hops > 10) throw new ConfigError('TRUST_PROXY hop count must be between 1 and 10.');
    return hops;
  }
  if (raw === 'true') {
    throw new ConfigError('TRUST_PROXY=true is not allowed; set the proxy hop count or its addresses.');
  }
  const entries = raw.split(',').map((value) => value.trim());
  for (const entry of entries) {
    const [address, prefix, ...rest] = entry.split('/');
    const validAddress = TRUST_PROXY_KEYWORDS.has(entry) || (address !== undefined && isIP(address) !== 0);
    const validPrefix = prefix === undefined || (/^\d{1,3}$/.test(prefix) && rest.length === 0);
    if (!validAddress || !validPrefix) {
      throw new ConfigError(`TRUST_PROXY entry "${entry}" is not an IP address, subnet or known keyword.`);
    }
  }
  return entries;
}

export function loadConfig(env: Env = process.env): AppConfig {
  const values = parse(appEnvSchema, env);
  const production = values.NODE_ENV === 'production';
  if (production && values.APP_ORIGINS === undefined) {
    throw new ConfigError('APP_ORIGINS is required in production.');
  }
  return {
    env: values.NODE_ENV,
    port: values.PORT,
    database: loadDatabaseConfig(env, 'DATABASE_URL'),
    allowedOrigins: values.APP_ORIGINS ? parseAllowedOrigins(values.APP_ORIGINS) : DEFAULT_DEV_ORIGINS,
    trustProxy: parseTrustProxy(values.TRUST_PROXY),
    session: { ttlHours: values.SESSION_TTL_HOURS, cookieName: SESSION_COOKIE_NAME, secureCookie: production },
    loginRateLimit: {
      max: values.LOGIN_RATE_LIMIT_MAX,
      windowMs: values.LOGIN_RATE_LIMIT_WINDOW_MINUTES * 60_000,
    },
    webDistDir: values.WEB_DIST_DIR ?? DEFAULT_WEB_DIST_DIR,
  };
}
