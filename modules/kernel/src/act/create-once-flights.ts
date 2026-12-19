import { AsyncLocalStorage } from 'node:async_hooks';
import type { ActionID } from '../types.ts';
import type { OnceKey } from './read-once-replay.ts';

// An action under a key that runs in this process now.
export interface OnceFlight {
  // Known before the operation's own code runs, and never for a flight that only reads the key.
  actionID: ActionID | null;
  readonly ended: Promise<void>;
}

export type FlightEntry =
  | { readonly kind: 'free' }
  | { readonly kind: 'own'; readonly flight: OnceFlight }
  | { readonly kind: 'busy'; readonly flight: OnceFlight };

export interface OnceFlights {
  // Whether the key runs now, and whether the caller runs inside that action, such as in its
  // prepare. Call it and take with no await between, so no other call takes the key between them.
  readonly pickEntry: (key: OnceKey) => FlightEntry;

  // Marks the key as running for the work, and runs the work in an async context that names it.
  readonly take: <T>(key: OnceKey, work: (flight: OnceFlight) => Promise<T>) => Promise<T>;
}

// The keyed actions running in this process. One process holds the store, so a repeat of a key
// whose first action has not settled waits here, and reads what the first became once it ends.
export function createOnceFlights(): OnceFlights {
  const running = new Map<string, OnceFlight>();
  const chain = new AsyncLocalStorage<ReadonlySet<OnceFlight>>();

  return {
    pickEntry: (key) => {
      const name = toName(key);
      const flight = running.get(name);

      if (flight === undefined) {
        return { kind: 'free' };
      }

      return chain.getStore()?.has(flight) === true
        ? { kind: 'own', flight }
        : { kind: 'busy', flight };
    },
    take: async (key, work) => {
      const name = toName(key);
      const ended = Promise.withResolvers<undefined>();
      const flight: OnceFlight = { actionID: null, ended: ended.promise };

      running.set(name, flight);

      try {
        return await chain.run(new Set([...(chain.getStore() ?? []), flight]), () => work(flight));
      } finally {
        running.delete(name);
        ended.resolve(undefined);
      }
    },
  };
}

function toName(key: OnceKey): string {
  return JSON.stringify([key.operation, key.once]);
}
