import type { Network } from '@heynixie/network';

export interface StoppableNetwork {
  readonly network: Network;

  // Ends every request and socket still open through the network, and refuses each later one.
  readonly stop: () => void;
}

// The given network, which the host's stop closes, so no request outlives the host that sent it.
export function buildStoppableNetwork(given: Network): StoppableNetwork {
  const stopping = new AbortController();

  const joinSignal = (signal: AbortSignal | null | undefined): AbortSignal =>
    signal === null || signal === undefined
      ? stopping.signal
      : AbortSignal.any([signal, stopping.signal]);

  return {
    network: {
      ...given,
      fetch: (pass, url, init) =>
        given.fetch(pass, url, { ...init, signal: joinSignal(init?.signal) }),
      connect: (pass, url, init) =>
        given.connect(pass, url, { ...init, signal: joinSignal(init?.signal) }),
    },
    stop: () => {
      stopping.abort(new Error('nixie stopped, so the request ended'));
    },
  };
}
