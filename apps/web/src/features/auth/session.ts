import { meResponseSchema, type LoginRequest, type MeResponse } from '@wms/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ApiError, apiRequest } from '@/lib/api';

export const sessionQueryKey = ['auth', 'me'] as const;

/** Asks the server who is signed in now, whatever this tab still shows. */
export async function fetchSession(): Promise<MeResponse | null> {
  try {
    return await apiRequest('/api/v1/auth/me', { schema: meResponseSchema });
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) return null;
    throw error;
  }
}

/** The signed-in user, `null` when signed out. The server is the only authority. */
export function useSession() {
  return useQuery({ queryKey: sessionQueryKey, queryFn: fetchSession, staleTime: 60_000 });
}

export function useLogin() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (credentials: LoginRequest) =>
      apiRequest('/api/v1/auth/login', { method: 'POST', body: credentials, schema: meResponseSchema }),
    onSuccess: (me) => queryClient.setQueryData(sessionQueryKey, me),
  });
}

export function useLogout() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => apiRequest('/api/v1/auth/logout', { method: 'POST' }),
    onSuccess: () => {
      queryClient.clear();
      queryClient.setQueryData(sessionQueryKey, null);
    },
  });
}
