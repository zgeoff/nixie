import type { ContractClient } from '@heynixie/contract';
import { buildRPCLink, clientHeaderName } from '@heynixie/contract';
import { createORPCClient } from '@orpc/client';

export function buildTestClient(url: string, token?: string, origin?: string): ContractClient {
  return createORPCClient<ContractClient>(
    buildRPCLink({
      fetch: (input, init) => fetch(input, init),
      baseURL: url,
      headers: {
        [clientHeaderName]: 'test',
        ...(origin === undefined ? {} : { origin }),
        ...(token === undefined ? {} : { authorization: `Bearer ${token}` }),
      },
    }),
  );
}
