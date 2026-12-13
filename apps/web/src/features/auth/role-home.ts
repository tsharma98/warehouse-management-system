import type { MeResponse, Membership, Role } from '@wms/contracts';

/** P0 is single-warehouse: the first active membership decides the user's workspace. */
export function primaryMembership(me: MeResponse): Membership | null {
  return me.memberships[0] ?? null;
}

export function homePathFor(role: Role): string {
  return role === 'MANAGER' ? '/manager' : '/worker';
}

/** Where to go after sign-in: back to the requested page if it belongs to the user's workspace. */
export function postLoginPath(role: Role, requestedPath: unknown): string {
  const home = homePathFor(role);
  if (typeof requestedPath === 'string' && (requestedPath === home || requestedPath.startsWith(`${home}/`))) {
    return requestedPath;
  }
  return home;
}
