import { checkNetworkPass } from '@heynixie/kernel';
import type { Network } from '@heynixie/network';
import { openLocalSocket } from '@heynixie/speech-xai/test-utils';
import { isOneOf, isRecord } from '@zgeoff/std';

// The given network, but a request to an origin that has a stand-in goes to that one's address with
// its path, and a socket too. So the test build signs in to a provider, and asks its models, with no account there.
export function buildStandInNetwork(
  given: Network,
  standIns: Readonly<Record<string, string>>,
): Network {
  return {
    ...given,
    fetch: async (pass, url, init) => {
      const asked = new URL(url);

      const standIn = standIns[asked.origin];

      if (standIn === undefined) {
        return given.fetch(pass, url, init);
      }

      // The kernel leaves this to the network: a place that the work never named goes nowhere.
      const checked = checkNetworkPass(pass, url);

      const signals = [checked.signal, init?.signal].filter(
        (signal) => signal instanceof AbortSignal,
      );

      const address = toStandIn(standIn, asked);

      try {
        // Followed by nobody, as on the real network, because the work never named where it leads.
        const response = await fetch(address, {
          ...init,
          signal: AbortSignal.any(signals),
          redirect: 'manual',

          // On a kept connection, one that the stand-in received can end as a refused connection.
          keepalive: false,
        });

        checked.noteHeard();

        return response;
      } catch (error) {
        if (isRefusedConnection(error)) {
          checked.takeBack();
        }

        throw error;
      }
    },
    connect: async (pass, url, init) => {
      const asked = new URL(url);

      const standIn = standIns[asked.origin.replace(/^ws/u, 'http')];

      if (standIn === undefined) {
        return given.connect(pass, url, init);
      }

      const checked = checkNetworkPass(pass, url);
      const own = init?.signal;
      const signal = own === undefined ? checked.signal : AbortSignal.any([checked.signal, own]);

      const socket = await openLocalSocket(toStandIn(standIn, asked), {
        headers: init?.headers ?? new Headers(),
        signal,
      });

      checked.noteHeard();

      return socket;
    },
  };
}

// A path that starts with two slashes would name a host of its own, so it is set as a path. One
// server can stand in for several origins, each under a path of its own.
function toStandIn(standIn: string, asked: URL): URL {
  const address = new URL(standIn);

  address.pathname = `${address.pathname.replace(/\/$/u, '')}${asked.pathname}`;
  address.search = asked.search;

  return address;
}

// Which of the two names Bun gives it depends on the version.
function isRefusedConnection(error: unknown): boolean {
  return isRecord(error) && isOneOf(error['code'], ['ECONNREFUSED', 'ConnectionRefused']);
}
