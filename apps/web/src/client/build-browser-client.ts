import type { ContractClient, LinkFetch } from '@heynixie/contract';
import { buildRPCLink, clientHeaderName, liveStreamTiming } from '@heynixie/contract';
import { createORPCClient } from '@orpc/client';
import { makeWatchedFetch } from './make-watched-fetch.ts';

// The client calls the API on the origin that served the page. The browser sends the session
// cookie the enrolment set, which no script can read. The entry point passes in the browser's fetch.
export function buildBrowserClient(send: LinkFetch): ContractClient {
  return createORPCClient<ContractClient>(
    buildRPCLink({
      baseURL: () => globalThis.location.origin,
      fetch: makeWatchedFetch({
        idleMs: liveStreamTiming.idleLimitMs,
        isStreamRequest: isLiveStreamRequest,
        send,
      }),
      headers: { [clientHeaderName]: 'web' },
    }),
  );
}

function isLiveStreamRequest(url: string): boolean {
  return new URL(url).pathname.endsWith('/rpc/live/follow');
}
