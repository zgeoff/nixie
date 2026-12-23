import { createORPCClient } from '@orpc/client';
import type { ContractRouterClient } from '@orpc/contract';
import { buildRPCLink } from '../link/build-rpc-link.ts';
import type { hostContract } from './host-contract.ts';

// A client for the running host's socket, which sends each call through the platform's fetch. The
// platform's idle limit would cut the answer to a backup of a large store, so each call sets its
// own deadline, if any.
export function buildHostClient(
  socketPath: string,
  send: typeof fetch,
): ContractRouterClient<typeof hostContract> {
  const link = buildRPCLink({
    baseURL: 'http://nixie-host',
    fetch: (url, init) => send(url, { ...init, unix: socketPath, timeout: false }),
  });

  return createORPCClient(link);
}
