import type { ContractClient } from '@heynixie/contract';
import { buildRPCLink, clientHeaderName, liveStreamTiming } from '@heynixie/contract';
import { createORPCClient } from '@orpc/client';
import { makeWatchedFetch } from './make-watched-fetch.ts';

// The client calls the API on the origin that served the page, with the owner's token.
export function buildBrowserClient(token: string): ContractClient {
  return createORPCClient<ContractClient>(
    buildRPCLink({
      baseURL: () => globalThis.location.origin,
      fetch: makeWatchedFetch({
        idleMs: liveStreamTiming.idleLimitMs,
        isStreamRequest: isLiveStreamRequest,
        send: (url, init) => fetch(url, init),
      }),
      headers: { [clientHeaderName]: 'web', authorization: `Bearer ${token}` },
    }),
  );
}

function isLiveStreamRequest(url: string): boolean {
  return new URL(url).pathname.endsWith('/rpc/live/follow');
}
