import { errorEnvelopeSchema, type ErrorEnvelope } from '@wms/contracts';
import type { Express } from 'express';
import request, { type Response } from 'supertest';
import type { DataSource } from 'typeorm';
import { createApp } from '../../src/app.js';
import type { AppConfig } from '../../src/config.js';
import type { Clock } from '../../src/time.js';
import { isolatedTestUrl } from './database.js';

/** The application origin used by tests; non-browser clients must send it on mutations. */
export const ORIGIN = 'http://app.test';
export const COOKIE_NAME = 'wms_session';

export type ConfigOverrides = Partial<Omit<AppConfig, 'session' | 'loginRateLimit'>> & {
  session?: Partial<AppConfig['session']>;
  loginRateLimit?: Partial<AppConfig['loginRateLimit']>;
};

export function testConfig(overrides: ConfigOverrides = {}): AppConfig {
  const { session, loginRateLimit, ...rest } = overrides;
  return {
    env: 'test',
    port: 0,
    database: { url: isolatedTestUrl('TEST_DATABASE_URL'), ssl: false, poolMax: 4 },
    allowedOrigins: [ORIGIN],
    trustProxy: false,
    webDistDir: null,
    ...rest,
    session: { ttlHours: 1, cookieName: COOKIE_NAME, secureCookie: false, ...session },
    loginRateLimit: { max: 50, windowMs: 60_000, ...loginRateLimit },
  };
}

export function buildApp(dataSource: DataSource, overrides: ConfigOverrides = {}, clock?: Clock): Express {
  return createApp({ config: testConfig(overrides), dataSource, ...(clock ? { clock } : {}) });
}

export function login(app: Express, username: string, password: string) {
  return request(app).post('/api/v1/auth/login').set('Origin', ORIGIN).send({ username, password });
}

function setCookieHeaders(res: Response): string[] {
  const header = res.headers['set-cookie'] as unknown;
  if (Array.isArray(header)) return header as string[];
  return typeof header === 'string' ? [header] : [];
}

/** The raw Set-Cookie line for the session cookie, or undefined. */
export function sessionSetCookie(res: Response): string | undefined {
  return setCookieHeaders(res).find((line) => line.startsWith(`${COOKIE_NAME}=`));
}

/** The session token value issued by a response (throws if none was issued). */
export function sessionToken(res: Response): string {
  const line = sessionSetCookie(res);
  const token = line?.split(';')[0]?.slice(COOKIE_NAME.length + 1);
  if (!token) throw new Error(`No ${COOKIE_NAME} cookie in response`);
  return token;
}

export function cookieHeader(token: string): string {
  return `${COOKIE_NAME}=${token}`;
}

/** The `error` member of a response, validated against the shared error-envelope contract. */
export function errorOf(res: Response): ErrorEnvelope['error'] {
  return errorEnvelopeSchema.parse(res.body).error;
}
