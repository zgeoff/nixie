import { checkNetworkPass } from '@heynixie/kernel';
import type { NetworkPass, PassNetwork } from '@heynixie/kernel';
import type { WayOut } from '../use/types.ts';
import { isSingleAddress } from './is-single-address.ts';
import type { Unsealing } from './types.ts';

// The network adapter's, which knows nothing of secrets.
interface PlainNetwork extends PassNetwork {
  // The origins that the user runs on this machine.
  readonly localOrigins: ReadonlySet<string>;
}

// The network that work gets: each request and socket may carry a sealed secret. It checks the pass
// before anything of a secret is read, and the adapter checks it again before it connects.
export function withSecrets(
  network: PlainNetwork,
  unsealing: Pick<Unsealing, 'connect' | 'fetch'>,
): PassNetwork {
  const sendThrough: PassNetwork['fetch'] = async (pass, url, init = {}) => {
    const { secret, ...plain } = init;

    if (secret === undefined) {
      const reply = await network.fetch(pass, url, plain);

      return reply;
    }

    const limit = plain.maxBytes === undefined ? {} : { maxBytes: plain.maxBytes };

    const scrubbed = await unsealing.fetch(secret, url, plain, {
      ...checkWayOut(network, pass, url),
      send: (target, given) => network.fetch(pass, target, { ...given, ...limit }),
    });

    return scrubbed;
  };

  const openThrough: PassNetwork['connect'] = async (pass, url, init = {}) => {
    const { secret, ...plain } = init;

    if (secret === undefined) {
      const socket = await network.connect(pass, url, plain);

      return socket;
    }

    const scrubbed = await unsealing.connect(secret, url, plain, {
      ...checkWayOut(network, pass, url),
      connect: (target, given) => network.connect(pass, target, given),
    });

    return scrubbed;
  };

  return { fetch: sendThrough, connect: openThrough };
}

// Throws for a place that isn't on the pass. Nothing has left yet, and the adapter counts what does.
function checkWayOut(network: PlainNetwork, pass: NetworkPass, url: string): WayOut {
  const checked = checkNetworkPass(pass, url);

  checked.takeBack();

  const origin = new URL(url.replace(/^ws/iu, 'http')).origin;

  return {
    signal: checked.signal,

    // In a wider range, home DNS could name another machine.
    mayGoPlain:
      network.localOrigins.has(origin) ||
      checked.within.every((range) => range !== null && isSingleAddress(range)),
  };
}
