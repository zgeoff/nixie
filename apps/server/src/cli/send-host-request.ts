import type { HostContractClient } from '@heynixie/contract';
import { readErrorStatus } from '@heynixie/contract';
import { ORPCError } from '@orpc/client';
import { buildHostClient } from './build-host-client';

export async function sendHostRequest<T>(
  socketPath: string,
  name: string,
  call: (client: HostContractClient) => Promise<T>,
): Promise<T> {
  try {
    return await call(buildHostClient(socketPath));
  } catch (error) {
    if (!(error instanceof ORPCError)) {
      throw error;
    }

    const status = String(readErrorStatus(error) ?? error.code);

    throw new Error(`nixie answered the ${name} request with ${status}: ${error.message}`, {
      cause: error,
    });
  }
}
