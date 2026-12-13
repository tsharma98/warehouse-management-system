import { useState, type FormEvent } from 'react';
import { Navigate, useLocation } from 'react-router';
import { FullPageStatus } from '@/components/FullPageStatus';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { NoWarehouseAccess } from './RequireRole';
import { postLoginPath, primaryMembership } from './role-home';
import { useLogin, useSession } from './session';

/** One sign-in page for everyone; the account's warehouse role decides the workspace. */
export function LoginPage() {
  const session = useSession();
  const login = useLogin();
  const location = useLocation();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const requestedPath = (location.state as { from?: unknown } | null)?.from;

  if (session.isPending) return <FullPageStatus title="Loading…" />;
  // Signed in (including right after a successful login): go to the role's workspace.
  if (session.data) {
    const membership = primaryMembership(session.data);
    return membership ? <Navigate to={postLoginPath(membership.role, requestedPath)} replace /> : <NoWarehouseAccess />;
  }

  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    login.mutate({ username, password });
  };

  return (
    <main className="flex min-h-dvh items-center justify-center bg-muted p-4">
      <Card className="w-full max-w-sm">
        <CardHeader>
          <p className="text-xs font-semibold uppercase tracking-widest text-muted-foreground">Warehouse Management</p>
          <CardTitle className="text-2xl">Sign in</CardTitle>
          <CardDescription>Managers and workers use the same sign-in.</CardDescription>
        </CardHeader>
        <CardContent>
          <form className="space-y-4" onSubmit={onSubmit} noValidate>
            <div className="space-y-2">
              <Label htmlFor="username">Username</Label>
              <Input
                id="username"
                name="username"
                autoComplete="username"
                autoCapitalize="none"
                spellCheck={false}
                required
                value={username}
                onChange={(event) => setUsername(event.target.value)}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="password">Password</Label>
              <Input
                id="password"
                name="password"
                type="password"
                autoComplete="current-password"
                required
                value={password}
                onChange={(event) => setPassword(event.target.value)}
              />
            </div>
            {login.error ? (
              <p role="alert" className="text-sm font-medium text-destructive">
                {login.error.message}
              </p>
            ) : null}
            <Button type="submit" size="lg" className="w-full" disabled={login.isPending || !username || !password}>
              {login.isPending ? 'Signing in…' : 'Sign in'}
            </Button>
          </form>
        </CardContent>
      </Card>
    </main>
  );
}
