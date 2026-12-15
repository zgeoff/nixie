import type { ContractClient, LinkFetch } from '@heynixie/contract';
import { buildRPCLink, clientHeaderName, liveStreamTiming } from '@heynixie/contract';
import { createORPCClient } from '@orpc/client';
import { makeWatchedFetch } from './make-watched-fetch';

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
