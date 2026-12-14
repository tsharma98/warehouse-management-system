import type { MeResponse, Membership, Role } from '@wms/contracts';
import { Fragment, type ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router';
import { FullPageStatus } from '@/components/FullPageStatus';
import { Button } from '@/components/ui/button';
import { homePathFor, primaryMembership } from './role-home';
import { useLogout, useSession } from './session';

export interface ShellContext {
  me: MeResponse;
  membership: Membership;
}

/**
 * Client-side routing guard for a role's workspace. It only decides what to render:
 * every API call is still authorized by the server.
 */
export function RequireRole({ role, children }: { role: Role; children: (context: ShellContext) => ReactNode }) {
  const session = useSession();
  const location = useLocation();

  if (session.isPending) return <FullPageStatus title="Loading…" />;
  if (session.isError) {
    return (
      <FullPageStatus
        title="Cannot reach the server"
        message={session.error.message}
        action={<Button onClick={() => void session.refetch()}>Try again</Button>}
      />
    );
  }
  const me = session.data;
  if (!me) return <Navigate to="/login" replace state={{ from: location.pathname }} />;

  const membership = primaryMembership(me);
  if (!membership) return <NoWarehouseAccess />;
  if (membership.role !== role) return <Navigate to={homePathFor(membership.role)} replace />;
  // Another user may sign in from another tab: nothing the previous one had open carries over.
  return <Fragment key={me.user.id}>{children({ me, membership })}</Fragment>;
}

export function NoWarehouseAccess() {
  const logout = useLogout();
  return (
    <FullPageStatus
      title="No warehouse access"
      message="Your account is not an active member of any warehouse. Ask a manager to grant access."
      action={
        <Button variant="outline" onClick={() => logout.mutate()} disabled={logout.isPending}>
          Sign out
        </Button>
      }
    />
  );
}
