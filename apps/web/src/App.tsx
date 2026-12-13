import { Link, Navigate, Route, Routes } from 'react-router';
import { FullPageStatus } from '@/components/FullPageStatus';
import { Button } from '@/components/ui/button';
import { LoginPage } from '@/features/auth/LoginPage';
import { NoWarehouseAccess, RequireRole } from '@/features/auth/RequireRole';
import { homePathFor, primaryMembership } from '@/features/auth/role-home';
import { useSession } from '@/features/auth/session';
import { ManagerShell } from '@/layouts/ManagerShell';
import { WorkerShell } from '@/layouts/WorkerShell';

function HomeRedirect() {
  const session = useSession();
  if (session.isPending) return <FullPageStatus title="Loading…" />;
  if (!session.data) return <Navigate to="/login" replace />;
  const membership = primaryMembership(session.data);
  return membership ? <Navigate to={homePathFor(membership.role)} replace /> : <NoWarehouseAccess />;
}

function NotFoundPage() {
  return (
    <FullPageStatus
      title="Page not found"
      action={
        <Button asChild variant="outline">
          <Link to="/">Go to start</Link>
        </Button>
      }
    />
  );
}

export function App() {
  return (
    <Routes>
      <Route path="/" element={<HomeRedirect />} />
      <Route path="/login" element={<LoginPage />} />
      <Route
        path="/manager/*"
        element={<RequireRole role="MANAGER">{(context) => <ManagerShell {...context} />}</RequireRole>}
      />
      <Route
        path="/worker/*"
        element={<RequireRole role="WORKER">{(context) => <WorkerShell {...context} />}</RequireRole>}
      />
      <Route path="*" element={<NotFoundPage />} />
    </Routes>
  );
}
