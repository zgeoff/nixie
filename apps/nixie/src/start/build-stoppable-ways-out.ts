import type { WaysOut } from '@heynixie/network';

export interface StoppableWaysOut {
  readonly waysOut: WaysOut;

  // Ends every request and socket still open through the ways out, and refuses each later one.
  readonly stop: () => void;
}

// The given ways out, which the host's stop closes, so no request outlives the host that sent it.
export function buildStoppableWaysOut(given: WaysOut): StoppableWaysOut {
  const stopping = new AbortController();

  const joinSignal = (signal: AbortSignal | null | undefined): AbortSignal =>
    signal === null || signal === undefined
      ? stopping.signal
      : AbortSignal.any([signal, stopping.signal]);

  return {
    waysOut: {
      fetch: (url, init) => given.fetch(url, { ...init, signal: joinSignal(init?.signal) }),
      connect: (url, request) =>
        given.connect(url, { ...request, signal: joinSignal(request.signal) }),
    },
    stop: () => {
      stopping.abort(new Error('nixie stopped, so the request ended'));
    },
  };
}
