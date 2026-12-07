import { AsyncLocalStorage } from 'node:async_hooks';
import type { Clock } from '@heynixie/clock';

export interface HeldKey {
  readonly entryID: string;
  readonly key: CryptoKey;

  // when the key stops reading the secret, even for the call that still holds it; null for a key
  // that lives for one call of its own, such as a reveal
  readonly expiresAtMs: number | null;
}

// What one running call holds of an entry, for the guard
export interface OpenCall {
  readonly entryID: string;

  // the key while it still reads the secret, and null from its deadline on
  readonly key: CryptoKey | null;

  // each secret that the call opened or sealed with the key so far
  readonly secrets: readonly string[];
}

interface OpenScope extends HeldKey {
  readonly secrets: Set<string>;
  isRevoked: boolean;
}

// The secret key that one call holds open. A key lives only inside the call that unwrapped it, and
// the backend reads a locked entry's secret only through the key of the call it runs in. Another
// call that reaches the backend for the same entry holds no key, so it reads nothing.
export interface OpenKeys {
  readonly hold: <Result>(held: HeldKey, run: () => Promise<Result>) => Promise<Result>;
  readonly readKey: (entryID: string) => CryptoKey | null;

  // The key itself while a running call still holds it before its deadline, and null from then on
  // or once a forget revoked it. Code that waits between taking a key and using it asks at the use.
  readonly readLive: (key: CryptoKey) => CryptoKey | null;

  // Remembers a secret that the running call opened or sealed with the key it holds, until the call
  // ends. The guard dots that text out past the key's deadline, when nothing opens it again.
  readonly keepSecret: (key: CryptoKey, secret: string) => void;

  // The calls that hold a key now, which a forget has not revoked. A call past its key's deadline
  // stays listed with no key, because the guard still dots out what the call read before then.
  readonly listOpen: () => readonly OpenCall[];

  // ends the access of every call that holds a key of the entry, so none reads its secret again
  readonly revokeEntry: (entryID: string) => void;
}

export function createOpenKeys(clock: Pick<Clock, 'now'>): OpenKeys {
  const scope = new AsyncLocalStorage<OpenScope>();
  const open = new Set<OpenScope>();

  const readLiveKey = (held: OpenScope): CryptoKey | null =>
    held.expiresAtMs !== null && clock.now() >= held.expiresAtMs ? null : held.key;

  return {
    hold: async (key, run) => {
      const held: OpenScope = { ...key, secrets: new Set(), isRevoked: false };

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

      return readLiveKey(held);
    },
    readLive: (key) =>
      [...open].some((held) => held.key === key && !held.isRevoked && readLiveKey(held) !== null)
        ? key
        : null,
    keepSecret: (key, secret) => {
      const held = scope.getStore();

      if (held?.key === key) {
        held.secrets.add(secret);
      }
    },
    listOpen: () =>
      [...open]
        .filter((held) => !held.isRevoked)
        .map((held) => ({
          entryID: held.entryID,
          key: readLiveKey(held),
          secrets: [...held.secrets],
        })),
    revokeEntry: (entryID) => {
      for (const held of open) {
        if (held.entryID === entryID) {
          held.isRevoked = true;
        }
      }
    },
  };
}
