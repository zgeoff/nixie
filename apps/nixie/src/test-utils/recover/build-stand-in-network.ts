import { checkNetworkPass } from '@heynixie/kernel';
import type { Network } from '@heynixie/network';
import { isOneOf, isRecord } from '@zgeoff/std';

// The given network, but a request to an origin that has a stand-in goes to that one's address with
// its path. So the test build signs in to a provider, and asks its models, with no account there.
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

      // A path that starts with two slashes would name a host of its own, so it is set as a path. One
      // server can stand in for several origins, each under a path of its own.
      const address = new URL(standIn);

      address.pathname = `${address.pathname.replace(/\/$/u, '')}${asked.pathname}`;
      address.search = asked.search;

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
  };
}

// Which of the two names Bun gives it depends on the version.
function isRefusedConnection(error: unknown): boolean {
  return isRecord(error) && isOneOf(error['code'], ['ECONNREFUSED', 'ConnectionRefused']);
}
