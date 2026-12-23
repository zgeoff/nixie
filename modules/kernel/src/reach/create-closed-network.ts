import type { KernelContext } from '../kernel-parts.ts';
import { buildFeatureNetwork } from '../network/build-feature-network.ts';
import { createNetworkPass } from '../network/create-network-pass.ts';
import type { AskedNetwork } from '../network/types.ts';

// The network of work that names no place, which refuses every request.
export function createClosedNetwork(
  context: Pick<KernelContext, 'network'>,
  signal: AbortSignal,
): AskedNetwork {
  const pass = createNetworkPass([], signal);

  return {
    network: buildFeatureNetwork(context.network, pass).network,
    refused: [],
    close: () => {},
  };
}
