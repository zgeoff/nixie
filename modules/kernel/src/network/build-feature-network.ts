import { checkNetworkPass } from './check-network-pass.ts';
import type { OpenedPass } from './create-network-pass.ts';
import { PlaceRefusedError } from './place-refused-error.ts';
import type { FeatureNetwork, PassNetwork } from './types.ts';

export interface BuiltFeatureNetwork {
  readonly network: FeatureNetwork;

  // Whether the network threw the error, or the secrets layer in it, and the feature let it through.
  readonly hasThrown: (error: unknown) => boolean;
}

// The network of one piece of work, which shows the work's pass with every request.
export function buildFeatureNetwork(
  network: PassNetwork | null,
  opened: OpenedPass,
): BuiltFeatureNetwork {
  const thrown = new WeakSet();

  const run = async <T>(url: string, open: (out: PassNetwork) => Promise<T>): Promise<T> => {
    try {
      if (network === null) {
        checkNetworkPass(opened.pass, url).takeBack();
        throw new PlaceRefusedError(new URL(url).origin, 'this nixie has no network');
      }

      return await open(network);
    } catch (error) {
      if (error instanceof Error) {
        thrown.add(error);
      }

      throw error;
    }
  };

  // The names the web gives them, which a feature calls.
  const send: FeatureNetwork['fetch'] = (url, init) =>
    run(url, (out) => out.fetch(opened.pass, url, init));

  const connect: FeatureNetwork['connect'] = (url, init) =>
    run(url, (out) => out.connect(opened.pass, url, init));

  return {
    network: { fetch: send, connect },
    hasThrown: (error) => error instanceof Error && thrown.has(error),
  };
}
