import { adjustmentSchema } from '@wms/contracts';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useSession } from '@/features/auth/session';
import { warehouseKey } from '@/features/setup/data';
import { sendCommand, type CommandRequest } from '@/lib/command';
import { ApiError } from '@/lib/api';
import { refreshAfterCommand } from '@/lib/refresh';
interface Pending {
    key: string;
    request: CommandRequest;
}
/** Preserve the exact physical confirmation and key across reload; never repeat the physical action. */
export function useAdjustmentCommand(warehouseId: string) {
    const session = useSession();
    const client = useQueryClient();
    const storageKey = `wms:adjustment:${session.data?.user.id ?? 'signed-out'}:${warehouseId}`;
    const read = (): Pending | null => { try {
        const value = sessionStorage.getItem(storageKey);
        if (!value)
            return null;
        const candidate: unknown = JSON.parse(value);
        if (typeof candidate !== 'object' || !candidate)
            return null;
        const p = candidate as Partial<Pending>;
        return typeof p.key === 'string' && p.request?.method === 'POST' && typeof p.request.path === 'string' ? p as Pending : null;
    }
    catch {
        return null;
    } };
    const [pending, setPending] = useState<Pending | null>(read);
    const clear = () => { sessionStorage.removeItem(storageKey); setPending(null); };
    const mutation = useMutation({ mutationFn: async (request: CommandRequest) => {
            const stored = read();
            if (stored && JSON.stringify(stored.request) !== JSON.stringify(request))
                throw new Error('Resolve the pending confirmation before recording another physical adjustment.');
            const next = stored ?? { key: crypto.randomUUID(), request };
            sessionStorage.setItem(storageKey, JSON.stringify(next));
            setPending(next);
            try {
                return await sendCommand(next.request, next.key, adjustmentSchema);
            }
            catch (e) {
                if (e instanceof ApiError && [400, 403, 404, 409].includes(e.status))
                    clear();
                throw e;
            }
        }, onSuccess: async () => { clear(); await refreshAfterCommand(client, warehouseKey(warehouseId)); } });
    return { ...mutation, pending, retry: () => pending ? mutation.mutateAsync(pending.request) : Promise.reject(new Error('No pending adjustment.')) };
}
