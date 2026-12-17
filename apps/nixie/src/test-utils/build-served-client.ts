import type { ContractClient } from '@heynixie/contract';
import { buildRPCLink, clientHeaderName } from '@heynixie/contract';
import { createORPCClient } from '@orpc/client';

// A client of the served API that sends the bearer token, or no session at all when it is null.
export function buildServedClient(url: string, token: string | null): ContractClient {
  return createORPCClient<ContractClient>(
    buildRPCLink({
      baseURL: url,
      fetch: (input, init) => fetch(input, init),
      headers: {
        [clientHeaderName]: 'test',
        ...(token === null ? {} : { authorization: `Bearer ${token}` }),
      },
    }),
  );
}
