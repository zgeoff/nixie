import type { Clock } from '@heynixie/kernel';
import { toSecretKey } from './to-secret-key.ts';
import type { SecretOwner } from './types.ts';

// What a passkey tap opened: the key of one secret, for one action.
export interface Tap {
  readonly actionID: string;
  readonly owner: SecretOwner;
  readonly ref: string;
  readonly key: CryptoKey;
}

export interface HeldKeys {
  // Holds the key while its answer is decided, and keeps it only when that answer approved.
  readonly hold: (tap: Tap, isApproved: Promise<boolean>) => void;

  // Gives the key once, after its answer is decided. A second attempt needs a new tap.
  readonly take: (actionID: string, secretKey: string) => Promise<CryptoKey | null>;
}

// v1's limit: a tap opens a secret for one attempt that starts within two minutes.
const HOLD_MS = 120_000;

interface HeldKey {
  readonly key: CryptoKey;
  readonly isApproved: Promise<boolean>;
  readonly expiry: AbortController;
}

// The keys that passkey taps opened, by the action and the secret each is for. They live in memory
// alone, so a restart loses them and the action needs another tap.
export function createHeldKeys(clock: Clock): HeldKeys {
  const held = new Map<string, HeldKey>();

  const drop = (slot: string, entry: HeldKey): void => {
    entry.expiry.abort();

    if (held.get(slot) === entry) {
      held.delete(slot);
    }
  };

  const dropLater = async (slot: string, entry: HeldKey): Promise<void> => {
    await clock.sleep(HOLD_MS, entry.expiry.signal).catch(() => {});

    drop(slot, entry);
  };

  const dropUnlessApproved = async (slot: string, entry: HeldKey): Promise<void> => {
    const isApproved = await entry.isApproved;

    if (!isApproved) {
      drop(slot, entry);
    }
  };

  return {
    hold: (tap, isApproved) => {
      const slot = toSlot(tap.actionID, toSecretKey(tap.owner, tap.ref));
      const entry = { key: tap.key, isApproved, expiry: new AbortController() };
      const replaced = held.get(slot);

      if (replaced !== undefined) {
        drop(slot, replaced);
      }

      held.set(slot, entry);
      void dropLater(slot, entry);
      void dropUnlessApproved(slot, entry);
    },
    take: async (actionID, secretKey) => {
      const slot = toSlot(actionID, secretKey);
      const entry = held.get(slot);

      if (entry === undefined) {
        return null;
      }

      // taken before the wait, so two attempts never share it
      held.delete(slot);

      const isApproved = await entry.isApproved;

      const isExpired = entry.expiry.signal.aborted;

      drop(slot, entry);

      return isApproved && !isExpired ? entry.key : null;
    },
  };
}

function toSlot(actionID: string, secretKey: string): string {
  return JSON.stringify([actionID, secretKey]);
}
