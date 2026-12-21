import { buildRPCLink } from '@heynixie/contract';
import { createORPCClient } from '@orpc/client';
import type { ContractRouterClient } from '@orpc/contract';
import type { hostContract } from './host-contract.ts';

// A client for the running host's socket, which sends each call through the platform's fetch.
export function buildHostClient(
  socketPath: string,
  send: typeof fetch,
): ContractRouterClient<typeof hostContract> {
  const link = buildRPCLink({
    baseURL: 'http://nixie-host',
    fetch: (url, init) => send(url, { ...init, unix: socketPath }),
  });

  return createORPCClient(link);
}
