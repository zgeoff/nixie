import type { ContractClient } from '@heynixie/contract';
import { buildRPCLink, clientHeaderName, liveStreamTiming } from '@heynixie/contract';
import { createORPCClient } from '@orpc/client';
import { makeWatchedFetch } from './make-watched-fetch.ts';

// The client calls the API on the origin that served the page. The browser sends the session
// cookie the enrolment set, which no script can read.
export function buildBrowserClient(): ContractClient {
  return createORPCClient<ContractClient>(
    buildRPCLink({
      baseURL: () => globalThis.location.origin,
      fetch: makeWatchedFetch({
        idleMs: liveStreamTiming.idleLimitMs,
        isStreamRequest: isLiveStreamRequest,
        send: (url, init) => fetch(url, init),
      }),
      headers: { [clientHeaderName]: 'web' },
    }),
  );
}

function isLiveStreamRequest(url: string): boolean {
  return new URL(url).pathname.endsWith('/rpc/live/follow');
}
