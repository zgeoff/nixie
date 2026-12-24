import { isRecord } from '@zgeoff/std';
import invariant from 'tiny-invariant';
import { CREDENTIAL_STAND_IN } from '../constants.ts';
import { buildUpstreamPin } from '../protocol/build-upstream-pin.ts';

// A Messages request as OpenRouter takes it: the key in a bearer header, and only the named upstream
// may answer, since each has its own price and its own rules on what it keeps.
export function buildOpenRouterRequest(init: RequestInit, upstream?: string): RequestInit {
  const headers = new Headers(init.headers);

  headers.delete('x-api-key');
  headers.set('authorization', `Bearer ${CREDENTIAL_STAND_IN}`);

  if (upstream === undefined) {
    return { ...init, headers };
  }

  const body: unknown = typeof init.body === 'string' ? JSON.parse(init.body) : null;

  invariant(isRecord(body), 'the provider package sent a Messages request that is not JSON');

  return {
    ...init,
    headers,
    body: JSON.stringify({ ...body, provider: buildUpstreamPin(upstream) }),
  };
}
