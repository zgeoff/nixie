import { AsyncLocalStorage } from 'node:async_hooks';

export interface OpenKey {
  readonly entryID: string;
  readonly key: CryptoKey;
}

interface OpenScope extends OpenKey {
  isRevoked: boolean;
}

// The secret key that one call holds open. A key lives only inside the call that unwrapped it, and
// the backend reads a locked entry's secret only through the key of the call it runs in. Another
// call that reaches the backend for the same entry holds no key, so it reads nothing.
export interface OpenKeys {
  readonly hold: <Result>(
    entryID: string,
    key: CryptoKey,
    run: () => Promise<Result>,
  ) => Promise<Result>;
  readonly readKey: (entryID: string) => CryptoKey | null;

  // the keys that calls hold open now, which a forget has not revoked
  readonly listOpen: () => readonly OpenKey[];

  // ends the access of every call that holds a key of the entry, so none reads its secret again
  readonly revokeEntry: (entryID: string) => void;
}

export function createOpenKeys(): OpenKeys {
  const scope = new AsyncLocalStorage<OpenScope>();
  const open = new Set<OpenScope>();

  return {
    hold: async (entryID, key, run) => {
      const held: OpenScope = { entryID, key, isRevoked: false };

      open.add(held);

      try {
        return await scope.run(held, run);
      } finally {
        open.delete(held);
      }
    },
    readKey: (entryID) => {
      const held = scope.getStore();

      return held?.entryID === entryID && !held.isRevoked ? held.key : null;
    },
    listOpen: () => [...open].filter((held) => !held.isRevoked),
    revokeEntry: (entryID) => {
      for (const held of open) {
        if (held.entryID === entryID) {
          held.isRevoked = true;
        }
      }
    },
  };
}
