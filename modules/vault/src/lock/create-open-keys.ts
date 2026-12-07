import { AsyncLocalStorage } from 'node:async_hooks';
import type { Clock } from '@heynixie/clock';

interface OpenKey {
  readonly entryID: string;
  readonly key: CryptoKey;
}

export interface HeldKey extends OpenKey {
  // when the key stops reading the secret, even for the call that still holds it; null for a key
  // that lives for one call of its own, such as a reveal
  readonly expiresAtMs: number | null;
}

interface OpenScope extends HeldKey {
  isRevoked: boolean;
}

// The secret key that one call holds open. A key lives only inside the call that unwrapped it, and
// the backend reads a locked entry's secret only through the key of the call it runs in. Another
// call that reaches the backend for the same entry holds no key, so it reads nothing.
export interface OpenKeys {
  readonly hold: <Result>(held: HeldKey, run: () => Promise<Result>) => Promise<Result>;
  readonly readKey: (entryID: string) => CryptoKey | null;

  // The keys that calls hold open now, which a forget has not revoked. A key past its deadline
  // stays listed until its call ends, because the guard still dots out what the call read with it.
  readonly listOpen: () => readonly OpenKey[];

  // ends the access of every call that holds a key of the entry, so none reads its secret again
  readonly revokeEntry: (entryID: string) => void;
}

export function createOpenKeys(clock: Pick<Clock, 'now'>): OpenKeys {
  const scope = new AsyncLocalStorage<OpenScope>();
  const open = new Set<OpenScope>();

  return {
    hold: async (key, run) => {
      const held: OpenScope = { ...key, isRevoked: false };

      open.add(held);

      try {
        return await scope.run(held, run);
      } finally {
        open.delete(held);
      }
    },
    readKey: (entryID) => {
      const held = scope.getStore();

      if (held === undefined || held.entryID !== entryID || held.isRevoked) {
        return null;
      }

      return held.expiresAtMs !== null && clock.now() >= held.expiresAtMs ? null : held.key;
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
