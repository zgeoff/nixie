import type { Network, SecretSocket, SocketRequest } from '../use/types.ts';
import type { SealedSecret } from './create-sealed-secret.ts';
import type { FetchWithSecret, Unsealing } from './types.ts';

export interface NetworkWithSecrets {
  readonly fetch: FetchWithSecret;
  readonly connect: (
    url: string,
    request: SocketRequest & { readonly secret?: SealedSecret },
  ) => Promise<SecretSocket>;
}

// The network that features get: each request and socket may carry a sealed secret. The
// distribution makes it from the network adapter's, which knows nothing of secrets.
export function withSecrets(
  network: Network,
  unsealing: Pick<Unsealing, 'fetch' | 'connect'>,
): NetworkWithSecrets {
  return {
    fetch: (url, init = {}) => {
      const { secret, ...plain } = init;

      return secret === undefined
        ? network.fetch(url, plain)
        : unsealing.fetch(secret, url, plain, network.fetch);
    },
    connect: (url, request) => {
      const { secret, ...plain } = request;

      return secret === undefined
        ? network.connect(url, plain)
        : unsealing.connect(secret, url, plain, network.connect);
    },
  };
}
