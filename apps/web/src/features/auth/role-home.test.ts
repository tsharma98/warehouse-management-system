import { describe, expect, it } from 'vitest';
import { homePathFor, postLoginPath, primaryMembership } from './role-home';

describe('role routing', () => {
  it('maps each role to its own workspace', () => {
    expect(homePathFor('MANAGER')).toBe('/manager');
    expect(homePathFor('WORKER')).toBe('/worker');
  });

  it('returns to a requested page only inside the user’s own workspace', () => {
    expect(postLoginPath('WORKER', '/worker/tasks/1')).toBe('/worker/tasks/1');
    expect(postLoginPath('WORKER', '/manager')).toBe('/worker');
    expect(postLoginPath('WORKER', '/workerish')).toBe('/worker');
    expect(postLoginPath('MANAGER', 'https://attacker.example')).toBe('/manager');
    expect(postLoginPath('MANAGER', undefined)).toBe('/manager');
  });

  it('uses the first active membership and handles users with none', () => {
    const user = { id: '7a0c6c55-8a9e-4c1e-9d9f-0a4c1f1b2c3d', username: 'u', displayName: 'U' };
    expect(primaryMembership({ user, memberships: [] })).toBeNull();
    const membership = {
      warehouseId: '7a0c6c55-8a9e-4c1e-9d9f-0a4c1f1b2c3e',
      warehouseCode: 'DEMO',
      warehouseName: 'Demo',
      role: 'WORKER' as const,
    };
    expect(primaryMembership({ user, memberships: [membership] })).toBe(membership);
  });
});
