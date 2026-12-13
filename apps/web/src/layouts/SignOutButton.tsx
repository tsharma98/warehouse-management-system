import { useNavigate } from 'react-router';
import { Button } from '@/components/ui/button';
import { useLogout } from '@/features/auth/session';

export function SignOutButton() {
  const logout = useLogout();
  const navigate = useNavigate();
  return (
    <Button
      variant="outline"
      size="sm"
      disabled={logout.isPending}
      onClick={() => logout.mutate(undefined, { onSuccess: () => void navigate('/login', { replace: true }) })}
    >
      Sign out
    </Button>
  );
}
