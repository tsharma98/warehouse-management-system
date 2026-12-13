import { errorEnvelopeSchema } from '@wms/contracts';

export class ApiError extends Error {
  override name = 'ApiError';

  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly requestId?: string,
  ) {
    super(message);
  }
}

interface Parser<T> {
  parse(data: unknown): T;
}

interface RequestOptions<T> {
  method?: 'GET' | 'POST';
  body?: unknown;
  /** Shared Zod contract used to validate the response body. */
  schema?: Parser<T>;
}

/**
 * Same-origin JSON request. The browser sends Origin on POST, which the API checks (CSRF);
 * the session travels only in the HttpOnly cookie. Mutations are never retried automatically.
 */
export async function apiRequest<T = void>(path: string, options: RequestOptions<T> = {}): Promise<T> {
  const { method = 'GET', body, schema } = options;
  let response: Response;
  try {
    response = await fetch(path, {
      method,
      credentials: 'same-origin',
      headers: body === undefined ? { Accept: 'application/json' } : { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, 'NETWORK_ERROR', 'Cannot reach the server. Check your connection and try again.');
  }

  const data: unknown = response.status === 204 ? undefined : await response.json().catch(() => undefined);
  if (!response.ok) {
    const envelope = errorEnvelopeSchema.safeParse(data);
    if (envelope.success) {
      const { error, requestId } = envelope.data;
      throw new ApiError(response.status, error.code, error.message, requestId);
    }
    throw new ApiError(response.status, 'UNEXPECTED_RESPONSE', `Unexpected server response (${response.status}).`);
  }
  return schema ? schema.parse(data) : (data as T);
}
