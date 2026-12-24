import type { Network } from '@heynixie/network';

// The given network, but a request to an origin that has a stand-in goes to that one's address with
// its path. So the test build signs in to a provider, and asks its models, with no account there.
export function buildStandInNetwork(
  given: Network,
  standIns: Readonly<Record<string, string>>,
): Network {
  return {
    ...given,
    fetch: (pass, url, init) => {
      const asked = new URL(url);

      const standIn = standIns[asked.origin];

      if (standIn === undefined) {
        return given.fetch(pass, url, init);
      }

      // A path that starts with two slashes would name a host of its own, so only the origin changes.
      const address = new URL(standIn);

      address.pathname = asked.pathname;
      address.search = asked.search;

      return fetch(address, init);
    },
  };
}
