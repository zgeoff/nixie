import type { Clock } from '@heynixie/kernel';

export interface HeldKeys {
  readonly hold: (actionID: string, key: CryptoKey) => void;

  // Gives the key once. A second attempt of the same action needs a new tap.
  readonly take: (actionID: string) => CryptoKey | null;
  readonly drop: (actionID: string) => void;
}

// v1's limit: a tap opens a secret for one attempt that starts within two minutes.
const HOLD_MS = 120_000;

interface HeldKey {
  readonly key: CryptoKey;
  readonly expiry: AbortController;
}

// The keys that passkey taps opened, by the action each opens a secret for. They live in memory
// alone, so a restart loses them and the action needs another tap.
export function createHeldKeys(clock: Clock): HeldKeys {
  const held = new Map<string, HeldKey>();

  const drop = (actionID: string): void => {
    held.get(actionID)?.expiry.abort();
    held.delete(actionID);
  };

  const dropLater = async (actionID: string, expiry: AbortController): Promise<void> => {
    await clock.sleep(HOLD_MS, expiry.signal).catch(() => {});

    if (held.get(actionID)?.expiry === expiry) {
      held.delete(actionID);
    }
  };

  return {
    hold: (actionID, key) => {
      drop(actionID);

      const expiry = new AbortController();

      held.set(actionID, { key, expiry });
      void dropLater(actionID, expiry);
    },
    take: (actionID) => {
      const key = held.get(actionID)?.key ?? null;

      drop(actionID);

      return key;
    },
    drop,
  };
}
