import { openPinnedNetwork } from './open-pinned-network.ts';
import type { Network, NetworkOptions } from './types.ts';

// Opens the one way out of nixie, which trusts the system's certificate authorities.
export function openNetwork(options: NetworkOptions): Network {
  return openPinnedNetwork(options, { ca: null });
}
