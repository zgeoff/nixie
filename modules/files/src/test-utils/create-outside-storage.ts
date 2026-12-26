import type { FileStorage } from '../types.ts';

export type StorageMoment = 'put' | 'stored' | 'get' | 'remove' | 'removed';

export interface OutsideStorage {
  readonly storage: FileStorage;

  // What it holds, whoever put it there. It outlives the host that a test restarts.
  readonly held: Map<string, Uint8Array>;

  // Runs at each step, so a test can fail one, act in between, or never answer as a dead process does.
  at: (moment: StorageMoment, id: string) => Promise<void>;
}

// A storage outside nixie's store, in memory.
export function createOutsideStorage(): OutsideStorage {
  const held = new Map<string, Uint8Array>();

  const outside: OutsideStorage = {
    held,
    at: () => Promise.resolve(),
    storage: {
      isInStore: false,
      write: async (id, sealed) => {
        await outside.at('put', id);

        held.set(id, sealed);

        await outside.at('stored', id);
      },
      read: async (id) => {
        const sealed = held.get(id) ?? null;

        await outside.at('get', id);

        return sealed;
      },
      remove: async (id) => {
        await outside.at('remove', id);

        held.delete(id);

        await outside.at('removed', id);
      },
    },
  };

  return outside;
}
