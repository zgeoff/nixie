import type { Network, SecretSocket, SocketRequest } from '../use/types.ts';
import type { SecretKey } from './create-secret-key.ts';
import type { KeyedFetch, SecretKeys } from './types.ts';

export interface KeyedNetwork {
  readonly fetch: KeyedFetch;
  readonly connect: (
    url: string,
    request: SocketRequest & { readonly key?: SecretKey },
  ) => Promise<SecretSocket>;
}

// The network that features get: each request and socket may carry a key. The distribution makes it
// from the network adapter's, which knows nothing of secrets.
export function withKeys(
  network: Network,
  keys: Pick<SecretKeys, 'fetch' | 'connect'>,
): KeyedNetwork {
  return {
    fetch: (url, init = {}) => {
      const { key, ...plain } = init;

      return key === undefined
        ? network.fetch(url, plain)
        : keys.fetch(key, url, plain, network.fetch);
    },
    connect: (url, request) => {
      const { key, ...plain } = request;

      return key === undefined
        ? network.connect(url, plain)
        : keys.connect(key, url, plain, network.connect);
    },
  };
}
