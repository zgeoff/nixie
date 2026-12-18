import { isRecord } from '@zgeoff/std';
import { CREDENTIAL_STAND_IN } from '../constants.ts';

// A Messages request as OpenRouter takes it: the key in a bearer header, and an endpoint, when one is
// named, with no other to fall back on, since each one has its own price.
export function toOpenRouterRequest(init: RequestInit, endpoint?: string): RequestInit {
  const headers = new Headers(init.headers);

  headers.delete('x-api-key');
  headers.set('authorization', `Bearer ${CREDENTIAL_STAND_IN}`);

  if (endpoint === undefined) {
    return { ...init, headers };
  }

  const body: unknown = typeof init.body === 'string' ? JSON.parse(init.body) : null;

  if (!isRecord(body)) {
    throw new TypeError('the provider package sent a Messages request that is not JSON');
  }

  return {
    ...init,
    headers,
    body: JSON.stringify({ ...body, provider: { order: [endpoint], allow_fallbacks: false } }),
  };
}
