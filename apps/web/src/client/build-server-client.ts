import type { ContractClient, LinkFetch } from '@heynixie/contract';
import { buildRPCLink, sessionCookieName } from '@heynixie/contract';
import { createORPCClient } from '@orpc/client';
import { getCookie } from '@tanstack/react-start/server';
import { buildForwardHeaders } from './build-forward-headers';

// Start scopes getCookie to the request it serves, so one client serves every request and each
// call forwards the cookie of its own request.
export function buildServerClient(apiURL: string, send: LinkFetch): ContractClient {
  return createORPCClient<ContractClient>(
    buildRPCLink({
      baseURL: apiURL,
      fetch: send,
      headers: () => buildForwardHeaders(getCookie(sessionCookieName)),
    }),
  );
}
