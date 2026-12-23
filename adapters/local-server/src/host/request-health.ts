import type { HealthAnswer } from '@heynixie/contract/host';
import type { HostRequested } from './request-host.ts';
import { requestHost } from './request-host.ts';

// Asks the running host how it is over its socket, which answers from the moment nixie starts.
export function requestHealth(
  socketPath: string,
  send: typeof fetch,
): Promise<HostRequested<HealthAnswer>> {
  return requestHost(socketPath, send, (client, options) => client.health({}, options));
}
