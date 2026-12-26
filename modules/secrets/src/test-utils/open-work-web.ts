import type { FeatureNetwork, PassNetwork } from '@heynixie/kernel';
import { createNetworkPass } from '@heynixie/kernel/test-utils';

// The network of one piece of work that may go to each named origin, and that never ends.
export function openWorkWeb(network: PassNetwork, origins: readonly string[]): FeatureNetwork {
  const opened = createNetworkPass(
    origins.map((origin) => ({ origin, within: null })),
    new AbortController().signal,
  );

  return {
    fetch: (url, init) => network.fetch(opened.pass, url, init),
    connect: (url, init) => network.connect(opened.pass, url, init),
  };
}
