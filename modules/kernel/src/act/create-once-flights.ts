import type { OnceKey } from './read-once-replay.ts';

export interface OnceFlights {
  // When the action that runs under the key now ends, or undefined when none runs. Call it and take
  // with no await between, so no other call takes the key between them.
  readonly getEnd: (key: OnceKey) => Promise<void> | undefined;

  // Marks the key as running for the work, and runs the work.
  readonly take: <T>(key: OnceKey, work: () => Promise<T>) => Promise<T>;
}

// The keyed actions running in this process. One process holds the store, so a repeat of a key
// whose first action has not settled waits here, and reads what the first became once it ends.
export function createOnceFlights(): OnceFlights {
  const running = new Map<string, Promise<void>>();

  return {
    getEnd: (key) => running.get(toName(key)),
    take: async (key, work) => {
      const name = toName(key);
      const ended = Promise.withResolvers<undefined>();

      running.set(name, ended.promise);

      try {
        return await work();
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
