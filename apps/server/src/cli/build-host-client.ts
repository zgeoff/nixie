import type { HostContractClient } from '@heynixie/contract';
import { buildRPCLink } from '@heynixie/contract';
import { createORPCClient } from '@orpc/client';

export function buildHostClient(socketPath: string): HostContractClient {
  // Only Bun's own fetch takes a Unix socket.
  const sendOverSocket = (url: string, init: RequestInit) =>
    Bun.fetch(url, { ...init, unix: socketPath });

  return createORPCClient<HostContractClient>(
    buildRPCLink({ baseURL: 'http://localhost', fetch: sendOverSocket }),
  );
}
