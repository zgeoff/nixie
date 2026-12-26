import { SendRefusedError, checkNetworkPass } from '@heynixie/kernel';
import type { NetworkSocket, PassNetwork } from '@heynixie/kernel';
import type { HttpSend } from '../types.ts';

export interface PlainNetworkParts {
  readonly send: HttpSend;

  // Opens a socket; by default the test opens none.
  readonly connect?: (url: string) => Promise<NetworkSocket>;
  readonly localOrigins?: readonly string[];
}

export interface PlainNetwork extends PassNetwork {
  readonly localOrigins: ReadonlySet<string>;
}

// A network that knows nothing of secrets, and holds each request to its pass as the real one does. A
// refusal that the send throws says that no connection opened.
export function buildPlainNetwork(parts: PlainNetworkParts): PlainNetwork {
  return {
    localOrigins: new Set(parts.localOrigins),
    fetch: async (pass, url, init = {}) => {
      const checked = checkNetworkPass(pass, url);
      const callers = init.signal === undefined || init.signal === null ? [] : [init.signal];
      const signal = AbortSignal.any([checked.signal, ...callers]);

      try {
        return await parts.send(url, { ...init, signal });
      } catch (error) {
        if (error instanceof SendRefusedError) {
          checked.takeBack();
        }

        throw error;
      }
    },
    connect: async (pass, url) => {
      checkNetworkPass(pass, url);

      const socket = await parts.connect?.(url);

      if (socket === undefined) {
        throw new Error('the test opens no socket');
      }

      return socket;
    },
  };
}
