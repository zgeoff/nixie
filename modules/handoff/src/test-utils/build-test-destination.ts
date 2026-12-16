import type { Delivery, Destination, Receipt } from '../types';

export interface TestDestination {
  readonly destination: Destination;

  // every delivery the destination was asked to accept, in order, repeats included, in memory only
  readonly requests: Delivery[];

  // the keys it holds, once each
  readonly held: Set<string>;

  // makes the next accept keep the key and then fail, as a crash after acceptance would
  readonly failAfterNextAccept: () => void;
}

// A destination that holds keys only, and lists in memory what it was asked to accept.
export function buildTestDestination(): TestDestination {
  const requests: Delivery[] = [];

  const held = new Set<string>();

  const failure = { armed: false };

  return {
    requests,
    held,
    failAfterNextAccept: () => {
      failure.armed = true;
    },
    destination: {
      accept: (delivery: Delivery): Promise<Receipt> => {
        requests.push(delivery);

        const receipt: Receipt = held.has(delivery.key) ? 'repeat' : 'accepted';

        held.add(delivery.key);

        if (failure.armed) {
          failure.armed = false;

          return Promise.reject(new Error('the destination failed after it kept the key'));
        }

        return Promise.resolve(receipt);
      },
    },
  };
}
