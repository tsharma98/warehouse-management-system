import { meResponseSchema } from '@wms/contracts';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError, apiRequest } from './api';

function stubFetch(response: Response | Error) {
  const fetchMock = vi.fn(() => (response instanceof Error ? Promise.reject(response) : Promise.resolve(response)));
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

describe('apiRequest', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('sends same-origin JSON and validates the response with the shared contract', async () => {
    const me = {
      user: { id: '7a0c6c55-8a9e-4c1e-9d9f-0a4c1f1b2c3d', username: 'manager', displayName: 'Manager' },
      memberships: [],
    };
    const fetchMock = stubFetch(json(200, me));
    await expect(
      apiRequest('/api/v1/auth/login', { method: 'POST', body: { username: 'm', password: 'p' }, schema: meResponseSchema }),
    ).resolves.toEqual(me);
    expect(fetchMock).toHaveBeenCalledWith('/api/v1/auth/login', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: '{"username":"m","password":"p"}',
    });
  });

  it('turns the error envelope into an ApiError carrying code, message and request id', async () => {
    stubFetch(json(401, { error: { code: 'INVALID_CREDENTIALS', message: 'Invalid username or password.' }, requestId: 'r-1' }));
    const error = await apiRequest('/api/v1/auth/login', { method: 'POST', body: {} }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ status: 401, code: 'INVALID_CREDENTIALS', message: 'Invalid username or password.', requestId: 'r-1' });
  });

  it('reports network failures and unexpected bodies without leaking details', async () => {
    stubFetch(new TypeError('Failed to fetch'));
    await expect(apiRequest('/api/v1/health')).rejects.toMatchObject({ status: 0, code: 'NETWORK_ERROR' });
    stubFetch(new Response('<html>proxy error</html>', { status: 502 }));
    await expect(apiRequest('/api/v1/health')).rejects.toMatchObject({ status: 502, code: 'UNEXPECTED_RESPONSE' });
  });

  it('resolves 204 responses without a body', async () => {
    stubFetch(new Response(null, { status: 204 }));
    await expect(apiRequest('/api/v1/auth/logout', { method: 'POST' })).resolves.toBeUndefined();
  });
});
