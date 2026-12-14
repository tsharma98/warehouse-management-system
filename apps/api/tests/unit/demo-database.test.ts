import { describe, expect, it } from 'vitest';
import { demoDatabaseTargets } from '../../scripts/demo-database.js';

const runtime = 'postgres://app:synthetic@localhost:5432/isolation_demo';
const migration = 'postgresql://owner:other-synthetic@localhost/isolation_demo';
const pair = (url = runtime) => ({ DEMO_DATABASE_URL: url, DEMO_MIGRATION_DATABASE_URL: migration });

describe('local demo URL boundary', () => {
  it('accepts different role credentials and equivalent default ports', () => {
    const targets = demoDatabaseTargets(pair());
    expect(targets.runtime.database).toBe('isolation_demo');
    expect(targets.migration.port).toBe(5432);
    expect(demoDatabaseTargets({ DEMO_DATABASE_URL: runtime.replace('localhost', '[::1]'), DEMO_MIGRATION_DATABASE_URL: migration.replace('localhost', '[::1]') }).runtime.port).toBe(5432);
  });

  it.each([
    '', 'not a URL', 'mysql://app:synthetic@localhost/isolation_demo',
    runtime.replace('isolation_demo', 'development'), runtime.replace('localhost', 'remote.invalid'),
    runtime.replace('app:synthetic@', ''), runtime.replace('synthetic', '%zz'),
    runtime.replace('isolation_demo', 'bad%2Fname_demo'), runtime.replace('isolation_demo', `${'a'.repeat(64)}_demo`),
    runtime + '?host=remote.invalid', runtime + '?port=9999', runtime + '?database=another_demo',
    runtime + '?options=-csearch_path=public', runtime + '?sslmode=disable', runtime + '#fragment',
    runtime.replace(':5432/', ':0/'),
  ])('refuses malformed, implicit, redirected or non-demo configuration: %s', url => {
    expect(() => demoDatabaseTargets(pair(url))).toThrow();
    expect(() => demoDatabaseTargets({ DEMO_DATABASE_URL: runtime, DEMO_MIGRATION_DATABASE_URL: url })).toThrow();
  });

  it('returns connection URLs that name the validated port, so PGPORT cannot redirect them', () => {
    const { runtime: app, migration: owner } = demoDatabaseTargets(pair());
    for (const target of [app, owner]) expect(new URL(target.url).port).toBe('5432');
    expect(new URL(owner.url).password).toBe('other-synthetic');
  });

  it('refuses missing and mismatched targets without leaking supplied credentials', () => {
    expect(() => demoDatabaseTargets({})).toThrow(/required/);
    expect(() => demoDatabaseTargets({ DEMO_DATABASE_URL: runtime })).toThrow(/required/);
    expect(() => demoDatabaseTargets(pair(runtime.replace('isolation_demo', 'other_demo')))).toThrow(/same local host/);
    expect(() => demoDatabaseTargets(pair(runtime.replace('5432', '55493')))).toThrow(/same local host/);
    expect(() => demoDatabaseTargets(pair(runtime.replace('localhost', '127.0.0.1')))).toThrow(/same local host/);
    expect(() => demoDatabaseTargets(pair('postgres://private-secret@bad.invalid/other_demo'))).toThrow(/^DEMO_DATABASE_URL must/);
  });
});
