import type { ContractClient, LinkFetch } from '@heynixie/contract';
import { buildRPCLink } from '@heynixie/contract';
import { createORPCClient } from '@orpc/client';
import { buildForwardHeaders } from './build-forward-headers';

// Start scopes the cookie to the request it serves, so one client serves every request and each
// call forwards the session of its own request, which `readSessionToken` reads.
export function buildServerClient(
  apiURL: string,
  send: LinkFetch,
  readSessionToken: () => string | undefined,
): ContractClient {
  return createORPCClient<ContractClient>(
    buildRPCLink({
      baseURL: apiURL,
      fetch: send,
      headers: () => buildForwardHeaders(readSessionToken()),
    }),
  );
}
