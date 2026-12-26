import type { ContractClient } from '@heynixie/contract';
import { buildRPCLink, clientHeaderName } from '@heynixie/contract';
import { createORPCClient } from '@orpc/client';
import type { CheckConnection } from './types.ts';

// The client of a check, with a device's session token, or null before it has one.
export function buildCheckClient(connection: CheckConnection, token: string | null) {
  return createORPCClient<ContractClient>(
    buildRPCLink({
      baseURL: connection.url,
      fetch: (input, init) => connection.fetch(input, init),
      headers: {
        [clientHeaderName]: connection.clientName,
        ...(token === null ? {} : { authorization: `Bearer ${token}` }),
      },
    }),
  );
}
