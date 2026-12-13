import { describe, expect, it } from 'vitest';
import { ConfigError, loadConfig, loadDatabaseConfig, parseAllowedOrigins, parseTrustProxy } from '../../src/config.js';

const DB_URL = 'postgres://wms_runtime:secret@localhost:5432/wms';

describe('loadConfig', () => {
  it('uses development defaults: no secure cookie, local origins, no proxy trust', () => {
    const config = loadConfig({ DATABASE_URL: DB_URL });
    expect(config.env).toBe('development');
    expect(config.session.secureCookie).toBe(false);
    expect(config.allowedOrigins).toEqual(['http://localhost:5173', 'http://localhost:3000']);
    expect(config.trustProxy).toBe(false);
    expect(config.database.ssl).toBe(false);
  });

  it('enables secure cookies in production and requires explicit origins and TLS mode', () => {
    expect(() => loadConfig({ NODE_ENV: 'production', DATABASE_URL: DB_URL, DATABASE_SSL: 'verify-full' })).toThrow(
      /APP_ORIGINS is required/,
    );
    expect(() => loadConfig({ NODE_ENV: 'production', DATABASE_URL: DB_URL, APP_ORIGINS: 'https://wms.example' })).toThrow(
      /DATABASE_SSL must be set/,
    );
    const config = loadConfig({
      NODE_ENV: 'production',
      DATABASE_URL: DB_URL,
      DATABASE_SSL: 'verify-full',
      APP_ORIGINS: 'https://wms.example',
    });
    expect(config.session.secureCookie).toBe(true);
    expect(config.database.ssl).toEqual({ rejectUnauthorized: true });
  });

  it('reports invalid numeric settings', () => {
    expect(() => loadConfig({ DATABASE_URL: DB_URL, SESSION_TTL_HOURS: '0' })).toThrow(ConfigError);
  });
});

describe('loadDatabaseConfig', () => {
  it('rejects TLS settings embedded in the URL so verification cannot be weakened', () => {
    expect(() => loadDatabaseConfig({ DATABASE_URL: `${DB_URL}?sslmode=require` }, 'DATABASE_URL')).toThrow(/sslmode/);
  });

  it('always verifies certificates when TLS is enabled and accepts an escaped PEM CA', () => {
    const config = loadDatabaseConfig(
      { DATABASE_URL: DB_URL, DATABASE_SSL: 'verify-full', DATABASE_SSL_CA: 'line1\\nline2' },
      'DATABASE_URL',
    );
    expect(config.ssl).toEqual({ rejectUnauthorized: true, ca: 'line1\nline2' });
  });

  it('requires a postgres URL', () => {
    expect(() => loadDatabaseConfig({}, 'DATABASE_URL')).toThrow(/DATABASE_URL is required/);
    expect(() => loadDatabaseConfig({ DATABASE_URL: 'mysql://x@y/z' }, 'DATABASE_URL')).toThrow(/postgres/);
  });
});

describe('parseAllowedOrigins', () => {
  it('accepts exact origins only', () => {
    expect(parseAllowedOrigins('https://a.example, http://localhost:5173')).toEqual([
      'https://a.example',
      'http://localhost:5173',
    ]);
    expect(() => parseAllowedOrigins('https://a.example/')).toThrow(ConfigError);
    expect(() => parseAllowedOrigins('https://a.example/app')).toThrow(ConfigError);
    expect(() => parseAllowedOrigins('*')).toThrow(ConfigError);
  });
});

describe('parseTrustProxy', () => {
  it('is off unless configured', () => {
    expect(parseTrustProxy(undefined)).toBe(false);
    expect(parseTrustProxy('false')).toBe(false);
  });

  it('accepts hop counts and explicit addresses or subnets', () => {
    expect(parseTrustProxy('1')).toBe(1);
    expect(parseTrustProxy('loopback, 10.0.0.0/8, ::1')).toEqual(['loopback', '10.0.0.0/8', '::1']);
  });

  it('refuses blanket trust and malformed entries', () => {
    expect(() => parseTrustProxy('true')).toThrow(/not allowed/);
    expect(() => parseTrustProxy('0')).toThrow(ConfigError);
    expect(() => parseTrustProxy('proxy.internal')).toThrow(ConfigError);
    expect(() => parseTrustProxy('10.0.0.0/8/1')).toThrow(ConfigError);
  });
});
