import { openPinnedNetwork } from '../open-pinned-network.ts';
import type { Network, NetworkOptions } from '../types.ts';

// The network a test opens to reach its own TLS site: it trusts only the certificate authority the
// site signs with.
export function openTestNetwork(options: NetworkOptions, ca: string): Network {
  return openPinnedNetwork(options, { ca });
}
