import { PlaceRefusedError } from '@heynixie/kernel';
import type { FeatureNetwork } from '@heynixie/kernel';
import { toSettledResult } from '@zgeoff/std';

type RequestNetwork = Pick<FeatureNetwork, 'fetch'>;

export interface WatchedRequests {
  readonly network: RequestNetwork;

  // Whether a request left, or may have.
  readonly hasLeft: () => boolean;
}

// The same network, which also tells whether anything went out over it.
export function watchRequests(network: RequestNetwork): WatchedRequests {
  const state = { hasLeft: false };

  const answerRequest: RequestNetwork['fetch'] = async (...request) => {
    const answered = await toSettledResult(network.fetch(...request));

    if (answered.status === 'fulfilled') {
      state.hasLeft = true;

      return answered.value;
    }

    if (!(answered.reason instanceof PlaceRefusedError)) {
      state.hasLeft = true;
    }

    throw answered.reason;
  };

  return { network: { fetch: answerRequest }, hasLeft: () => state.hasLeft };
}
